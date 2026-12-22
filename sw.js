// Guarda somente os arquivos do aplicativo, nunca os dados de clientes.
const V = 'reclamacoes-v2';
const ARQ = ['./', 'index.html', 'css/estilo.css', 'css/f400.woff2', 'css/f600.woff2', 'css/f700.woff2', 'js/app.js', 'js/config.js', 'js/dados.js', 'js/regras.js', 'js/ia.js', 'js/banco-firebase.js', 'js/firebase.js', 'manifest.webmanifest', 'icones/icone-192.png'];
self.addEventListener('install', e => e.waitUntil(caches.open(V).then(c => c.addAll(ARQ)).then(() => self.skipWaiting())));
self.addEventListener('activate', e => e.waitUntil(caches.keys().then(k => Promise.all(k.filter(x => x.startsWith('reclamacoes-') && x !== V).map(x => caches.delete(x)))).then(() => self.clients.claim())));
self.addEventListener('fetch', e => {
  if (e.request.method !== 'GET' || new URL(e.request.url).origin !== location.origin) return;
  e.respondWith(fetch(e.request).then(r => { if (r.ok) { const c = r.clone(); caches.open(V).then(x => x.put(e.request, c)); } return r; }).catch(() => caches.match(e.request, { ignoreSearch: true }).then(r => r || Response.error())));
});
