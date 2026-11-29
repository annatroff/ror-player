// Editor für eigene Tunes: Patterns anlegen, Schläge per Tippen setzen,
// direkt probehören (Änderungen sind sofort zu hören).
import { INSTRUMENTS, preparePattern } from "./engine.js";

const TIMES = { 4: "4/4 (Sechzehntel)", 3: "6/8 / Triolen", 2: "Achtel", 6: "3/4", 8: "8 pro Schlag", 12: "Sechzehntel-Triolen" };
const PREVIEW_TUNE = "\u0001editor";

const $ = (s, root = document) => root.querySelector(s);
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

let samplesPromise = null;
/** Welche Schläge es pro Instrument gibt (aus den vorhandenen Samples). */
function loadStrokeSets() {
	samplesPromise ??= fetch("audio/index.json").then((r) => r.json()).catch(() => []).then((files) => {
		const sets = Object.fromEntries(INSTRUMENTS.map((i) => [i, []]));
		for (const f of files) {
			const m = /^(\w\w)_([0-9a-f]+)\.\w+$/.exec(f);
			if (m && sets[m[1]]) sets[m[1]].push(String.fromCharCode(parseInt(m[2], 16)));
		}
		// Reihenfolge: X zuerst, dann Buchstaben/Ziffern, Sonderzeichen (z. B. „.“) zuletzt
		const rank = (c) => (c === "X" ? 0 : /[\p{L}\p{N}]/u.test(c) ? 1 : 2);
		for (const i of INSTRUMENTS) sets[i].sort((a, b) => rank(a) - rank(b));
		return sets;
	});
	return samplesPromise;
}

/**
 * Öffnet den Editor.
 * @param {object} o
 * @param {string} o.name          Name des Tunes (leer bei neuem Tune)
 * @param {object} o.tune          Tune im Format von tunes.json (oder null)
 * @param {object} o.ui            {names, short, colors, strokes}
 * @param {Engine} o.engine
 * @param {(name:string)=>string|null} o.validateName  Fehlermeldung oder null
 * @param {(name:string, tune:object)=>void} o.onSave
 */
export async function openEditor({ name = "", tune = null, ui, engine, validateName, onSave }) {
	const dlg = $("#editor");
	const strokeSets = await loadStrokeSets();
	const draft = {
		name,
		speed: tune?.speed ?? "",
		description: tune?.description || "",
		patterns: []
	};
	for (const [pName, p] of Object.entries(tune?.patterns || {})) {
		const time = p.time || 4, length = p.length || 4, upbeat = p.upbeat || 0;
		const total = length * time + upbeat;
		const notes = {};
		for (const i of INSTRUMENTS) notes[i] = Array.from((p.notes?.[i] || "").padEnd(total, " ")).slice(0, total);
		draft.patterns.push({ name: p.displayName || pName, time, bars: Math.max(1, Math.round(length / 4)), upbeat, loop: !!p.loop, notes, volumeHack: p.volumeHack });
	}
	if (!draft.patterns.length) draft.patterns.push(newPattern("Tune", true), newPattern("Break 1", false));
	let cur = 0;
	const pen = Object.fromEntries(INSTRUMENTS.map((i) => [i, strokeSets[i][0] || "X"]));
	let preview = null;   // gerade abgespieltes Pattern (für Live-Änderungen)
	let raf = 0;
	let dirty = false;

	function newPattern(n, loop) {
		return { name: n, time: 4, bars: 1, upbeat: 0, loop, notes: Object.fromEntries(INSTRUMENTS.map((i) => [i, Array(16).fill(" ")])) };
	}
	const totalOf = (p) => p.bars * 4 * p.time + p.upbeat;
	function resize(p) {
		const total = totalOf(p);
		for (const i of INSTRUMENTS) {
			const a = p.notes[i];
			a.length = Math.min(a.length, total);
			while (a.length < total) a.push(" ");
		}
		delete p.volumeHack;
	}

	// ---------- Kopf ----------
	$("#ed-name", dlg).value = draft.name;
	$("#ed-speed", dlg).value = draft.speed;
	$("#ed-desc", dlg).value = draft.description;
	$("#ed-title", dlg).textContent = name ? "Tune bearbeiten" : "Neuer Tune";
	$("#ed-name", dlg).oninput = (e) => { draft.name = e.target.value; dirty = true; };
	$("#ed-speed", dlg).oninput = (e) => { draft.speed = e.target.value; dirty = true; };
	$("#ed-desc", dlg).oninput = (e) => { draft.description = e.target.value; dirty = true; };

	// ---------- Pattern-Leiste ----------
	function renderPatternBar() {
		const bar = $("#ed-patterns", dlg);
		bar.innerHTML = "";
		draft.patterns.forEach((p, i) => {
			const b = document.createElement("button");
			b.className = "chip" + (i === cur ? " selected" : "");
			b.innerHTML = esc(p.name || "(ohne Namen)") + (p.loop ? `<span class="loop-mark">↻</span>` : "");
			b.onclick = () => { stopPreview(); cur = i; renderAll(); };
			bar.append(b);
		});
		const add = document.createElement("button");
		add.className = "chip add";
		add.textContent = "+ Pattern";
		add.onclick = () => {
			stopPreview();
			const n = draft.patterns.filter((p) => !p.loop).length + 1;
			draft.patterns.push(newPattern(`Break ${n}`, false));
			cur = draft.patterns.length - 1;
			dirty = true;
			renderAll();
		};
		bar.append(add);
	}

	function renderPatternSettings() {
		const p = draft.patterns[cur];
		const box = $("#ed-pattern", dlg);
		box.innerHTML = `
			<label>Name <input id="ep-name" maxlength="80" value="${esc(p.name)}"></label>
			<label>Takte <input id="ep-bars" type="number" min="1" max="32" value="${p.bars}"></label>
			<label>Raster <select id="ep-time">${Object.entries(TIMES).map(([v, l]) => `<option value="${v}"${Number(v) === p.time ? " selected" : ""}>${l}</option>`).join("")}</select></label>
			<label>Auftakt <input id="ep-upbeat" type="number" min="0" max="${p.time * 4}" value="${p.upbeat}" title="Anzahl Schläge vor dem ersten Takt"></label>
			<label class="check"><input type="checkbox" id="ep-loop"${p.loop ? " checked" : ""}> wiederholen (Tune)</label>
			<div class="ep-actions">
				<button type="button" id="ep-play" class="btn primary">▶ Probehören</button>
				<button type="button" id="ep-dup" class="btn">Duplizieren</button>
				<button type="button" id="ep-clear" class="btn">Leeren</button>
				<button type="button" id="ep-del" class="btn danger"${draft.patterns.length < 2 ? " disabled" : ""}>Löschen</button>
			</div>`;
		$("#ep-name", box).oninput = (e) => { p.name = e.target.value; dirty = true; renderPatternBar(); };
		const relayout = () => { stopPreview(); resize(p); dirty = true; renderGrid(); };
		$("#ep-bars", box).onchange = (e) => { p.bars = Math.max(1, Math.min(32, Math.round(Number(e.target.value)) || 1)); e.target.value = p.bars; relayout(); };
		$("#ep-time", box).onchange = (e) => { p.time = Number(e.target.value); p.upbeat = Math.min(p.upbeat, p.time * 4); $("#ep-upbeat", box).max = p.time * 4; $("#ep-upbeat", box).value = p.upbeat; relayout(); };
		$("#ep-upbeat", box).onchange = (e) => {
			const nu = Math.max(0, Math.min(p.time * 4, Math.round(Number(e.target.value)) || 0));
			// Auftakt vorne einfügen/entfernen, damit die Takte erhalten bleiben
			const diff = nu - p.upbeat;
			for (const i of INSTRUMENTS) diff > 0 ? p.notes[i].unshift(...Array(diff).fill(" ")) : p.notes[i].splice(0, -diff);
			p.upbeat = nu; e.target.value = nu; relayout();
		};
		$("#ep-loop", box).onchange = (e) => { p.loop = e.target.checked; dirty = true; renderPatternBar(); };
		$("#ep-play", box).onclick = togglePreview;
		$("#ep-dup", box).onclick = () => {
			stopPreview();
			const copy = structuredClone(p);
			copy.name = p.name + " (Kopie)";
			draft.patterns.splice(cur + 1, 0, copy);
			cur++; dirty = true; renderAll();
		};
		$("#ep-clear", box).onclick = () => {
			if (!confirm(`Alle Schläge in „${p.name}“ löschen?`)) return;
			for (const i of INSTRUMENTS) p.notes[i].fill(" ");
			delete p.volumeHack;
			dirty = true; renderGrid(); syncPreview();
		};
		$("#ep-del", box).onclick = () => {
			if (!confirm(`Pattern „${p.name}“ löschen?`)) return;
			stopPreview();
			draft.patterns.splice(cur, 1);
			cur = Math.max(0, cur - 1); dirty = true; renderAll();
		};
	}

	// ---------- Raster ----------
	function renderGrid() {
		const p = draft.patterns[cur];
		const grid = $("#ed-grid", dlg);
		const barLen = p.time * 4;
		const lines = [];
		if (p.upbeat) lines.push({ start: 0, len: p.upbeat, label: "Auftakt" });
		for (let b = 0; b < p.bars; b++) lines.push({ start: p.upbeat + b * barLen, len: barLen, label: `Takt ${b + 1}` });
		let html = "";
		for (const ln of lines) {
			html += `<div class="ed-line" style="--L:${ln.len}"><div class="ed-lbl head">${ln.label}</div>`;
			for (let k = 0; k < ln.len; k++) {
				const rel = ln.start + k - p.upbeat;
				const beat = rel >= 0 && rel % p.time === 0;
				html += `<div class="ed-head${beat && k ? " beat" : ""}" data-col="${ln.start + k}">${beat ? (rel / p.time) % 4 + 1 : ""}</div>`;
			}
			for (const instr of INSTRUMENTS) {
				html += `<div class="ed-lbl" style="--c:${ui.colors[instr]}" title="${esc(ui.names[instr])}"><i></i><span>${esc(ui.short[instr])}</span></div>`;
				for (let k = 0; k < ln.len; k++) {
					const idx = ln.start + k;
					const rel = idx - p.upbeat;
					const beat = rel >= 0 && rel % p.time === 0 && k;
					const c = p.notes[instr][idx];
					html += `<button type="button" class="ed-cell${beat ? " beat" : ""}${cellClass(c)}" data-i="${instr}" data-idx="${idx}" data-col="${idx}">${esc(cellText(c))}</button>`;
				}
			}
			html += `</div>`;
		}
		grid.innerHTML = html;
		renderPens();
	}
	const cellText = (c) => (c && c !== " " ? ui.strokes[c] ?? c : "");
	const cellClass = (c) => (!c || c === " " ? "" : (c === "." ? " quiet" : "") + (cellText(c).length > 1 ? " word" : ""));

	$("#ed-grid", dlg).onclick = (e) => {
		const cell = e.target.closest(".ed-cell");
		if (!cell) return;
		const p = draft.patterns[cur];
		const instr = cell.dataset.i, idx = Number(cell.dataset.idx);
		const c = p.notes[instr][idx];
		const next = c === pen[instr] ? " " : pen[instr];
		p.notes[instr][idx] = next;
		delete p.volumeHack;
		cell.textContent = cellText(next);
		cell.className = "ed-cell" + (cell.classList.contains("beat") ? " beat" : "") + cellClass(next);
		dirty = true;
		syncPreview(instr, idx, next);
	};

	// Stift: welcher Schlag beim Tippen gesetzt wird
	function renderPens() {
		const box = $("#ed-pens", dlg);
		const p = draft.patterns[cur];
		box.innerHTML = INSTRUMENTS.map((i) => {
			const used = new Set(p.notes[i].filter((c) => c !== " "));
			const opts = [...new Set([...strokeSets[i], ...used])];
			return `<label style="--c:${ui.colors[i]}"><i></i>${esc(ui.short[i])}
				<select data-i="${i}">${opts.map((c) => `<option value="${esc(c)}"${c === pen[i] ? " selected" : ""}>${esc(ui.strokes[c] ?? c)}</option>`).join("")}</select></label>`;
		}).join("");
		box.onchange = (e) => { if (e.target.dataset.i) pen[e.target.dataset.i] = e.target.value; };
	}

	// ---------- Probehören ----------
	function rawOf(p) {
		const notes = {};
		for (const i of INSTRUMENTS) { const s = p.notes[i].join("").replace(/\s+$/, ""); if (s) notes[i] = s; }
		const raw = { time: p.time, length: p.bars * 4, notes };
		if (p.upbeat) raw.upbeat = p.upbeat;
		if (p.loop) raw.loop = true;
		if (p.volumeHack) raw.volumeHack = p.volumeHack;
		return raw;
	}
	async function togglePreview() {
		if (preview && engine.playing) { stopPreview(); return; }
		const p = draft.patterns[cur];
		preview = preparePattern({ ...rawOf(p), loop: true }, PREVIEW_TUNE, p.name);
		for (const i of INSTRUMENTS) preview.notes[i] ??= Array(preview.total).fill(" ");
		await engine.start(preview);
		$("#ep-play", dlg).textContent = "■ Stopp";
		cancelAnimationFrame(raf);
		const tick = () => {
			if (!preview || !engine.playing) { markCol(-1); return; }
			const pos = engine.position();
			markCol(pos?.pattern === preview ? pos.idx : -1);
			raf = requestAnimationFrame(tick);
		};
		raf = requestAnimationFrame(tick);
	}
	function syncPreview(instr, idx, val) {
		if (!preview) return;
		if (instr) preview.notes[instr][idx] = val;
		else for (const i of INSTRUMENTS) preview.notes[i].fill(" ");
	}
	function stopPreview() {
		cancelAnimationFrame(raf);
		if (preview && engine.playing) engine.stop();
		preview = null;
		markCol(-1);
		const b = $("#ep-play", dlg);
		if (b) b.textContent = "▶ Probehören";
	}
	let marked = [];
	function markCol(idx) {
		if (marked.idx === idx) return;
		marked.forEach((el) => el.classList.remove("now"));
		marked = idx >= 0 ? [...dlg.querySelectorAll(`#ed-grid [data-col="${idx}"]`)] : [];
		marked.forEach((el) => el.classList.add("now"));
		marked.idx = idx;
	}

	function renderAll() { renderPatternBar(); renderPatternSettings(); renderGrid(); }

	// ---------- Speichern / Schließen ----------
	function buildTune() {
		const patterns = {};
		const used = new Set();
		for (const p of draft.patterns) {
			let n = (p.name || "").trim() || "Pattern";
			let k = n, c = 2;
			while (used.has(k)) k = `${n} ${c++}`;
			used.add(k);
			patterns[k] = rawOf(p);
		}
		const t = { categories: [], patterns };
		const sp = Math.round(Number(draft.speed));
		if (draft.speed !== "" && sp) t.speed = Math.max(40, Math.min(180, sp));
		if (draft.description.trim()) t.description = draft.description.trim();
		if (tune?.sheet) t.sheet = tune.sheet;
		if (tune?.video) t.video = tune.video;
		const song = (tune?.exampleSong || []).filter((s) => typeof s === "string" && patterns[s]);
		if (song.length) t.exampleSong = song;
		return t;
	}

	$("#ed-save", dlg).onclick = () => {
		const n = draft.name.trim();
		const err = validateName(n);
		if (err) { alert(err); $("#ed-name", dlg).focus(); return; }
		stopPreview();
		onSave(n, buildTune());
		dirty = false;
		dlg.close();
	};
	dlg.oncancel = (e) => { if (dirty && !confirm("Änderungen verwerfen?")) e.preventDefault(); };
	dlg.onclose = () => { stopPreview(); };
	// Schließen-Knopf mit Rückfrage
	$("#ed-cancel", dlg).onclick = () => { if (!dirty || confirm("Änderungen verwerfen?")) dlg.close(); };

	renderAll();
	dlg.showModal();
	dlg.scrollTop = 0;
	if (!name) $("#ed-name", dlg).focus();
}
