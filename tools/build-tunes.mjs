#!/usr/bin/env node
/**
 * Extrahiert alle Tunes, Breaks, Beschreibungen und Audio-Samples aus dem
 * offiziellen RoR-Player-Quellcode (https://github.com/beatboxjs/ror-player)
 * und schreibt sie als statische Dateien in dieses Repository.
 *
 * Aufruf:  node tools/build-tunes.mjs <pfad-zu-ror-player> [ausgabeordner]
 *
 * Benötigt nur esbuild (siehe tools/package.json). Die Abhängigkeiten des
 * offiziellen Players (Vue, zod, …) werden nicht gebraucht: defaultTunes.ts
 * wird mit kleinen Ersatzmodulen gebündelt; einfache Einstellungen werden als
 * Text aus config.ts gelesen.
 */
import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import { pathToFileURL, fileURLToPath } from "node:url";
import { createRequire } from "node:module";

const here = path.dirname(fileURLToPath(import.meta.url));
const rorDir = path.resolve(process.argv[2] || "ror-player");
const outDir = path.resolve(process.argv[3] || path.join(here, ".."));

const require = createRequire(import.meta.url);
const esbuild = require("esbuild");

const INSTRUMENTS = ["ls", "ms", "hs", "re", "sn", "ta", "ag", "sh", "ot"];

// ---- Ersatzmodule für die Imports von defaultTunes.ts ----------------------
const stubs = {
	// Als echte ES-Module, weil der offizielle Player "type": "module" nutzt:
	// esbuild ignoriert dann __esModule bei CommonJS-Ersatzmodulen.
	config: `export default { instrumentKeys: ${JSON.stringify(INSTRUMENTS)} };`,
	utils: `export const clone = (v) => v === undefined ? v : JSON.parse(JSON.stringify(v));`,
	pattern: `export const normalizePattern = (p) => p;`,
	tune: `export const normalizeTune = (t) => t;`,
	empty: `export default {};`
};

const stubPlugin = {
	name: "ror-stubs",
	setup(build) {
		build.onResolve({ filter: /.*/ }, (args) => {
			if (args.kind === "entry-point") return null;
			const p = args.path;
			if (/(^|\/)config$/.test(p)) return { path: "config", namespace: "stub" };
			if (/(^|\/)utils$/.test(p)) return { path: "utils", namespace: "stub" };
			if (/state\/pattern$/.test(p)) return { path: "pattern", namespace: "stub" };
			if (/state\/tune$/.test(p)) return { path: "tune", namespace: "stub" };
			return { path: "empty", namespace: "stub" };
		});
		build.onLoad({ filter: /.*/, namespace: "stub" }, (args) => ({ contents: stubs[args.path], loader: "js" }));
	}
};

async function loadTunes() {
	const res = await esbuild.build({
		entryPoints: [path.join(rorDir, "src/defaultTunes.ts")],
		bundle: true,
		format: "esm",
		platform: "node",
		write: false,
		logLevel: "silent",
		plugins: [stubPlugin]
	});
	const tmp = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "ror-")), "tunes.mjs");
	fs.writeFileSync(tmp, res.outputFiles[0].text);
	return (await import(pathToFileURL(tmp).href)).default;
}

/** Liest einfache Einstellungen (Schlag-Symbole, Tempo, Lautstärken) als Text aus config.ts. */
function readConfig() {
	const src = fs.readFileSync(path.join(rorDir, "src/config.ts"), "utf8");
	const block = (name, from = 0) => {
		const start = src.indexOf(name + ": {", from);
		if (start < 0) return "";
		const open = src.indexOf("{", start);
		let depth = 0;
		for (let i = open; i < src.length; i++) {
			if (src[i] === "{") depth++;
			else if (src[i] === "}" && --depth === 0) return src.slice(open + 1, i);
		}
		return "";
	};
	const strokes = {};
	const strokeLine = /^\s*"((?:\\.|[^"\\])+)"\s*:\s*"([^"]*)"/gm;
	for (const m of block("strokes", src.indexOf("const config")).matchAll(strokeLine))
		strokes[JSON.parse(`"${m[1]}"`)] = m[2];
	const volumes = {};
	for (const m of block("volumes", src.indexOf('"Defaults"')).matchAll(/(\w\w):\s*([\d.]+)/g))
		volumes[m[1]] = Number(m[2]);
	return {
		strokes,
		volumes: Object.keys(volumes).length ? volumes : null,
		defaultSpeed: Number((src.match(/defaultSpeed:\s*(\d+)/) || [])[1]) || 100,
		tuneOfTheYear: (src.match(/tuneOfTheYear:\s*"([^"]+)"/) || [])[1] || null
	};
}

function patternToStrings(p) {
	const out = {};
	const total = (p.length || 4) * (p.time || 4) + (p.upbeat || 0);
	for (const k of INSTRUMENTS) {
		const v = p[k];
		if (!v) continue;
		const arr = Array.isArray(v) ? Array.from(v, (s) => s || " ") : String(v).split("");
		let s = arr.join("");
		if (s.length < total) s = s.padEnd(total, " ");
		if (s.trim()) out[k] = s.replace(/ +$/, "");
	}
	return out;
}

function readDescription(slug) {
	if (!slug) return undefined;
	const dir = path.join(rorDir, "assets/tuneDescriptions", slug);
	for (const lang of ["de", "en"]) {
		const f = path.join(dir, lang + ".md");
		if (fs.existsSync(f)) return fs.readFileSync(f, "utf8").trim();
	}
	return undefined;
}

const tunes = await loadTunes();
const config = readConfig();

const result = {};
for (const [tuneName, tune] of Object.entries(tunes)) {
	const patterns = {};
	for (const [patName, p] of Object.entries(tune.patterns || {})) {
		patterns[patName] = {
			time: Number(p.time) || 4,
			length: p.length || 4,
			...(p.upbeat ? { upbeat: p.upbeat } : {}),
			...(p.loop ? { loop: true } : {}),
			...(p.displayName ? { displayName: p.displayName } : {}),
			...(p.speed ? { speed: p.speed } : {}),
			...(p.volumeHack ? { volumeHack: p.volumeHack } : {}),
			notes: patternToStrings(p)
		};
	}
	const description = readDescription(tune.descriptionFilename);
	result[tuneName] = {
		...(tune.displayName ? { displayName: tune.displayName } : {}),
		categories: tune.categories || [],
		...(tune.speed ? { speed: tune.speed } : {}),
		...(tune.sheet ? { sheet: tune.sheet } : {}),
		...(tune.video ? { video: tune.video } : {}),
		...(tune.exampleSong ? { exampleSong: tune.exampleSong } : {}),
		...(description ? { description } : {}),
		patterns
	};
}

const count = Object.keys(result).length;
if (count < 10 || !result["General Breaks"]) {
	console.error(`Unerwartetes Ergebnis (${count} Tunes) – Abbruch, damit keine kaputten Daten veröffentlicht werden.`);
	process.exit(1);
}

let commit = "";
try {
	commit = fs.readFileSync(path.join(rorDir, ".git/HEAD"), "utf8").trim();
	if (commit.startsWith("ref:")) commit = fs.readFileSync(path.join(rorDir, ".git", commit.slice(5)), "utf8").trim();
} catch { /* egal */ }

const data = {
	generated: new Date().toISOString(),
	source: "https://github.com/beatboxjs/ror-player" + (commit ? "/tree/" + commit : ""),
	defaultSpeed: config.defaultSpeed,
	tuneOfTheYear: config.tuneOfTheYear,
	firstInSorting: tunes.firstInSorting || ["General Breaks", "Special Breaks", "Shouting Breaks"],
	strokes: config.strokes,
	volumes: config.volumes,
	tunes: result
};

// Zeitstempel und Quelle nur ändern, wenn sich die Tunes wirklich geändert haben.
// Sonst entstünde bei jedem Workflow-Lauf ein überflüssiger Commit.
const outFile = path.join(outDir, "data/tunes.json");
try {
	const old = JSON.parse(fs.readFileSync(outFile, "utf8"));
	const strip = ({ generated, source, ...rest }) => JSON.stringify(rest);
	if (strip(old) === strip(data)) { data.generated = old.generated; data.source = old.source; }
} catch { /* noch keine Datei */ }

fs.mkdirSync(path.join(outDir, "data"), { recursive: true });
fs.writeFileSync(outFile, JSON.stringify(data));

// Audio-Samples kopieren
const audioSrc = path.join(rorDir, "assets/audio");
const audioOut = path.join(outDir, "audio");
fs.mkdirSync(audioOut, { recursive: true });
const files = fs.readdirSync(audioSrc).filter((f) => /\.(mp3|ogg|wav)$/.test(f)).sort();
for (const f of files) fs.copyFileSync(path.join(audioSrc, f), path.join(audioOut, f));
fs.writeFileSync(path.join(audioOut, "index.json"), JSON.stringify(files));
for (const f of ["attribution.txt", "LICENSE.md"]) {
	const src = path.join(rorDir, f);
	if (fs.existsSync(src)) fs.copyFileSync(src, path.join(audioOut, f === "LICENSE.md" ? "LICENSE-ror-player.md" : f));
}

const pCount = Object.values(result).reduce((a, t) => a + Object.keys(t.patterns).length, 0);
console.log(`OK: ${count} Tunes, ${pCount} Patterns, ${files.length} Samples, ${Object.keys(config.strokes).length} Schlag-Symbole`);
