// Repertoire einer Gruppe: welche Tunes und welche Breaks/Patterns gespielt werden.
import {
	ALL, repertoireFile, parseRepertoireFile, downloadJSON, pickTextFile, safeFilename
} from "./library.js";

const $ = (s, root = document) => root.querySelector(s);
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

/**
 * @param {object} o
 * @param {object} o.rep                 aktuelles Repertoire (wird verändert)
 * @param {string[]} o.tuneNames         sortierte Tune-Namen
 * @param {(n:string)=>string} o.label   Anzeigename eines Tunes
 * @param {(n:string)=>{name:string,label:string}[]} o.patternsOf
 * @param {(rep:object)=>void} o.onChange  nach jeder Änderung
 */
export function openRepertoire({ rep, tuneNames, label, patternsOf, onChange }) {
	const dlg = $("#rep-dialog");
	const open = new Set();
	const known = new Set(tuneNames);

	const changed = () => { onChange(rep); updateCount(); };

	$("#rep-name", dlg).value = rep.name;
	$("#rep-name", dlg).oninput = (e) => { rep.name = e.target.value.slice(0, 80); changed(); };
	$("#rep-active", dlg).checked = rep.active;
	$("#rep-active", dlg).onchange = (e) => { rep.active = e.target.checked; changed(); };
	$("#rep-search", dlg).value = "";
	$("#rep-search", dlg).oninput = render;

	$("#rep-all", dlg).onclick = () => {
		for (const n of visibleNames()) rep.tunes[n] = ALL;
		changed(); render();
	};
	$("#rep-none", dlg).onclick = () => {
		const names = visibleNames();
		if (!confirm(names.length === tuneNames.length ? "Repertoire komplett leeren?" : `${names.length} angezeigte Tunes abwählen?`)) return;
		for (const n of names) delete rep.tunes[n];
		changed(); render();
	};
	$("#rep-export", dlg).onclick = () => {
		if (!Object.keys(rep.tunes).length) { alert("Das Repertoire ist leer."); return; }
		downloadJSON(`${safeFilename(rep.name || "repertoire")}.repertoire.json`, repertoireFile(rep));
	};
	$("#rep-import", dlg).onclick = async () => {
		const text = await pickTextFile();
		if (text == null) return;
		let imported;
		try { imported = parseRepertoireFile(text); } catch (e) { alert(e.message); return; }
		if (Object.keys(rep.tunes).length && !confirm(`Aktuelles Repertoire durch „${imported.name || "Datei"}“ ersetzen?`)) return;
		rep.name = imported.name;
		rep.tunes = imported.tunes;
		rep.active = true;
		$("#rep-name", dlg).value = rep.name;
		$("#rep-active", dlg).checked = true;
		changed(); render();
		const missing = Object.keys(rep.tunes).filter((n) => !known.has(n));
		if (missing.length) alert(`Diese Tunes aus der Datei gibt es hier (noch) nicht:\n${missing.join("\n")}\n\nFalls es eigene Tunes sind: bitte zusätzlich die Tune-Datei einlesen.`);
	};
	$("#rep-done", dlg).onclick = () => dlg.close();

	function visibleNames() {
		const q = $("#rep-search", dlg).value.trim().toLowerCase();
		return tuneNames.filter((n) => !q || (n + " " + label(n)).toLowerCase().includes(q)
			|| patternsOf(n).some((p) => p.label.toLowerCase().includes(q)));
	}

	function selectedPatterns(n) {
		const v = rep.tunes[n];
		const all = patternsOf(n).map((p) => p.name);
		if (v === ALL) return all;
		return Array.isArray(v) ? all.filter((p) => v.includes(p)) : [];
	}

	function render() {
		const ul = $("#rep-list", dlg);
		const q = $("#rep-search", dlg).value.trim().toLowerCase();
		ul.innerHTML = "";
		for (const n of visibleNames()) {
			const pats = patternsOf(n);
			const sel = selectedPatterns(n);
			const li = document.createElement("li");
			li.className = "rep-tune";
			const expanded = open.has(n) || (q && !(n + " " + label(n)).toLowerCase().includes(q));
			li.innerHTML = `
				<div class="rep-row">
					<label><input type="checkbox" class="t"> <span>${esc(label(n))}</span></label>
					<button type="button" class="rep-expand" aria-expanded="${expanded}" title="Einzelne Patterns/Breaks wählen">
						<small>${rep.tunes[n] === ALL ? "alle" : `${sel.length}/${pats.length}`}</small> <span class="chev">▸</span>
					</button>
				</div>
				<div class="rep-pats"${expanded ? "" : " hidden"}>${pats.map((p, i) =>
					`<label><input type="checkbox" data-k="${i}"${sel.includes(p.name) ? " checked" : ""}> ${esc(p.label)}</label>`).join("")}</div>`;
			const t = $("input.t", li);
			t.checked = sel.length > 0;
			t.indeterminate = sel.length > 0 && rep.tunes[n] !== ALL;
			t.onchange = () => {
				if (t.checked) rep.tunes[n] = ALL; else delete rep.tunes[n];
				changed(); render();
			};
			$(".rep-expand", li).onclick = () => { open.has(n) ? open.delete(n) : open.add(n); render(); };
			$(".rep-pats", li).onchange = (e) => {
				const boxes = [...li.querySelectorAll(".rep-pats input")];
				const chosen = boxes.filter((b) => b.checked).map((b) => pats[Number(b.dataset.k)].name);
				if (!chosen.length) delete rep.tunes[n];
				else if (chosen.length === pats.length) rep.tunes[n] = ALL;
				else rep.tunes[n] = chosen;
				open.add(n);
				changed(); render();
			};
			ul.append(li);
		}
		if (!ul.children.length) ul.innerHTML = `<li class="sep">Nichts gefunden</li>`;
	}

	function updateCount() {
		const n = Object.keys(rep.tunes).filter((k) => known.has(k)).length;
		$("#rep-count", dlg).textContent = n ? `${n} von ${tuneNames.length} Tunes ausgewählt` : "Noch nichts ausgewählt";
	}

	render();
	updateCount();
	dlg.showModal();
}
