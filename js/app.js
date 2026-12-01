import { Engine, INSTRUMENTS, preparePattern } from "./engine.js";
import {
	ALL, loadCustomTunes, saveCustomTunes, tunesFile, parseTunesFile,
	loadRepertoire, saveRepertoire, repHasTune, repHasPattern, repIsEmpty,
	downloadJSON, pickTextFile, safeFilename
} from "./library.js";
import { openEditor } from "./editor.js";
import { openRepertoire } from "./repertoire.js";

const NAMES = {
	ls: "Tiefe Surdo", ms: "Mittlere Surdo", hs: "Hohe Surdo", re: "Repi", sn: "Snare",
	ta: "Tamborim", ag: "Agogô", sh: "Shaker", ot: "Sprechchor"
};
const SHORT = { ls: "Tief", ms: "Mittel", hs: "Hoch", re: "Repi", sn: "Snare", ta: "Tambo", ag: "Agogô", sh: "Shaker", ot: "Ruf" };
const COLORS = { ls: "#3a5ba0", ms: "#4f7bd0", hs: "#7aa2ef", re: "#d6261c", sn: "#e08a00", ta: "#2e9d57", ag: "#a35bd6", sh: "#8a8a8a", ot: "#c2185b" };
const CATS = {
	own: "Eigene", common: "Häufig", new: "Neu", easy: "Einfach", medium: "Mittel", tricky: "Schwer",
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
	bars: "auto", zoom: 1, follow: true, flash: false, offset: 0, wake: true, preview: true,
	countIn: false, metronome: false, loopAll: false, master: 1,
	vol: Object.fromEntries(INSTRUMENTS.map((i) => [i, 1])), mute: [], solo: []
}, store.get("settings", {}));
if (!Array.isArray(settings.solo)) settings.solo = [];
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
let official = {};         // Tunes aus tunes.json
let custom = loadCustomTunes(); // eigene Tunes (localStorage)
let rep = loadRepertoire();     // Repertoire-Filter
let showAllPatterns = false;    // Repertoire-Filter für diesen Tune kurz aufheben
let song = null;                // laufender Beispiel-Ablauf: Liste der Patterns

// ---------- Daten laden ----------
async function load() {
	try {
		const res = await fetch("data/tunes.json", { cache: "no-cache" });
		data = await res.json();
	} catch (e) {
		$("#notation").innerHTML = `<p class="empty">Die Tune-Daten konnten nicht geladen werden.<br><small>${e}</small></p>`;
		return;
	}
	official = data.tunes;
	mergeCustom();
	buildCats();
	renderRepBar();
	buildList();
	buildSettings();
	const fromHash = parseHash();
	const last = store.get("last", null);
	const start = fromHash?.tune && data.tunes[fromHash.tune] ? fromHash : (last && data.tunes[last.tune] ? last : { tune: data.tuneOfTheYear || Object.keys(data.tunes)[0] });
	openTune(start.tune, start.pattern);
	engine.init().catch(console.error);
}

/** Eigene Tunes zu den offiziellen dazunehmen. */
function mergeCustom() {
	const tunes = { ...official };
	for (const [n, t] of Object.entries(custom)) tunes[n] = { ...t, categories: ["own"], custom: true };
	data.tunes = tunes;
	getPattern.cache = new Map();
	const d = new Date(data.generated);
	const own = Object.keys(custom).length;
	$("#data-info").innerHTML = `${Object.keys(official).length} Tunes${own ? ` + ${own} eigene` : ""} · Stand ${d.toLocaleDateString("de-DE")} · <a href="${esc(data.source)}" target="_blank" rel="noopener">Quelle</a>`;
	$("#btn-export-own").hidden = !own;
}
const isCustom = (n) => !!custom[n];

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
		if (rep.active && !repIsEmpty(rep) && !repHasTune(rep, n)) return false;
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
	if (!names.length) ul.innerHTML = `<li class="sep">Nichts gefunden${rep.active && !repIsEmpty(rep) ? " – der Repertoire-Filter ist aktiv" : ""}</li>`;
}

// ---------- Tune öffnen ----------
function openTune(name, patternName) {
	const tune = data.tunes[name];
	if (!tune) return;
	if (engine.playing && name !== tuneName) engine.stop();
	if (name !== tuneName) showAllPatterns = false;
	tuneName = name;
	$("#tune-title").textContent = tuneLabel(name);
	document.title = tuneLabel(name) + " – RoR Übungsplayer";
	const pats = Object.keys(tune.patterns).filter((p) => patternVisible(name, p));
	const pName = patternName && tune.patterns[patternName] ? patternName
		: (pats.includes("Tune") ? "Tune" : pats[0] || Object.keys(tune.patterns)[0]);
	const bpm = tempos[name] || tune.speed || data.defaultSpeed || 100;
	setTempo(bpm, false);
	$("#btn-fav").setAttribute("aria-pressed", String(favorites.has(name)));
	renderInfo(tune);
	selectPattern(pName);
	buildList();
}

/** Pattern im Repertoire? (Tunes außerhalb des Repertoires zeigen alles.) */
function patternVisible(tName, pName) {
	if (!rep.active || showAllPatterns || rep.tunes[tName] === undefined || rep.tunes[tName] === ALL) return true;
	return repHasPattern(rep, tName, pName);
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
	const queuedId = engine.queue[0]?.id ?? songInfo(pos)?.nextDiff?.id;
	let hidden = 0;
	for (const pName of Object.keys(tune.patterns)) {
		const p = getPattern(tuneName, pName);
		if (!patternVisible(tuneName, pName) && selected?.id !== p.id && playingId !== p.id) { hidden++; continue; }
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
	if (hidden || (showAllPatterns && rep.active && Array.isArray(rep.tunes[tuneName]))) {
		const b = document.createElement("button");
		b.className = "chip ghost";
		b.textContent = showAllPatterns ? "nur Repertoire" : `+${hidden} weitere`;
		b.title = showAllPatterns ? "Nur die Patterns aus dem Repertoire zeigen" : "Patterns zeigen, die nicht im Repertoire sind";
		b.onclick = () => { showAllPatterns = !showAllPatterns; renderChips(); };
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
	if (song) { song = null; updateSongBanner(null); } // eigene Auswahl beendet den Beispiel-Ablauf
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
	nextPreviewKey = null;
	updateNextPreview(engine.position(settings.offset / 1000));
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
	song = items;
	engine.start(items[0], { sequence: items, countIn: settings.countIn });
}

/**
 * Wo steht der Beispiel-Ablauf gerade? Liefert u. a. das aktuelle Teil,
 * wie oft es noch wiederholt wird und das nächste *andere* Teil.
 */
function songInfo(pos) {
	if (!song || !pos) return null;
	if (pos.pattern.countIn) return { countIn: true, nextDiff: song[0], total: song.length };
	const i = pos.seqPos;
	if (i == null || !song[i]) return null;
	const id = song[i].id;
	let s = i, e = i;
	while (s > 0 && song[s - 1].id === id) s--;
	while (e < song.length - 1 && song[e + 1].id === id) e++;
	return {
		index: i, total: song.length, current: song[i],
		rep: i - s + 1, reps: e - s + 1,        // z. B. Tune 2/4
		lastOfRun: i === e,
		nextDiff: song[e + 1] || null            // null = Ende
	};
}

function partLabel(p) {
	return esc(p.displayName) + (p.tuneName !== tuneName ? ` <small>(${esc(tuneLabel(p.tuneName))})</small>` : "");
}

function updateSongBanner(pos) {
	const el = $("#song-banner");
	const info = songInfo(pos);
	if (!info) { if (!el.hidden) el.hidden = true; return; }
	let now, progress, beatsLeft = Infinity;
	if (info.countIn) {
		now = "Einzähler";
		progress = 0;
		beatsLeft = pos.idx >= 0 ? 4 - pos.idx : 4;
	} else {
		const p = pos.pattern;
		now = `<b>${partLabel(p)}</b>${info.reps > 1 ? ` ${info.rep}/${info.reps}` : ""}`;
		progress = (info.index + (pos.idx >= 0 ? pos.idx / p.total : 0)) / info.total;
		if (info.lastOfRun && pos.idx >= 0) beatsLeft = Math.ceil((p.total - pos.idx) / p.time);
	}
	const soon = beatsLeft <= 4;
	const next = info.nextDiff ? `<b>${partLabel(info.nextDiff)}</b>` : "<b>Ende</b>";
	const html = `<div class="sb-bar" style="width:${(progress * 100).toFixed(1)}%"></div>
		<span class="sb-now"><span class="sb-step">${info.countIn ? "" : `Teil ${info.index + 1}/${info.total} · `}</span>Jetzt: ${now}</span>
		<span class="sb-next">Als Nächstes: ${next}${soon ? ` <span class="sb-count">in ${beatsLeft}</span>` : ""}</span>`;
	if (el.dataset.html !== html) { el.innerHTML = html; el.dataset.html = html; }
	el.classList.toggle("soon", soon);
	el.hidden = false;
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

	const { frag, lines, L } = buildLines(p);
	el.append(frag);
	view = { p, L, lines };
	nextPreviewKey = null; // Vorschau passend zum neuen Layout neu aufbauen
}

/** Baut die Notenzeilen eines Patterns. maxLines begrenzt die Zeilen (ohne Auftakt). */
function buildLines(p, maxLines = Infinity) {
	let rows = rowsFor(p);
	if (!rows.length) rows = ["rest"]; // Stille-Breaks: leere Zeile zum Mitzählen
	const L = lineStrokesFor(p);
	const lines = [];
	if (p.upbeat) lines.push({ start: 0, len: p.upbeat, upbeat: true });
	for (let s = p.upbeat; s < p.total && lines.length - (p.upbeat ? 1 : 0) < maxLines; s += L) lines.push({ start: s, len: Math.min(L, p.total - s) });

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
	return { frag, lines, L };
}

// ---------- Vorschau: was kommt als Nächstes ----------
let nextPreviewKey = null;

/** Nächster Teil und ob der Wechsel unmittelbar bevorsteht (letzter Takt vor dem Wechsel). */
function nextUp(pos) {
	if (!engine.playing || !pos) return null;
	const cur = pos.pattern;
	if (pos.upcoming) return { p: pos.upcoming, soon: true };
	const lastBar = (switchesAfterPass) => switchesAfterPass && pos.idx >= 0 && cur.total - pos.idx <= cur.time * 4;
	if (cur.countIn) {
		const p = engine.queue[0] || (song ? song[0] : engine.afterCountIn);
		return p ? { p, soon: true } : null;
	}
	if (engine.queue[0]) return { p: engine.queue[0], soon: lastBar(true) };
	const info = songInfo(pos);
	if (info) return info.nextDiff ? { p: info.nextDiff, soon: lastBar(info.lastOfRun) } : null;
	if (!cur.loop && !engine.loopAll && engine.home && engine.home.id !== cur.id) return { p: engine.home, soon: lastBar(true) };
	return null;
}

function updateNextPreview(pos) {
	const el = $("#next-preview");
	const next = settings.preview ? nextUp(pos) : null;
	if (!next) {
		if (!el.hidden) { el.hidden = true; el.innerHTML = ""; nextPreviewKey = null; }
		return;
	}
	el.classList.toggle("soon", next.soon);
	if (nextPreviewKey === next.p.id) return;
	nextPreviewKey = next.p.id;
	const p = next.p;
	el.innerHTML = `<div class="pattern-head"><h2><span class="np-label">Als Nächstes:</span> ${esc(p.displayName)}${p.tuneName !== tuneName ? ` <small>(${esc(tuneLabel(p.tuneName))})</small>` : ""}</h2></div>`;
	const { frag, lines } = buildLines(p, 2);
	el.append(frag);
	const shownStrokes = lines.reduce((a, l) => a + l.len, 0);
	if (shownStrokes < p.total) el.insertAdjacentHTML("beforeend", `<p class="np-more">… und ${Math.ceil((p.total - shownStrokes) / (p.time * 4))} weitere Takte</p>`);
	el.hidden = false;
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
		updateSongBanner(pos);
		updateNextPreview(pos);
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
	updateNextPreview(pos);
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
			((p.loop || engine.loopAll) && !song ? ` · ${pos.iteration + 1}. Durchlauf` : "") +
			(next ? ` · danach: ${next.displayName}` : ""));
		updateSongBanner(pos);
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
	song = null;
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
	if (settings.solo.length) {
		// Solo: alle anderen Instrumente stumm (Solo hat Vorrang vor M und „mein Instrument stumm“)
		engine.muted = new Set(INSTRUMENTS.filter((i) => !settings.solo.includes(i)));
	} else {
		engine.muted = new Set(settings.mute);
		if (settings.muteMine && settings.myInstr) engine.muted.add(settings.myInstr);
	}
	engine.setMasterVolume(settings.master);
}

engine.addEventListener("state", () => {
	document.body.classList.toggle("playing", engine.playing);
	$("#btn-play").setAttribute("aria-label", engine.playing ? "Stopp" : "Abspielen");
	if (!engine.playing) {
		setStatus("Bereit");
		song = null;
		updateSongBanner(null);
		updateNextPreview(null);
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
	bind("#s-preview", "preview", () => { nextPreviewKey = null; if (engine.playing) updateNextPreview(engine.position(settings.offset / 1000)); });
	bind("#s-flash", "flash");
	bind("#s-offset", "offset", () => { $("#s-offset-out").textContent = settings.offset; });
	bind("#s-wake", "wake");
	bind("#s-master", "master", applyMixer);
	$("#s-offset-out").textContent = settings.offset;

	const mixer = $("#mixer");
	mixer.innerHTML = "";
	const updateMixerState = () => {
		for (const row of mixer.querySelectorAll("[data-instr]")) {
			const i = row.dataset.instr;
			row.querySelector(".mute").setAttribute("aria-pressed", String(settings.mute.includes(i)));
			row.querySelector(".solo").setAttribute("aria-pressed", String(settings.solo.includes(i)));
			// durch Solo stummgeschaltet: Regler ausgegraut
			row.classList.toggle("silenced", settings.solo.length > 0 && !settings.solo.includes(i));
		}
		saveSettings(); applyMixer();
	};
	for (const i of INSTRUMENTS) {
		const name = document.createElement("span");
		name.textContent = NAMES[i];
		const range = document.createElement("input");
		Object.assign(range, { type: "range", min: 0, max: 2, step: 0.05, value: settings.vol[i] ?? 1 });
		range.setAttribute("aria-label", "Lautstärke " + NAMES[i]);
		range.oninput = () => { settings.vol[i] = Number(range.value); saveSettings(); applyMixer(); };
		const m = document.createElement("button");
		m.className = "mute"; m.textContent = "M"; m.title = "Stumm";
		m.setAttribute("aria-label", NAMES[i] + " stumm");
		m.onclick = () => {
			settings.mute = settings.mute.includes(i) ? settings.mute.filter((x) => x !== i) : [...settings.mute, i];
			updateMixerState();
		};
		const so = document.createElement("button");
		so.className = "solo"; so.textContent = "S"; so.title = "Solo: alle anderen Instrumente stumm";
		so.setAttribute("aria-label", NAMES[i] + " solo");
		so.onclick = () => {
			settings.solo = settings.solo.includes(i) ? settings.solo.filter((x) => x !== i) : [...settings.solo, i];
			updateMixerState();
		};
		const row = document.createElement("div");
		row.className = "mixer-row";
		row.dataset.instr = i;
		row.append(name, range, m, so);
		mixer.append(row);
	}
	const reset = document.createElement("button");
	reset.className = "link mixer-reset";
	reset.textContent = "Solo/Stumm zurücksetzen";
	reset.onclick = () => { settings.solo = []; settings.mute = []; updateMixerState(); };
	mixer.append(reset);
	updateMixerState();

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

// ---------- Repertoire ----------
function renderRepBar() {
	const el = $("#rep-bar");
	if (repIsEmpty(rep)) {
		el.innerHTML = `<button type="button" class="rep-setup" id="rep-open">Repertoire der Gruppe festlegen …</button>`;
	} else {
		el.innerHTML = `<label class="check"><input type="checkbox" id="rep-toggle"${rep.active ? " checked" : ""}>
			<span>Nur Repertoire${rep.name ? ` <b>${esc(rep.name)}</b>` : ""}</span></label>
			<button type="button" class="link" id="rep-open">Bearbeiten</button>`;
		$("#rep-toggle").onchange = (e) => { rep.active = e.target.checked; saveRepertoire(rep); afterRepChange(); };
	}
	$("#rep-open").onclick = openRep;
}
function afterRepChange() { buildList(); renderChips(); }
function openRep() {
	openRepertoire({
		rep,
		tuneNames: sortedTunes(),
		label: tuneLabel,
		patternsOf: (n) => Object.entries(data.tunes[n].patterns).map(([k, p]) => ({ name: k, label: p.displayName || k })),
		onChange: (r) => { saveRepertoire(r); renderRepBar(); afterRepChange(); }
	});
}

// ---------- Eigene Tunes & Austauschdateien ----------
const UI = { names: NAMES, short: SHORT, colors: COLORS, get strokes() { return data.strokes || {}; } };

/** Tune ohne interne Felder, so wie er in einer Datei steht. */
function plainTune(n) {
	const { custom: _c, categories, ...t } = data.tunes[n];
	return isCustom(n) ? t : { categories, ...t };
}

function uniqueName(base) {
	let n = base, i = 2;
	while (data.tunes[n]) n = `${base} ${i++}`;
	return n;
}

function persistCustom() {
	saveCustomTunes(custom);
	mergeCustom();
	buildCats();
}

function addToRepertoire(n) {
	if (rep.active && !repIsEmpty(rep) && !repHasTune(rep, n)) { rep.tunes[n] = ALL; saveRepertoire(rep); }
}

function editTune(n, { copy = false } = {}) {
	const isNew = n == null;
	const oldName = isNew || copy ? null : n;
	openEditor({
		name: isNew ? "" : copy ? uniqueName(`${tuneLabel(n)} (eigene Version)`) : n,
		tune: isNew ? null : structuredClone(data.tunes[n]),
		ui: UI,
		engine,
		validateName: (name) => {
			if (!name) return "Bitte einen Namen für den Tune eingeben.";
			if (official[name]) return `Es gibt schon einen offiziellen Tune „${name}“. Bitte einen anderen Namen wählen.`;
			if (custom[name] && name !== oldName) return `Es gibt schon einen eigenen Tune „${name}“.`;
			return null;
		},
		onSave: (name, tune) => {
			if (oldName && oldName !== name) {
				delete custom[oldName];
				if (rep.tunes[oldName] !== undefined) { rep.tunes[name] = rep.tunes[oldName]; delete rep.tunes[oldName]; }
				if (favorites.delete(oldName)) favorites.add(name);
				store.set("favorites", [...favorites]);
			}
			custom[name] = tune;
			addToRepertoire(name);
			saveRepertoire(rep);
			persistCustom();
			openTune(name, selected?.tuneName === name ? selected.patternName : undefined);
		}
	});
}

function deleteTune(n) {
	if (!isCustom(n) || !confirm(`Eigenen Tune „${tuneLabel(n)}“ löschen? Das lässt sich nicht rückgängig machen.`)) return;
	if (engine.playing) engine.stop();
	delete custom[n];
	if (rep.tunes[n] !== undefined) { delete rep.tunes[n]; saveRepertoire(rep); }
	favorites.delete(n);
	store.set("favorites", [...favorites]);
	persistCustom();
	renderRepBar();
	openTune(data.tuneOfTheYear && data.tunes[data.tuneOfTheYear] ? data.tuneOfTheYear : sortedTunes()[0]);
}

function exportTunes(names, filename) {
	const tunes = Object.fromEntries(names.map((n) => [n, plainTune(n)]));
	downloadJSON(`${safeFilename(filename)}.tunes.json`, tunesFile(tunes));
}

async function importTunes() {
	const text = await pickTextFile();
	if (text == null) return;
	let res;
	try { res = parseTunesFile(text); } catch (e) { alert(e.message); return; }
	const added = [];
	for (const [n, t] of Object.entries(res.tunes)) {
		let name = n;
		if (official[n]) {
			if (JSON.stringify(normalizeForCompare(official[n])) === JSON.stringify(normalizeForCompare(t))) continue; // unverändert
			name = uniqueName(`${n} (eigene)`);
		} else if (custom[n] && !confirm(`Es gibt schon einen eigenen Tune „${n}“. Überschreiben?\n(Abbrechen = als Kopie einlesen)`)) {
			name = uniqueName(n);
		}
		custom[name] = t;
		addToRepertoire(name);
		added.push(name);
	}
	if (!added.length) { alert("Alle Tunes aus der Datei sind schon vorhanden."); return; }
	saveRepertoire(rep);
	persistCustom();
	renderRepBar();
	openTune(added[0]);
	closeDrawers();
	alert(`${added.length === 1 ? "1 Tune" : added.length + " Tunes"} eingelesen:\n${added.join("\n")}` +
		(res.errors.length ? `\n\nNicht lesbar:\n${res.errors.join("\n")}` : ""));
}
function normalizeForCompare(t) { return Object.fromEntries(Object.entries(t.patterns).map(([k, p]) => [k, p.notes])); }

// Menü „⋯“ für den aktuellen Tune
function toggleTuneMenu(show) {
	const menu = $("#tune-menu");
	show ??= menu.hidden;
	if (!show) { menu.hidden = true; return; }
	const own = isCustom(tuneName);
	const items = [
		["Als Datei exportieren", () => exportTunes([tuneName], tuneLabel(tuneName))],
		own ? ["Bearbeiten", () => editTune(tuneName)] : ["Als eigenen Tune bearbeiten (Kopie)", () => editTune(tuneName, { copy: true })],
		own ? ["Kopie anlegen", () => editTune(tuneName, { copy: true })] : null,
		own ? ["Löschen", () => deleteTune(tuneName), "danger"] : null
	].filter(Boolean);
	menu.innerHTML = "";
	for (const [label, fn, cls] of items) {
		const b = document.createElement("button");
		b.type = "button";
		b.textContent = label;
		if (cls) b.className = cls;
		b.onclick = () => { menu.hidden = true; fn(); };
		menu.append(b);
	}
	menu.hidden = false;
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
$("#btn-more").onclick = (e) => { e.stopPropagation(); toggleTuneMenu(); };
document.addEventListener("click", (e) => { if (!e.target.closest("#tune-menu")) $("#tune-menu").hidden = true; });
$("#btn-new-tune").onclick = () => { closeDrawers(); editTune(null); };
$("#btn-import").onclick = importTunes;
$("#btn-export-own").onclick = () => exportTunes(Object.keys(custom), "eigene-tunes");
$("#btn-follow").onclick = () => { userScrollAt = 0; $("#btn-follow").hidden = true; if (activeLine) follow(activeLine.el); };
for (const ev of ["wheel", "touchmove"]) $("#sheet").addEventListener(ev, () => { if (engine.playing) userScrollAt = Date.now(); }, { passive: true });
addEventListener("hashchange", () => { const h = parseHash(); if (h && data?.tunes[h.tune] && (h.tune !== tuneName || h.pattern !== selected?.patternName)) openTune(h.tune, h.pattern); });
addEventListener("resize", () => { clearTimeout(rerender.t); rerender.t = setTimeout(rerender, 150); });
addEventListener("keydown", (e) => {
	if (e.target.matches("input, select, textarea") || document.querySelector("dialog[open]")) return;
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
