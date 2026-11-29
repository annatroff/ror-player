// Eigene Tunes, Repertoire-Filter und Austauschdateien.
// Alles wird im Browser (localStorage) gespeichert und kann als JSON-Datei
// exportiert und wieder eingelesen werden.
import { INSTRUMENTS } from "./engine.js";

export const TUNE_FORMAT = "ror-uebungsplayer-tunes";
export const REPERTOIRE_FORMAT = "ror-uebungsplayer-repertoire";
export const ALL = "*"; // im Repertoire: alle Patterns eines Tunes (auch künftige)

const KEY_CUSTOM = "ror.customTunes";
const KEY_REP = "ror.repertoire";

function read(k, d) { try { const v = localStorage.getItem(k); return v == null ? d : JSON.parse(v); } catch { return d; } }
function write(k, v) {
	try { localStorage.setItem(k, JSON.stringify(v)); return true; }
	catch { alert("Speichern im Browser nicht möglich (privater Modus oder Speicher voll)."); return false; }
}

const isObj = (v) => v && typeof v === "object" && !Array.isArray(v);
const str = (v, max) => (typeof v === "string" ? v.trim().slice(0, max) : "");
function int(v, min, max, d) { const n = Math.round(Number(v)); return Number.isFinite(n) ? Math.max(min, Math.min(max, n)) : d; }
const httpsUrl = (v) => (typeof v === "string" && /^https:\/\/[^\s"<>]+$/.test(v) ? v : undefined);

// ---------- Tunes ----------

/** Prüft einen Tune aus einer Datei und bringt ihn in die Form von tunes.json. */
export function normalizeTune(raw) {
	if (!isObj(raw) || !isObj(raw.patterns)) throw new Error("keine Patterns gefunden");
	const patterns = {};
	for (const [name, p] of Object.entries(raw.patterns)) {
		const pName = str(name, 80);
		if (!pName || !isObj(p)) continue;
		const time = int(p.time, 1, 24, 4);
		const length = int(p.length, 1, 512, 4);
		const upbeat = int(p.upbeat, 0, time * 4, 0);
		const total = length * time + upbeat;
		const notes = {};
		for (const i of INSTRUMENTS) {
			const s = p.notes?.[i];
			if (typeof s !== "string") continue;
			const clean = Array.from(s).slice(0, total).join("").replace(/\s+$/, "");
			if (clean) notes[i] = clean;
		}
		const out = { time, length };
		if (upbeat) out.upbeat = upbeat;
		if (p.loop) out.loop = true;
		const dn = str(p.displayName, 80);
		if (dn && dn !== pName) out.displayName = dn;
		if (isObj(p.volumeHack)) out.volumeHack = p.volumeHack;
		out.notes = notes;
		patterns[pName] = out;
	}
	if (!Object.keys(patterns).length) throw new Error("keine gültigen Patterns");
	const t = { categories: [] };
	const dn = str(raw.displayName, 80);
	if (dn) t.displayName = dn;
	if (raw.speed != null) t.speed = int(raw.speed, 40, 180, 100);
	const desc = str(raw.description, 10000);
	if (desc) t.description = desc;
	if (httpsUrl(raw.sheet)) t.sheet = raw.sheet;
	if (httpsUrl(raw.video)) t.video = raw.video;
	if (Array.isArray(raw.exampleSong)) {
		const song = raw.exampleSong.filter((s) => typeof s === "string" && patterns[s]);
		if (song.length) t.exampleSong = song;
	}
	t.patterns = patterns;
	return t;
}

export function loadCustomTunes() {
	const raw = read(KEY_CUSTOM, {});
	const out = {};
	if (isObj(raw)) for (const [n, t] of Object.entries(raw)) { try { out[n] = normalizeTune(t); } catch { /* kaputt: weglassen */ } }
	return out;
}
export function saveCustomTunes(tunes) { return write(KEY_CUSTOM, tunes); }

/** Austauschdatei für einen oder mehrere Tunes. */
export function tunesFile(tunes) {
	return { format: TUNE_FORMAT, version: 1, exported: new Date().toISOString(), tunes };
}

/** Liest eine Tune-Datei. Akzeptiert auch tunes.json oder einen einzelnen Tune. */
export function parseTunesFile(text) {
	let obj;
	try { obj = JSON.parse(text); } catch { throw new Error("Die Datei ist keine gültige JSON-Datei."); }
	let tunes;
	if (obj?.format === REPERTOIRE_FORMAT) throw new Error("Das ist eine Repertoire-Datei. Bitte unter „Repertoire“ einlesen.");
	if (isObj(obj?.tunes)) tunes = obj.tunes;
	else if (isObj(obj?.patterns)) tunes = { [str(obj.name, 80) || "Importierter Tune"]: obj };
	else throw new Error("In der Datei wurden keine Tunes gefunden.");
	const out = {};
	const errors = [];
	for (const [n, t] of Object.entries(tunes)) {
		const name = str(n, 80);
		if (!name) continue;
		try { out[name] = normalizeTune(t); } catch (e) { errors.push(`${name}: ${e.message}`); }
	}
	if (!Object.keys(out).length) throw new Error("Keine gültigen Tunes in der Datei." + (errors.length ? "\n" + errors.join("\n") : ""));
	return { tunes: out, errors };
}

// ---------- Repertoire ----------
// { name, active, tunes: { [tuneName]: "*" | [patternName, …] } }

export function normalizeRepertoire(r) {
	const tunes = {};
	if (isObj(r?.tunes)) {
		for (const [n, v] of Object.entries(r.tunes)) {
			if (v === ALL || v === true) tunes[n] = ALL;
			else if (Array.isArray(v)) { const list = [...new Set(v.filter((x) => typeof x === "string"))]; if (list.length) tunes[n] = list; }
		}
	}
	return { name: str(r?.name, 80), active: !!r?.active, tunes };
}

export function loadRepertoire() { return normalizeRepertoire(read(KEY_REP, null)); }
export function saveRepertoire(rep) { return write(KEY_REP, rep); }

export function repertoireFile(rep) {
	return { format: REPERTOIRE_FORMAT, version: 1, name: rep.name, exported: new Date().toISOString(), tunes: rep.tunes };
}

export function parseRepertoireFile(text) {
	let obj;
	try { obj = JSON.parse(text); } catch { throw new Error("Die Datei ist keine gültige JSON-Datei."); }
	if (obj?.format === TUNE_FORMAT) throw new Error("Das ist eine Tune-Datei. Bitte über „Tunes einlesen“ öffnen.");
	if (obj?.format !== REPERTOIRE_FORMAT && !isObj(obj?.tunes)) throw new Error("Das ist keine Repertoire-Datei.");
	const rep = normalizeRepertoire(obj);
	rep.active = true;
	return rep;
}

export const repHasTune = (rep, tune) => rep.tunes[tune] !== undefined;
export const repHasPattern = (rep, tune, pat) => rep.tunes[tune] === ALL || (Array.isArray(rep.tunes[tune]) && rep.tunes[tune].includes(pat));
export const repIsEmpty = (rep) => !Object.keys(rep.tunes).length;

// ---------- Dateien ----------

export function safeFilename(s) {
	return String(s).normalize("NFC").replace(/[^\p{L}\p{N} _-]+/gu, "").trim().replace(/\s+/g, "-").slice(0, 60) || "export";
}

export function downloadJSON(filename, obj) {
	const blob = new Blob([JSON.stringify(obj, null, "\t")], { type: "application/json" });
	const a = document.createElement("a");
	a.href = URL.createObjectURL(blob);
	a.download = filename;
	document.body.append(a);
	a.click();
	a.remove();
	setTimeout(() => URL.revokeObjectURL(a.href), 2000);
}

/** Öffnet die Dateiauswahl und liefert den Textinhalt (oder null bei Abbruch). */
export function pickTextFile(accept = ".json,application/json") {
	return new Promise((resolve) => {
		const input = document.createElement("input");
		input.type = "file";
		input.accept = accept;
		input.onchange = async () => {
			const f = input.files?.[0];
			if (!f) return resolve(null);
			if (f.size > 5e6) { alert("Die Datei ist zu groß."); return resolve(null); }
			resolve(await f.text());
		};
		input.click();
	});
}
