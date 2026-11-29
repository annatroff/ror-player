import { Engine, INSTRUMENTS, preparePattern } from "./engine.js";

const NAMES = {
	ls: "Tiefe Surdo", ms: "Mittlere Surdo", hs: "Hohe Surdo", re: "Repi", sn: "Snare",
	ta: "Tamborim", ag: "Agogô", sh: "Shaker", ot: "Sprechchor"
};
const SHORT = { ls: "Tief", ms: "Mittel", hs: "Hoch", re: "Repi", sn: "Snare", ta: "Tambo", ag: "Agogô", sh: "Shaker", ot: "Ruf" };
const COLORS = { ls: "#3a5ba0", ms: "#4f7bd0", hs: "#7aa2ef", re: "#d6261c", sn: "#e08a00", ta: "#2e9d57", ag: "#a35bd6", sh: "#8a8a8a", ot: "#c2185b" };
const CATS = {
	common: "Häufig", new: "Neu", easy: "Einfach", medium: "Mittel", tricky: "Schwer",
	onesurdo: "Eine Surdo", uncommon: "Selten", proposed: "Vorgeschlagen", western: "Westlich",
	"cultural-appropriation": "Kulturelle Aneignung"
};
const STROKE_HELP = {
	"0": "mit der Hand dämpfen", s: "gedämpfter Schlag", h: "mit der Hand", f: "Flare", r: "Rand (Rim)",
	t: "Tamborim-Stick", ".": "unbetont", z: "kurzer Flare", o: "tiefe Glocke", a: "hohe Glocke", w: "Trillerpfeife", y: "langer Pfiff"
};

const $ = (s) => document.querySelector(s);
const engine = new Engine();

// ---------- Einstellungen (localStorage) ----------
const store = {
	get(k, d) { try { const v = localStorage.getItem("ror." + k); return v == null ? d : JSON.parse(v); } catch { return d; } },
	set(k, v) { try { localStorage.setItem("ror." + k, JSON.stringify(v)); } catch { /* privat-Modus */ } }
};
const settings = Object.assign({
	myInstr: "", muteMine: false, onlyMine: false, mineTop: false,
	bars: "auto", zoom: 1, follow: true, flash: false, offset: 0, wake: true,
	countIn: false, metronome: false, loopAll: false, master: 1,
	vol: Object.fromEntries(INSTRUMENTS.map((i) => [i, 1])), mute: []
}, store.get("settings", {}));
const saveSettings = () => store.set("settings", settings);
let favorites = new Set(store.get("favorites", []));
const tempos = store.get("tempos", {});

// ---------- Zustand ----------
let data = null;
let tuneName = null;
let selected = null;      // ausgewähltes (angezeigtes) Pattern
let shown = null;         // Pattern, das gerade im Notenblatt steht
let view = null;          // Layout-Infos des Notenblatts
let activeLine = null;
let lastIdx = -2;
let lastBeat = -1;
let userScrollAt = 0;
let category = "";
let wakeLock = null;

// ---------- Daten laden ----------
async function load() {
	try {
		const res = await fetch("data/tunes.json", { cache: "no-cache" });
		data = await res.json();
	} catch (e) {
		$("#notation").innerHTML = `<p class="empty">Die Tune-Daten konnten nicht geladen werden.<br><small>${e}</small></p>`;
		return;
	}
	const d = new Date(data.generated);
	$("#data-info").innerHTML = `${Object.keys(data.tunes).length} Tunes · Stand ${d.toLocaleDateString("de-DE")} · <a href="${data.source}" target="_blank" rel="noopener">Quelle</a>`;
	buildCats();
	buildList();
	buildSettings();
	const fromHash = parseHash();
	const last = store.get("last", null);
	const start = fromHash?.tune && data.tunes[fromHash.tune] ? fromHash : (last && data.tunes[last.tune] ? last : { tune: data.tuneOfTheYear || Object.keys(data.tunes)[0] });
	openTune(start.tune, start.pattern);
	engine.init().catch(console.error);
}

function tuneLabel(name) { return data.tunes[name]?.displayName || name; }

function sortedTunes() {
	const first = data.firstInSorting || [];
	return Object.keys(data.tunes).sort((a, b) => {
		const fa = first.indexOf(a), fb = first.indexOf(b);
		if (fa !== -1 || fb !== -1) return (fa === -1 ? 99 : fa) - (fb === -1 ? 99 : fb);
		return tuneLabel(a).localeCompare(tuneLabel(b), "de");
	});
}

// ---------- Tune-Liste ----------
function buildCats() {
	const present = new Set(Object.values(data.tunes).flatMap((t) => t.categories || []));
	const el = $("#cats");
	el.innerHTML = "";
	const mk = (key, label) => {
		const b = document.createElement("button");
		b.textContent = label;
		b.setAttribute("aria-pressed", String(category === key));
		b.onclick = () => { category = category === key ? "" : key; buildCats(); buildList(); };
		el.append(b);
	};
	mk("", "Alle");
	if (favorites.size) mk("fav", "★ Favoriten");
	for (const [k, l] of Object.entries(CATS)) if (present.has(k)) mk(k, l);
}

function buildList() {
	const q = $("#search").value.trim().toLowerCase();
	const ul = $("#tune-list");
	ul.innerHTML = "";
	const names = sortedTunes().filter((n) => {
		const t = data.tunes[n];
		if (q && !(n + " " + tuneLabel(n)).toLowerCase().includes(q)) return false;
		if (category === "fav") return favorites.has(n);
		if (category && !(t.categories || []).includes(category)) return false;
		return true;
	});
	const favs = !q && !category ? names.filter((n) => favorites.has(n)) : [];
	const add = (n) => {
		const li = document.createElement("li");
		const b = document.createElement("button");
		const count = Object.keys(data.tunes[n].patterns).length;
		b.innerHTML = `<span>${favorites.has(n) ? "★ " : ""}${esc(tuneLabel(n))}</span><small>${count} Patterns</small>`;
		if (n === tuneName) b.classList.add("current");
		b.onclick = () => { openTune(n); closeDrawers(); };
		li.append(b);
		ul.append(li);
	};
	const sep = (t) => { const li = document.createElement("li"); li.className = "sep"; li.textContent = t; ul.append(li); };
	if (favs.length) { sep("Favoriten"); favs.forEach(add); sep("Alle Tunes"); }
	names.forEach(add);
	if (!names.length) ul.innerHTML = `<li class="sep">Nichts gefunden</li>`;
}

// ---------- Tune öffnen ----------
function openTune(name, patternName) {
	const tune = data.tunes[name];
	if (!tune) return;
	if (engine.playing && name !== tuneName) engine.stop();
	tuneName = name;
	$("#tune-title").textContent = tuneLabel(name);
	document.title = tuneLabel(name) + " – RoR Übungsplayer";
	const pats = Object.keys(tune.patterns);
	const pName = patternName && tune.patterns[patternName] ? patternName : (tune.patterns.Tune ? "Tune" : pats[0]);
	const bpm = tempos[name] || tune.speed || data.defaultSpeed || 100;
	setTempo(bpm, false);
	$("#btn-fav").setAttribute("aria-pressed", String(favorites.has(name)));
	renderInfo(tune);
	selectPattern(pName);
	buildList();
}

function getPattern(tName, pName) {
	const raw = data.tunes[tName]?.patterns[pName];
	if (!raw) return null;
	const cacheKey = tName + "\u0000" + pName;
	getPattern.cache ??= new Map();
	if (!getPattern.cache.has(cacheKey)) getPattern.cache.set(cacheKey, preparePattern(raw, tName, pName));
	return getPattern.cache.get(cacheKey);
}

function selectPattern(pName) {
	selected = getPattern(tuneName, pName);
	if (!engine.playing) renderSheet(selected);
	renderChips();
	updateMeta();
	writeHash();
	store.set("last", { tune: tuneName, pattern: pName });
}

function renderChips() {
	const tune = data.tunes[tuneName];
	const bar = $("#patterns");
	bar.innerHTML = "";
	const pos = engine.playing ? engine.position(settings.offset / 1000) : null;
	const playingId = pos?.pattern?.id;
	const queuedId = engine.queue[0]?.id;
	for (const pName of Object.keys(tune.patterns)) {
		const p = getPattern(tuneName, pName);
		const b = document.createElement("button");
		b.className = "chip";
		b.dataset.id = p.id;
		b.innerHTML = esc(p.displayName) + (p.loop ? `<span class="loop-mark" title="wird wiederholt">↻</span>` : "");
		if (selected?.id === p.id) b.classList.add("selected");
		if (playingId === p.id) b.classList.add("playing");
		if (queuedId === p.id) b.classList.add("queued");
		b.onclick = () => onChip(p);
		bar.append(b);
	}
	if (tune.exampleSong?.length) {
		const b = document.createElement("button");
		b.className = "chip";
		b.textContent = "▶ Beispiel-Ablauf";
		b.title = "Spielt den Beispiel-Ablauf mit Tune und Breaks";
		b.onclick = playExampleSong;
		bar.append(b);
	}
	bar.querySelector(".selected")?.scrollIntoView({ inline: "nearest", block: "nearest" });
}

function onChip(p) {
	if (!engine.playing) { selectPattern(p.patternName); return; }
	const pos = engine.position(settings.offset / 1000);
	if (engine.queue[0]?.id === p.id) {
		// zweimal getippt: sofort wechseln
		engine.start(p, { home: p.loop ? p : engine.home });
	} else if (pos?.pattern?.id === p.id && engine.queue.length) {
		engine.clearQueue();
	} else if (pos?.pattern?.id !== p.id || !p.loop) {
		engine.enqueue(p);
	}
	selected = p;
	writeHash();
	renderChips();
}

function playExampleSong() {
	const tune = data.tunes[tuneName];
	const items = tune.exampleSong.map((it) => {
		if (typeof it === "string") return getPattern(tuneName, it);
		if (Array.isArray(it)) return getPattern(it[0], it[1]);
		return getPattern(it.tuneName || tuneName, it.patternName);
	}).filter(Boolean);
	if (!items.length) return;
	selected = items[0];
	engine.start(items[0], { sequence: items, countIn: settings.countIn });
}

function updateMeta() {
	const tune = data.tunes[tuneName];
	const p = selected;
	const parts = [];
	if (p) parts.push(`${p.beats / 4} ${p.beats === 4 ? "Takt" : "Takte"}`, timeLabel(p.time));
	if (p?.upbeat) parts.push(`${p.upbeat} Auftakt`);
	if (tune.speed) parts.push(`Originaltempo ${tune.speed}`);
	$("#tune-meta").textContent = parts.join(" · ");
}

function timeLabel(t) {
	return { 2: "2/4", 3: "6/8", 4: "4/4", 5: "5/8", 6: "3/4", 8: "8/8", 12: "4/4 mit Triolen", 20: "4/4 mit Quintolen" }[t] || `${t} Schläge/Beat`;
}

function renderInfo(tune) {
	const body = $("#info-body");
	const links = [];
	if (tune.sheet) links.push(`<a href="${tune.sheet}" target="_blank" rel="noopener">Notenblatt (PDF)</a>`);
	if (tune.video) links.push(`<a href="${tune.video.replace("/videos/embed/", "/w/")}" target="_blank" rel="noopener">Lernvideo auf RoR Tube</a>`);
	body.innerHTML = (links.length ? `<p>${links.join(" · ")}</p>` : "") + (tune.description ? markdown(tune.description) : "") + strokeLegend(tune);
	$("#info").hidden = !body.innerHTML;
}

function strokeLegend(tune) {
	const used = new Set();
	for (const p of Object.values(tune.patterns)) for (const [instr, s] of Object.entries(p.notes)) if (instr !== "ot") for (const c of s) if (c !== " ") used.add(c);
	const items = [...used].filter((c) => STROKE_HELP[c]).map((c) => `<b>${esc(strokeText(c))}</b> = ${STROKE_HELP[c]}`);
	return items.length ? `<p><small>Zeichen: ${items.join(" · ")}</small></p>` : "";
}

// ---------- Notenblatt ----------
function strokeText(c) { return data.strokes?.[c] ?? c; }

const DENSE = 0.5; // feines Raster (Triolen etc.): schmalere Zellen, die meisten sind leer

function lineStrokesFor(p) {
	const bar = p.time * 4;
	if (settings.bars !== "auto") return bar * Number(settings.bars);
	const sheet = $("#sheet");
	const rem = parseFloat(getComputedStyle(document.documentElement).fontSize);
	const zoom = settings.zoom;
	const label = (innerWidth >= 900 ? 7 : 4.3) * rem * zoom;
	const minCell = (innerWidth >= 900 ? 1.6 : 1.15) * rem * zoom * (p.time >= 8 ? DENSE : 1);
	const avail = sheet.clientWidth - 16 - label;
	const fit = Math.floor(avail / minCell);
	const mainStrokes = p.total - p.upbeat;
	for (const bars of [4, 2, 1]) if (bar * bars <= fit && bar * bars <= Math.max(bar, mainStrokes)) return bar * bars;
	// Ein Takt passt nicht (z. B. Triolen auf dem Handy): halbe oder Viertel-Takte
	for (const part of [2, 4]) if (bar % part === 0 && bar / part <= fit) return bar / part;
	return p.time * 2;
}

function rowsFor(p) {
	let rows = INSTRUMENTS.filter((i) => p.notes[i]);
	if (p.countIn) return [];
	const mine = settings.myInstr;
	if (mine && p.notes[mine]) {
		if (settings.onlyMine) rows = [mine];
		else if (settings.mineTop) rows = [mine, ...rows.filter((r) => r !== mine)];
	}
	return rows;
}

function renderSheet(p) {
	shown = p;
	activeLine = null;
	lastIdx = -2;
	const el = $("#notation");
	el.innerHTML = "";
	if (!p) return;
	if (p.countIn) {
		el.innerHTML = `<p class="empty">Einzähler …</p>`;
		view = null;
		return;
	}
	const head = document.createElement("div");
	head.className = "pattern-head";
	head.innerHTML = `<h2>${esc(p.displayName)}${p.tuneName !== tuneName ? ` <small>(${esc(tuneLabel(p.tuneName))})</small>` : ""}</h2>`;
	el.append(head);

	let rows = rowsFor(p);
	if (!rows.length) rows = ["rest"]; // Stille-Breaks: leere Zeile zum Mitzählen
	const L = lineStrokesFor(p);
	const lines = [];
	if (p.upbeat) lines.push({ start: 0, len: p.upbeat, upbeat: true });
	for (let s = p.upbeat; s < p.total; s += L) lines.push({ start: s, len: Math.min(L, p.total - s) });

	const frag = document.createDocumentFragment();
	const barLen = p.time * 4;
	for (const ln of lines) {
		const div = document.createElement("div");
		div.className = "line" + (ln.upbeat ? " upbeat-line" : "");
		div.style.setProperty("--L", ln.upbeat ? ln.len : L);
		if (p.time >= 8) div.style.setProperty("--cell", `calc(var(--cell-base) * ${DENSE})`);
		let html = `<div class="playhead"></div>`;
		const inBar = (ln.start - p.upbeat) % barLen;
		const barNo = ln.upbeat ? "Auftakt" : `Takt ${Math.floor((ln.start - p.upbeat) / barLen) + 1}${inBar ? " ½" : ""}`;
		html += `<div class="bar-no head">${barNo}</div>`;
		for (let i = 0; i < (ln.upbeat ? ln.len : L); i++) {
			const idx = ln.start + i;
			const rel = idx - p.upbeat;
			const isBeat = rel >= 0 && rel % p.time === 0;
			html += `<div class="head${cellBorder(rel, p, i)}">${isBeat ? (rel / p.time) % 4 + 1 : ""}</div>`;
		}
		for (const instr of rows) {
			const mine = instr === settings.myInstr ? " row-mine" : "";
			html += instr === "rest" ? `<div class="lbl">Stille</div>`
				: `<div class="lbl${mine}" style="--c:${COLORS[instr]}" title="${NAMES[instr]}"><i></i>${SHORT[instr]}</div>`;
			const notes = p.notes[instr] || [];
			for (let i = 0; i < (ln.upbeat ? ln.len : L); i++) {
				const idx = ln.start + i;
				const c = idx < p.total ? notes[idx] : " ";
				let cls = "cell" + cellBorder(idx - p.upbeat, p, i) + mine;
				let txt = "";
				if (c && c !== " ") {
					txt = strokeText(c);
					if (c === ".") cls += " quiet";
					if (txt.length > 1) cls += " word";
				}
				html += `<div class="${cls}">${esc(txt)}</div>`;
			}
		}
		div.innerHTML = html;
		frag.append(div);
		ln.el = div;
	}
	el.append(frag);
	view = { p, L, lines };
}

function cellBorder(rel, p, i) {
	if (i === 0) return "";
	if (rel >= 0 && rel % (p.time * 4) === 0) return " bar";
	if (rel >= 0 && rel % p.time === 0) return " beat";
	return "";
}

function lineFor(idx) {
	if (!view || idx < 0) return null;
	const { p, L, lines } = view;
	if (p.upbeat && idx < p.upbeat) return lines[0];
	return lines[(p.upbeat ? 1 : 0) + Math.floor((idx - p.upbeat) / L)];
}

// ---------- Animation: liest nur die Audio-Uhr ----------
function frame() {
	requestAnimationFrame(frame);
	if (!engine.playing) return;
	const pos = engine.position(settings.offset / 1000);
	if (!pos) return;
	const p = pos.pattern;
	if (p.countIn) {
		const n = Math.max(0, pos.idx);
		setDots(4, pos.idx >= 0 ? n : -1);
		setStatus(`Einzähler: ${pos.idx >= 0 ? n + 1 : "…"}`);
		if (shown !== p) renderSheet(p);
		return;
	}
	if (shown?.id !== p.id) {
		renderSheet(p);
		if (p.tuneName === tuneName) { selected = p; }
		renderChips();
		writeHash();
	}
	if (pos.idx === lastIdx) return;
	lastIdx = pos.idx;
	if (pos.idx < 0) return;

	const ln = lineFor(pos.idx);
	if (ln && ln !== activeLine) {
		activeLine?.el.classList.remove("active");
		ln.el.classList.add("active");
		activeLine = ln;
		follow(ln.el);
	}
	if (ln) ln.el.style.setProperty("--col", pos.idx - ln.start);

	const rel = pos.idx - p.upbeat;
	const beat = rel >= 0 ? Math.floor(rel / p.time) : -1;
	if (beat !== lastBeat) {
		lastBeat = beat;
		setDots(4, beat >= 0 ? beat % 4 : -1);
		if (settings.flash && beat >= 0 && beat % 4 === 0) {
			const t = $(".transport");
			t.classList.add("flash");
			setTimeout(() => t.classList.remove("flash"), 90);
		}
		const bars = p.beats / 4;
		const bar = beat >= 0 ? Math.floor(beat / 4) + 1 : 0;
		const next = engine.queue[0];
		setStatus((bar ? `Takt ${bar}/${bars} · Schlag ${(beat % 4) + 1}` : "Auftakt") +
			(p.loop || engine.loopAll ? ` · ${pos.iteration + 1}. Durchlauf` : "") +
			(next ? ` · danach: ${next.displayName}` : ""));
	}
}

function follow(lineEl) {
	if (!settings.follow) return;
	if (Date.now() - userScrollAt < 4000) { $("#btn-follow").hidden = false; return; }
	const sheet = $("#sheet");
	const top = lineEl.offsetTop - sheet.clientHeight * 0.18;
	sheet.scrollTo({ top: Math.max(0, top), behavior: "smooth" });
}

function setDots(n, on) {
	const el = $("#beat-dots");
	if (el.children.length !== n) el.innerHTML = Array.from({ length: n }, (_, i) => `<span class="${i === 0 ? "one" : ""}"></span>`).join("");
	[...el.children].forEach((d, i) => d.classList.toggle("on", i === on));
}
function setStatus(t) { const s = $("#status"); if (s.textContent !== t) s.textContent = t; }

// ---------- Transport ----------
async function togglePlay() {
	if (engine.playing) { engine.stop(); return; }
	if (!selected) return;
	applyMixer();
	engine.metronome = settings.metronome;
	engine.loopAll = settings.loopAll;
	await engine.start(selected, { countIn: settings.countIn });
}

function setTempo(bpm, remember = true) {
	bpm = Math.round(Math.max(40, Math.min(180, bpm)));
	engine.setTempo(bpm);
	$("#tempo").value = bpm;
	$("#tempo-out").textContent = bpm;
	if (remember && tuneName) { tempos[tuneName] = bpm; store.set("tempos", tempos); }
}

function applyMixer() {
	const def = data?.volumes || {};
	for (const i of INSTRUMENTS) engine.instrumentVolume[i] = (def[i] ?? 1) * (settings.vol[i] ?? 1);
	engine.muted = new Set(settings.mute);
	if (settings.muteMine && settings.myInstr) engine.muted.add(settings.myInstr);
	engine.setMasterVolume(settings.master);
}

engine.addEventListener("state", () => {
	document.body.classList.toggle("playing", engine.playing);
	$("#btn-play").setAttribute("aria-label", engine.playing ? "Stopp" : "Abspielen");
	if (!engine.playing) {
		setStatus("Bereit");
		setDots(4, -1);
		lastBeat = -1;
		$("#btn-follow").hidden = true;
		if (shown?.id !== selected?.id || shown?.countIn) renderSheet(selected); else { activeLine?.el.classList.remove("active"); activeLine = null; }
		releaseWake();
	} else {
		requestWake();
	}
	renderChips();
});

async function requestWake() {
	if (!settings.wake || !("wakeLock" in navigator) || wakeLock) return;
	try { wakeLock = await navigator.wakeLock.request("screen"); wakeLock.addEventListener("release", () => { wakeLock = null; }); } catch { /* nicht erlaubt */ }
}
function releaseWake() { wakeLock?.release().catch(() => {}); wakeLock = null; }
document.addEventListener("visibilitychange", () => { if (!document.hidden && engine.playing) requestWake(); });

// ---------- Einstellungen-UI ----------
function buildSettings() {
	const sel = $("#my-instr");
	sel.innerHTML = `<option value="">– keins –</option>` + INSTRUMENTS.map((i) => `<option value="${i}">${NAMES[i]}</option>`).join("");
	sel.value = settings.myInstr;
	sel.onchange = () => { settings.myInstr = sel.value; saveSettings(); applyMixer(); rerender(); };

	const bind = (id, key, after) => {
		const el = $(id);
		if (el.type === "checkbox") { el.checked = !!settings[key]; el.onchange = () => { settings[key] = el.checked; saveSettings(); after?.(); }; }
		else { el.value = settings[key]; el.oninput = () => { settings[key] = el.type === "range" ? Number(el.value) : el.value; saveSettings(); after?.(); }; }
	};
	bind("#s-mute-mine", "muteMine", applyMixer);
	bind("#s-only-mine", "onlyMine", rerender);
	bind("#s-mine-top", "mineTop", rerender);
	bind("#s-bars", "bars", rerender);
	bind("#s-zoom", "zoom", () => { applyZoom(); rerender(); });
	bind("#s-follow", "follow");
	bind("#s-flash", "flash");
	bind("#s-offset", "offset", () => { $("#s-offset-out").textContent = settings.offset; });
	bind("#s-wake", "wake");
	bind("#s-master", "master", applyMixer);
	$("#s-offset-out").textContent = settings.offset;

	const mixer = $("#mixer");
	mixer.innerHTML = "";
	for (const i of INSTRUMENTS) {
		const name = document.createElement("span");
		name.textContent = NAMES[i];
		const range = document.createElement("input");
		Object.assign(range, { type: "range", min: 0, max: 2, step: 0.05, value: settings.vol[i] ?? 1 });
		range.setAttribute("aria-label", "Lautstärke " + NAMES[i]);
		range.oninput = () => { settings.vol[i] = Number(range.value); saveSettings(); applyMixer(); };
		const m = document.createElement("button");
		m.className = "mute"; m.textContent = "M"; m.title = "Stumm";
		m.setAttribute("aria-pressed", String(settings.mute.includes(i)));
		m.onclick = () => {
			settings.mute = settings.mute.includes(i) ? settings.mute.filter((x) => x !== i) : [...settings.mute, i];
			m.setAttribute("aria-pressed", String(settings.mute.includes(i)));
			saveSettings(); applyMixer();
		};
		mixer.append(name, range, m);
	}

	const tog = (id, key, after) => {
		const b = $(id);
		b.setAttribute("aria-pressed", String(!!settings[key]));
		b.onclick = () => { settings[key] = !settings[key]; b.setAttribute("aria-pressed", String(settings[key])); saveSettings(); after?.(); };
	};
	tog("#t-countin", "countIn");
	tog("#t-metro", "metronome", () => { engine.metronome = settings.metronome; });
	tog("#t-loop", "loopAll", () => { engine.loopAll = settings.loopAll; });
	applyZoom();
	applyMixer();
}

function applyZoom() { document.documentElement.style.setProperty("--zoom", settings.zoom); }
function rerender() { if (shown) { const keep = shown; renderSheet(keep); lastIdx = -2; } }

// ---------- Seitenleisten ----------
function openDrawer(id) {
	closeDrawers();
	$(id).classList.add("open");
	$(id).setAttribute("aria-hidden", "false");
	$("#scrim").hidden = false;
	if (id === "#drawer") setTimeout(() => $("#search").focus({ preventScroll: true }), 200);
}
function closeDrawers() {
	for (const d of document.querySelectorAll(".drawer")) { d.classList.remove("open"); d.setAttribute("aria-hidden", "true"); }
	$("#scrim").hidden = true;
}

// ---------- URL ----------
function writeHash() {
	if (!tuneName || !selected) return;
	const h = `#${encodeURIComponent(tuneName)}/${encodeURIComponent(selected.patternName)}`;
	if (location.hash !== h) history.replaceState(null, "", h);
}
function parseHash() {
	const m = location.hash.slice(1).split("/");
	if (!m[0]) return null;
	try { return { tune: decodeURIComponent(m[0]), pattern: m[1] ? decodeURIComponent(m[1]) : undefined }; } catch { return null; }
}

// ---------- Hilfsfunktionen ----------
function esc(s) { return String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c])); }

function markdown(md) {
	const inline = (t) => esc(t)
		.replace(/\[([^\]]+)\]\((https?:[^)\s]+)\)/g, '<a href="$2" target="_blank" rel="noopener">$1</a>')
		.replace(/\*\*([^*]+)\*\*/g, "<b>$1</b>")
		.replace(/(^|[\s(])[*_]([^*_]+)[*_]/g, "$1<i>$2</i>");
	return md.split(/\n\s*\n/).map((block) => {
		const lines = block.split("\n");
		if (lines.every((l) => /^\s*[-*] /.test(l))) return "<ul>" + lines.map((l) => `<li>${inline(l.replace(/^\s*[-*] /, ""))}</li>`).join("") + "</ul>";
		const h = block.match(/^(#{1,4})\s+(.*)/);
		if (h) return `<h4>${inline(h[2])}</h4>`;
		return `<p>${inline(block.replace(/\n/g, " "))}</p>`;
	}).join("");
}

// ---------- Ereignisse ----------
$("#btn-play").onclick = togglePlay;
$("#tempo").oninput = (e) => setTempo(Number(e.target.value));
$("#tempo-down").onclick = () => setTempo(engine.bpm - 5);
$("#tempo-up").onclick = () => setTempo(engine.bpm + 5);
$("#btn-menu").onclick = () => openDrawer("#drawer");
$("#btn-settings").onclick = () => openDrawer("#settings");
$("#btn-close-drawer").onclick = closeDrawers;
$("#btn-close-settings").onclick = closeDrawers;
$("#scrim").onclick = closeDrawers;
$("#search").oninput = buildList;
$("#search").onkeydown = (e) => { if (e.key === "Enter") $("#tune-list button")?.click(); };
$("#btn-fav").onclick = () => {
	favorites.has(tuneName) ? favorites.delete(tuneName) : favorites.add(tuneName);
	store.set("favorites", [...favorites]);
	$("#btn-fav").setAttribute("aria-pressed", String(favorites.has(tuneName)));
	buildCats(); buildList();
};
$("#btn-follow").onclick = () => { userScrollAt = 0; $("#btn-follow").hidden = true; if (activeLine) follow(activeLine.el); };
for (const ev of ["wheel", "touchmove"]) $("#sheet").addEventListener(ev, () => { if (engine.playing) userScrollAt = Date.now(); }, { passive: true });
addEventListener("hashchange", () => { const h = parseHash(); if (h && data?.tunes[h.tune] && (h.tune !== tuneName || h.pattern !== selected?.patternName)) openTune(h.tune, h.pattern); });
addEventListener("resize", () => { clearTimeout(rerender.t); rerender.t = setTimeout(rerender, 150); });
addEventListener("keydown", (e) => {
	if (e.target.matches("input, select, textarea")) return;
	if (e.key === " ") { e.preventDefault(); togglePlay(); }
	else if (e.key === "ArrowUp" || e.key === "+") { e.preventDefault(); setTempo(engine.bpm + 5); }
	else if (e.key === "ArrowDown" || e.key === "-") { e.preventDefault(); setTempo(engine.bpm - 5); }
	else if (e.key === "Escape") closeDrawers();
	else if (e.key === "ArrowRight" || e.key === "ArrowLeft") {
		const chips = [...document.querySelectorAll("#patterns .chip[data-id]")];
		const i = chips.findIndex((c) => c.classList.contains("selected"));
		chips[(i + (e.key === "ArrowRight" ? 1 : -1) + chips.length) % chips.length]?.click();
	}
});

if ("serviceWorker" in navigator && location.protocol !== "file:") navigator.serviceWorker.register("sw.js").catch(() => {});

requestAnimationFrame(frame);
load();
