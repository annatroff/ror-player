// Offline-Unterstützung: App und Samples werden zwischengespeichert.
// Die App-Dateien werden bei jedem Start im Hintergrund aktualisiert.
const CACHE = "ror-uebungsplayer-v4";
const SHELL = [
	"./", "index.html", "css/app.css", "js/app.js", "js/engine.js",
	"js/library.js", "js/editor.js", "js/repertoire.js",
	"manifest.webmanifest", "icons/icon.svg", "icons/icon-192.png",
	"data/tunes.json", "audio/index.json"
];

self.addEventListener("install", (e) => {
	e.waitUntil((async () => {
		const cache = await caches.open(CACHE);
		await cache.addAll(SHELL);
		try {
			const files = await (await fetch("audio/index.json")).json();
			await cache.addAll(files.map((f) => "audio/" + f));
		} catch { /* Samples werden später beim Abspielen geladen */ }
		self.skipWaiting();
	})());
});

self.addEventListener("activate", (e) => {
	e.waitUntil((async () => {
		for (const k of await caches.keys()) if (k !== CACHE) await caches.delete(k);
		await self.clients.claim();
	})());
});

self.addEventListener("fetch", (e) => {
	const url = new URL(e.request.url);
	if (e.request.method !== "GET" || url.origin !== location.origin) return;
	// Samples ändern sich praktisch nie: zuerst aus dem Cache
	if (url.pathname.includes("/audio/") && url.pathname.endsWith(".mp3")) {
		e.respondWith(caches.match(e.request).then((r) => r || fetch(e.request).then((res) => {
			const copy = res.clone();
			caches.open(CACHE).then((c) => c.put(e.request, copy));
			return res;
		})));
		return;
	}
	// alles andere: Netz zuerst (aktuelle Tunes), bei Offline der Cache
	e.respondWith(fetch(e.request).then((res) => {
		if (res.ok) { const copy = res.clone(); caches.open(CACHE).then((c) => c.put(e.request, copy)); }
		return res;
	}).catch(() => caches.match(e.request, { ignoreSearch: true }).then((r) => r || caches.match("index.html"))));
});
