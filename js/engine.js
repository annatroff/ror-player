// Audio-Engine: lädt die Samples und plant alle Schläge präzise auf der
// Uhr des AudioContext. Die Anzeige liest später nur noch diese Uhr aus –
// dadurch kann sie nicht "hängen" bleiben oder auseinanderlaufen.

export const INSTRUMENTS = ["ls", "ms", "hs", "re", "sn", "ta", "ag", "sh", "ot"];

const LOOKAHEAD = 0.15;        // Sekunden, die im Voraus geplant werden
const LOOKAHEAD_HIDDEN = 1.5;  // im Hintergrund (Timer werden gedrosselt)

/** Bringt ein Pattern aus tunes.json in eine abspielbare Form. */
export function preparePattern(raw, tuneName, patternName) {
	const time = raw.time || 4;
	const upbeat = raw.upbeat || 0;
	const total = (raw.length || 4) * time + upbeat;
	const notes = {};
	for (const instr of INSTRUMENTS) {
		const s = raw.notes?.[instr];
		if (s) notes[instr] = Array.from(s.padEnd(total, " ")).slice(0, total);
	}
	// volumeHack: entweder {index: vol} für alle oder {instr: {index: vol}}
	let volumeHack = null;
	if (raw.volumeHack) {
		const keys = Object.keys(raw.volumeHack);
		const perInstr = keys.length && keys.every((k) => INSTRUMENTS.includes(k));
		volumeHack = {};
		for (const instr of INSTRUMENTS) {
			const src = perInstr ? raw.volumeHack[instr] : raw.volumeHack;
			if (!src) continue;
			const arr = new Float32Array(total).fill(1);
			let v = 1;
			for (let i = 0; i < total; i++) {
				if (src[i] != null) v = src[i];
				arr[i] = v;
			}
			volumeHack[instr] = arr;
		}
	}
	return {
		id: tuneName + "\u0000" + patternName,
		tuneName, patternName,
		displayName: raw.displayName || patternName,
		time, upbeat, total, beats: raw.length || 4,
		loop: !!raw.loop,
		notes, volumeHack
	};
}

/** Einzähler: ein Takt Klicks im Tempo des folgenden Patterns. */
export function countInPattern(time = 4) {
	return { id: "countin", countIn: true, displayName: "Einzähler", tuneName: "", patternName: "",
		time: 1, upbeat: 0, total: 4, beats: 4, loop: false, notes: {}, volumeHack: null, nextTime: time };
}

export class Engine extends EventTarget {
	constructor() {
		super();
		this.ctx = null;
		this.buffers = new Map();
		this.bpm = 100;
		this.instrumentVolume = Object.fromEntries(INSTRUMENTS.map((i) => [i, 1]));
		this.muted = new Set();
		this.masterVolume = 1;
		this.metronome = false;
		this.playing = false;
		this.segments = [];   // {pattern, start, startIdx, dur, iteration}
		this.queue = [];      // vorgemerkte Patterns
		this.sequence = null; // {items: [pattern], pos}
		this.home = null;     // Loop-Pattern, zu dem nach einem Break zurückgekehrt wird
		this.loopAll = false; // auch Breaks endlos wiederholen
		this.worker = null;
	}

	async init(sampleBase = "audio/") {
		if (this.ctx) return;
		const AC = window.AudioContext || window.webkitAudioContext;
		this.ctx = new AC({ latencyHint: "interactive" });
		this.master = this.ctx.createGain();
		this.master.connect(this.ctx.destination);
		this.sampleBase = sampleBase;
		try {
			const res = await fetch(sampleBase + "index.json");
			this.sampleFiles = new Set(await res.json());
		} catch { this.sampleFiles = new Set(); }
		this.loading = this.loadAll();
		const blob = new Blob([`let t=null;onmessage=e=>{clearInterval(t);if(e.data>0)t=setInterval(()=>postMessage(0),e.data)}`], { type: "text/javascript" });
		this.worker = new Worker(URL.createObjectURL(blob));
		this.worker.onmessage = () => this.schedule();
	}

	async loadAll() {
		await Promise.all([...this.sampleFiles].map(async (f) => {
			try {
				const res = await fetch(this.sampleBase + f);
				const buf = await this.ctx.decodeAudioData(await res.arrayBuffer());
				this.buffers.set(f.replace(/\.\w+$/, ""), buf);
			} catch (e) { console.warn("Sample fehlt", f, e); }
		}));
	}

	/** iOS/Safari: Audio erst nach einer Nutzer-Geste freischalten. */
	async unlock() {
		if (!this.ctx) await this.init();
		if (this.ctx.state !== "running") await this.ctx.resume();
		const b = this.ctx.createBuffer(1, 1, 22050);
		const s = this.ctx.createBufferSource();
		s.buffer = b; s.connect(this.ctx.destination); s.start(0);
	}

	sampleKey(instr, stroke) {
		const hex = stroke.charCodeAt(0).toString(16).padStart(2, "0");
		return instr + "_" + hex;
	}

	playStroke(instr, stroke, when, vol) {
		let buf = this.buffers.get(this.sampleKey(instr, stroke));
		if (!buf && stroke !== "X") buf = this.buffers.get(this.sampleKey(instr, "X"));
		if (!buf) return;
		const src = this.ctx.createBufferSource();
		src.buffer = buf;
		const g = this.ctx.createGain();
		g.gain.value = vol;
		src.connect(g).connect(this.master);
		src.start(when);
	}

	click(when, accent) {
		const o = this.ctx.createOscillator();
		const g = this.ctx.createGain();
		o.frequency.value = accent ? 1760 : 1175;
		g.gain.setValueAtTime(0.0001, when);
		g.gain.exponentialRampToValueAtTime(accent ? 0.5 : 0.3, when + 0.002);
		g.gain.exponentialRampToValueAtTime(0.0001, when + 0.05);
		o.connect(g).connect(this.master);
		o.start(when); o.stop(when + 0.06);
	}

	strokeDur(pattern) {
		const time = pattern.countIn ? 1 : pattern.time;
		return 60 / this.bpm / time;
	}

	async start(pattern, { countIn = false, home = null, sequence = null } = {}) {
		await this.unlock();
		await this.loading;
		this.stop(false);
		this.queue = [];
		this.sequence = sequence ? { items: sequence, pos: 0 } : null;
		this.home = home || (pattern.loop ? pattern : null);
		const first = sequence ? sequence[0] : pattern;
		const t0 = this.ctx.currentTime + 0.08;
		// seqPos: Position im Beispiel-Ablauf (null außerhalb eines Ablaufs)
		const seqPos = sequence && !countIn ? 0 : null;
		this.cur = { pattern: countIn ? countInPattern(first.time) : first, idx: 0, nextTime: t0, iteration: 0, seqPos };
		if (countIn) this.afterCountIn = first;
		this.segments = [{ pattern: this.cur.pattern, start: t0, startIdx: 0, dur: this.strokeDur(this.cur.pattern), iteration: 0, seqPos }];
		this.playing = true;
		this.stopAt = null;
		this.worker.postMessage(25);
		this.schedule();
		this.emit("state");
	}

	stop(emit = true) {
		this.playing = false;
		this.worker?.postMessage(0);
		this.afterCountIn = null;
		if (this.ctx) {
			// laufende Samples weich ausblenden
			const old = this.master;
			old.gain.setTargetAtTime(0, this.ctx.currentTime, 0.03);
			setTimeout(() => old.disconnect(), 300);
			this.master = this.ctx.createGain();
			this.master.gain.value = this.masterVolume;
			this.master.connect(this.ctx.destination);
		}
		this.segments = [];
		this.queue = [];
		this.sequence = null;
		if (emit) this.emit("state");
	}

	setTempo(bpm) {
		this.bpm = Math.max(30, Math.min(220, bpm));
		if (this.playing && this.cur) {
			// neues Segment ab dem nächsten geplanten Schlag
			this.segments.push({ pattern: this.cur.pattern, start: this.cur.nextTime, startIdx: this.cur.idx,
				dur: this.strokeDur(this.cur.pattern), iteration: this.cur.iteration, seqPos: this.cur.seqPos });
			this.prune();
		}
	}

	setMasterVolume(v) {
		this.masterVolume = v;
		if (this.master) this.master.gain.value = v;
	}

	/** Pattern vormerken: startet am Ende des aktuellen Durchlaufs. */
	enqueue(pattern) {
		if (!this.playing) return;
		if (this.sequence) this.sequence = null;
		this.queue = [pattern];
		if (pattern.loop) this.home = pattern;
		this.emit("state");
	}

	clearQueue() { this.queue = []; this.emit("state"); }

	nextPattern() {
		const cur = this.cur.pattern;
		if (cur.countIn) return { pattern: this.afterCountIn, iteration: 0, seqPos: this.sequence ? 0 : null };
		if (this.queue.length) return { pattern: this.queue.shift(), iteration: 0, changed: true };
		if (this.sequence) {
			this.sequence.pos++;
			if (this.sequence.pos < this.sequence.items.length)
				return { pattern: this.sequence.items[this.sequence.pos], iteration: 0, changed: true, seqPos: this.sequence.pos };
			this.sequence = null;
			return null;
		}
		if (cur.loop || this.loopAll) return { pattern: cur, iteration: this.cur.iteration + 1 };
		if (this.home && this.home !== cur) return { pattern: this.home, iteration: 0, changed: true };
		return null;
	}

	schedule() {
		if (!this.playing) return;
		const ahead = document.hidden ? LOOKAHEAD_HIDDEN : LOOKAHEAD;
		const horizon = this.ctx.currentTime + ahead;
		if (this.stopAt != null) {
			if (this.ctx.currentTime > this.stopAt) { this.stop(); }
			return;
		}
		while (this.cur.nextTime < horizon) {
			const { pattern, idx, nextTime } = this.cur;
			const dur = this.strokeDur(pattern);
			if (pattern.countIn) {
				this.click(nextTime, idx === 0);
			} else {
				for (const instr in pattern.notes) {
					const stroke = pattern.notes[instr][idx];
					if (!stroke || stroke === " " || this.muted.has(instr)) continue;
					let vol = this.instrumentVolume[instr] ?? 1;
					if (pattern.volumeHack?.[instr]) vol *= pattern.volumeHack[instr][idx];
					if (vol > 0) this.playStroke(instr, stroke, nextTime, vol);
				}
				if (this.metronome) {
					const rel = idx - pattern.upbeat;
					if (rel >= 0 && rel % pattern.time === 0) this.click(nextTime, rel % (pattern.time * 4) === 0);
				}
			}
			this.cur.idx++;
			this.cur.nextTime += dur;
			if (this.cur.idx >= pattern.total) {
				const next = this.nextPattern();
				if (!next) {
					this.stopAt = this.cur.nextTime + 0.6;
					this.segments.push({ pattern, start: this.cur.nextTime, startIdx: pattern.total, dur, iteration: this.cur.iteration, end: true, seqPos: this.cur.seqPos });
					return;
				}
				const seqPos = next.seqPos ?? null;
				this.cur = { pattern: next.pattern, idx: 0, nextTime: this.cur.nextTime, iteration: next.iteration, seqPos };
				this.segments.push({ pattern: next.pattern, start: this.cur.nextTime, startIdx: 0, dur: this.strokeDur(next.pattern), iteration: next.iteration, seqPos });
				this.prune();
				if (next.changed) setTimeout(() => this.emit("state"), 0);
			}
		}
	}

	prune() {
		const now = this.ctx.currentTime;
		while (this.segments.length > 2 && this.segments[1].start < now - 1) this.segments.shift();
	}

	/** Was ist gerade zu hören? Wird bei jedem Bildschirm-Frame aufgerufen. */
	position(offsetSec = 0) {
		if (!this.playing || !this.segments.length) return null;
		const t = this.ctx.currentTime - (this.ctx.outputLatency || this.ctx.baseLatency || 0) - offsetSec;
		let seg = this.segments[0];
		for (const s of this.segments) { if (s.start <= t) seg = s; else break; }
		const seqPos = seg.seqPos ?? null;
		// schon fest eingeplanter, aber noch nicht hörbarer nächster Teil
		const after = this.segments.slice(this.segments.indexOf(seg) + 1);
		const upcoming = after.find((s) => !s.end && s.pattern !== seg.pattern)?.pattern || null;
		if (t < seg.start) return { pattern: seg.pattern, idx: -1, iteration: seg.iteration, waiting: true, seqPos, upcoming };
		if (seg.end) return { pattern: seg.pattern, idx: -1, iteration: seg.iteration, ended: true, seqPos, upcoming };
		const idx = Math.min(seg.pattern.total - 1, seg.startIdx + Math.floor((t - seg.start) / seg.dur));
		return { pattern: seg.pattern, idx, iteration: seg.iteration, seqPos, upcoming };
	}

	emit(type) { this.dispatchEvent(new Event(type)); }
}
