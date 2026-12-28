const CACHE = 'cups-c17d1bacd0';
// the background remover (engine + model), kept apart so a new version of Cups doesn't download it again
const CUTTER = 'cupscutter-1.6.0', CUTTER_FROM = /^https:\/\/(staticimgly\.com\/@imgly\/background-removal-data\/1\.6\.0\/|cdn\.jsdelivr\.net\/npm\/(@imgly\/background-removal@1\.6\.0|onnxruntime|zod@|ndarray|lodash-es))/;
const FILES = ['./', 'app.js', 'assets/sfx/stamp.mp3', 'assets/web/cups.js', 'assets/web/cups/americano.png', 'assets/web/cups/cappuccino.png', 'assets/web/cups/coldbrew.png', 'assets/web/cups/cortado.png', 'assets/web/cups/drip.png', 'assets/web/cups/espresso.png', 'assets/web/cups/flatwhite.png', 'assets/web/cups/icedlatte.png', 'assets/web/cups/latte.png', 'assets/web/cups/matcha.png', 'assets/web/cups/mocha.png', 'assets/web/cups/olla.png', 'assets/web/cups/pourover.png', 'assets/web/cups/togo.png', 'config.js', 'fonts/Archivo.woff2', 'fonts/InstrumentSerif-Italic.woff2', 'fonts/fonts.css', 'icon-180.png', 'index.html', 'manifest.webmanifest'];
self.addEventListener('install', e => e.waitUntil(caches.open(CACHE).then(c => c.addAll(FILES.map(f => new Request(f, { cache: 'reload' })))).then(() => self.skipWaiting())));
self.addEventListener('activate', e => e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k !== CACHE).filter(k => k.startsWith('cups-')).map(k => caches.delete(k)))).then(() => self.clients.claim())));
const keep = (name, req) => caches.open(name).then(c => c.match(req, { ignoreSearch: true }).then(hit => hit || fetch(req).then(r => { if (r.ok && r.status === 200) c.put(req, r.clone()).catch(() => {}); return r; })));
self.addEventListener('fetch', e => {
  if (e.request.method !== 'GET') return;
  if (e.request.url.startsWith(self.registration.scope)) e.respondWith(keep(CACHE, e.request));
  else if (CUTTER_FROM.test(e.request.url)) e.respondWith(keep(CUTTER, e.request));
});
