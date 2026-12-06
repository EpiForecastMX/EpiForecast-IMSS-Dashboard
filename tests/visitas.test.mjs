// Contador de visitas (mesa del 4-dic-2026): función con escritura condicional en Netlify Blobs y registro en site-nav.js.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';
import { handler } from '../epibot/netlify/functions/visitas.mjs';
import { incrementa, hoyCdmx } from '../epibot/netlify/lib/visitas.mjs';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');

/** Almacén simulado con ETag; `choques` fuerza respuestas modified:false como si otra petición escribiera antes. */
function almacen({ choques = 0, inicial = null } = {}) {
  const s = { valor: inicial, etag: inicial ? 'e0' : null, n: 0, choques, escrituras: 0 };
  return {
    s,
    async getWithMetadata() { return s.valor ? { data: structuredClone(s.valor), etag: s.etag } : null; },
    async get() { return s.valor ? structuredClone(s.valor) : null; },
    async setJSON(_k, v, op) {
      if (s.choques > 0) { s.choques -= 1; s.valor = { ...(s.valor || { desde: '2026-12-04' }), total: (s.valor?.total || 0) + 1 }; s.etag = `e${++s.n}`; return { modified: false }; }
      if (op.onlyIfNew && s.valor) return { modified: false };
      if (op.onlyIfMatch && op.onlyIfMatch !== s.etag) return { modified: false };
      s.valor = v; s.etag = `e${++s.n}`; s.escrituras += 1;
      return { modified: true, etag: s.etag };
    },
  };
}
const sinPausa = { pausa: async () => {}, azar: () => 0 };
const pide = (metodo, origin) => new Request('https://epiforecast.mx/.netlify/functions/visitas',
  { method: metodo, headers: origin ? { origin } : {} });

test('el primer incremento crea {total:1, desde} y los siguientes suman', async () => {
  const a = almacen();
  assert.deepEqual(await incrementa(a, '2026-12-04', sinPausa), { total: 1, desde: '2026-12-04' });
  assert.deepEqual(await incrementa(a, '2026-12-05', sinPausa), { total: 2, desde: '2026-12-04' });
});

test('ante escrituras concurrentes relee y no pierde incrementos', async () => {
  const a = almacen({ inicial: { total: 10, desde: '2026-12-04' }, choques: 3 });
  const r = await incrementa(a, '2026-12-04', sinPausa);
  assert.equal(r.total, 14, '10 + 3 ajenos + el propio');
  assert.equal(a.s.escrituras, 1);
});

test('agotados los intentos devuelve null y la función responde 503', async () => {
  const a = almacen({ inicial: { total: 1, desde: '2026-12-04' }, choques: 99 });
  assert.equal(await incrementa(a, '2026-12-04', { ...sinPausa, intentos: 3 }), null);
});

test('POST sólo con Origin exacto de producción; GET de sólo lectura y cacheable', async () => {
  const a = almacen({ inicial: { total: 5, desde: '2026-12-04' } });
  for (const o of [null, 'null', 'https://evil.example', 'https://epiforecast.mx.evil.example', 'http://epiforecast.mx']) {
    const r = await handler(pide('POST', o), { env: {}, almacen: a });
    assert.equal(r.status, 403, String(o));
  }
  assert.equal(a.s.valor.total, 5);
  const g = await handler(pide('GET'), { env: {}, almacen: a });
  assert.equal(g.status, 200);
  assert.deepEqual(await g.json(), { total: 5, desde: '2026-12-04' });
  assert.match(g.headers.get('netlify-cdn-cache-control'), /s-maxage=300/);
  assert.equal(a.s.valor.total, 5, 'el GET no cuenta');
  const p = await handler(pide('POST', 'https://www.epiforecast.mx'), { env: {}, almacen: a });
  assert.equal(p.status, 200);
  assert.equal(p.headers.get('cache-control'), 'no-store');
  assert.equal(p.headers.get('set-cookie'), null);
  assert.equal((await p.json()).total, 6);
});

test('otros métodos 405, interruptor 204 y almacén caído 503', async () => {
  const r = await handler(pide('PUT', 'https://epiforecast.mx'), { env: {}, almacen: almacen() });
  assert.equal(r.status, 405);
  assert.equal(r.headers.get('allow'), 'GET, POST');
  assert.equal((await handler(pide('POST', 'https://epiforecast.mx'), { env: { VISITAS_APAGADO: '1' }, almacen: almacen() })).status, 204);
  const roto = { getWithMetadata: async () => { throw new Error('x'); }, get: async () => { throw new Error('x'); } };
  assert.equal((await handler(pide('POST', 'https://epiforecast.mx'), { env: {}, almacen: roto })).status, 503);
  const lleno = almacen({ inicial: { total: 1, desde: '2026-12-04' }, choques: 99 });
  assert.equal((await handler(pide('GET'), { env: {}, almacen: lleno })).status, 200);
});

test('la fecha de inicio se toma en hora de Ciudad de México', () => {
  assert.equal(hoyCdmx(new Date('2026-12-05T03:00:00Z')), '2026-12-04');
});

// --- Registro en assets/site/site-nav.js (corre en vm, sin cabecera) ---
const SRC = readFileSync(resolve(root, 'assets/site/site-nav.js'), 'utf8');

function corre({ host = 'epiforecast.mx', webdriver = false, ua = 'Mozilla/5.0', ss = {}, nodos = 1, sinSS = false, respuesta = { total: 1234, desde: '2026-12-04' } } = {}) {
  const llamadas = [];
  const els = Array.from({ length: nodos }, () => ({ hidden: true, textContent: '' }));
  const store = sinSS ? undefined : { getItem: (k) => ss[k] ?? null, setItem: (k, v) => { ss[k] = v; }, removeItem: (k) => { delete ss[k]; } };
  const window = {
    location: { hostname: host },
    navigator: { webdriver, userAgent: ua },
    get sessionStorage() { if (sinSS) throw new Error('bloqueado'); return store; },
    fetch: (url, op) => { llamadas.push({ url, ...op }); return Promise.resolve({ ok: true, json: async () => respuesta }); },
  };
  const document = { querySelector: () => null, querySelectorAll: (s) => (s === '[data-visitas]' ? els : []) };
  vm.runInNewContext(SRC, { window, document, navigator: window.navigator, Promise, String, Number, RegExp });
  return { llamadas, els, ss };
}
const espera = () => new Promise((r) => setTimeout(r, 0));

test('primera página de la sesión: marca antes de enviar, POST sin credenciales ni referrer y pinta el total', async () => {
  const { llamadas, els, ss } = corre();
  assert.equal(ss.epf_visita, '1');
  assert.equal(llamadas.length, 1);
  assert.equal(llamadas[0].url, '/.netlify/functions/visitas');
  assert.equal(llamadas[0].method, 'POST');
  assert.equal(llamadas[0].credentials, 'omit');
  assert.equal(llamadas[0].referrerPolicy, 'no-referrer');
  assert.equal(llamadas[0].body, undefined);
  await espera(); await espera();
  assert.equal(els[0].hidden, false);
  assert.equal(els[0].textContent, 'Aproximadamente 1,234 visitas desde el 4 de diciembre de 2026.');
});

test('misma sesión: sólo lee (GET) donde hay número; sin nodos no pide nada', () => {
  assert.deepEqual(corre({ ss: { epf_visita: '1' } }).llamadas.map((l) => l.method), ['GET']);
  assert.equal(corre({ ss: { epf_visita: '1' }, nodos: 0 }).llamadas.length, 0);
});

test('no cuenta fuera de producción, robots, navegador automatizado ni sin sessionStorage', () => {
  for (const op of [{ host: 'localhost' }, { host: 'deploy-preview-9--epiforecast.netlify.app' }, { webdriver: true },
    { ua: 'Googlebot/2.1' }, { ua: 'Mozilla/5.0 HeadlessChrome' }, { sinSS: true }]) {
    assert.ok(!corre(op).llamadas.some((l) => l.method === 'POST'), JSON.stringify(op));
  }
});

test('un total de cero o una respuesta inválida no muestra nada', async () => {
  const { els } = corre({ respuesta: { total: 0, desde: null } });
  await espera(); await espera();
  assert.equal(els[0].hidden, true);
});

test('variante «cifra» (portada): sólo el número con separador y la etiqueta, sin «aproximadamente» ni fecha', async () => {
  const hijos = { '[data-visitas-num]': { textContent: '' }, '[data-visitas-etiqueta]': { textContent: 'visitas' } };
  const el = { hidden: true, textContent: 'SIN TOCAR', getAttribute: (a) => (a === 'data-visitas' ? 'cifra' : null),
    querySelector: (s) => hijos[s] ?? null };
  const window = {
    location: { hostname: 'epiforecast.mx' }, navigator: { userAgent: 'Mozilla/5.0' },
    sessionStorage: { getItem: () => '1', setItem() {}, removeItem() {} },
    fetch: () => Promise.resolve({ ok: true, json: async () => ({ total: 1234, desde: '2026-12-04' }) }),
  };
  const document = { querySelector: () => null, querySelectorAll: (s) => (s === '[data-visitas]' ? [el] : []) };
  vm.runInNewContext(SRC, { window, document, navigator: window.navigator, Promise, String, Number, RegExp });
  await espera(); await espera();
  assert.equal(el.hidden, false);
  assert.equal(el.textContent, 'SIN TOCAR');
  assert.equal(hijos['[data-visitas-num]'].textContent, '1,234');
  assert.equal(hijos['[data-visitas-etiqueta]'].textContent, 'visitas');
});

test('la portada usa la variante «cifra»; créditos conserva la frase completa', () => {
  const home = readFileSync(resolve(root, 'index.html'), 'utf8');
  assert.match(home, /<p class="team-visitas" data-visitas="cifra" hidden>[\s\S]*?data-visitas-num[\s\S]*?<\/p>/);
  assert.match(readFileSync(resolve(root, 'creditos.html'), 'utf8'), /<p class="cr-visitas" data-visitas hidden><\/p>/);
});
