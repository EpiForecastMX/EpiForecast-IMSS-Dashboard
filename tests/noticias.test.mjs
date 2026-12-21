// Noticias (novedades.html, hito 3): archivo estático desde news.json, legible sin JavaScript, con
// las anclas estables de nota-ancla.js (las mismas que escribe el backend en build_news_weekly.py);
// el JS de la página lo vuelve a pintar con el mismo marcado y los mismos id.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const leer = (rel) => readFileSync(resolve(root, rel), 'utf8');
const PAGINA = leer('novedades.html');
const HOME = leer('index.html');
const NEWS = JSON.parse(leer('news.json'));
const ctx = {};
vm.createContext(ctx);
vm.runInContext(leer('assets/site/nota-ancla.js'), ctx);
const IDS = ctx.EpiNotas.anclas(NEWS.items);

const bloque = () => {
  const m = /<!-- noticias:archivo:start -->([\s\S]*?)<!-- noticias:archivo:end -->/.exec(PAGINA);
  assert.ok(m, 'novedades.html sin el bloque noticias:archivo');
  return m[1];
};
const desc = (t) => t.replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#x27;/g, "'");
const articulos = () => [...bloque().matchAll(/<article class="arch-item([^"]*)" id="([^"]+)" tabindex="-1" data-tipo="([^"]+)">[\s\S]*?<h3 class="arch-title">([\s\S]*?)<\/h3>/g)]
  .map((m) => ({ clase: m[1], id: m[2], tipo: m[3], titulo: desc(m[4]), pos: m.index }));
const esSemanal = (it) => ['semanal', 'datos'].includes(it.type || 'semanal');

test('archivo estático: cada nota de news.json una sola vez, con su id fijo, título y categoría', () => {
  assert.equal((PAGINA.match(/<!-- noticias:archivo:start -->/g) || []).length, 1);
  const arts = articulos();
  assert.equal(arts.length, NEWS.items.length);
  const porId = new Map(arts.map((a) => [a.id, a]));
  NEWS.items.forEach((it, i) => {
    assert.ok(it.id, `nota ${i} sin id fijo`);
    assert.equal(IDS[i], it.id);
    const a = porId.get(it.id);
    assert.ok(a, it.id);
    assert.equal(a.titulo, it.title);
    assert.equal(a.tipo, it.type);
  });
  assert.equal(new Set(IDS).size, IDS.length, 'anclas repetidas');
});

test('archivo agrupado: lo más reciente arriba, semanales anteriores plegadas y meses en orden', () => {
  const html = bloque();
  const arts = articulos();
  assert.equal(arts[0].id, IDS[0]);
  assert.match(arts[0].clase, /arch-item--featured/);
  assert.equal(arts.filter((a) => /featured/.test(a.clase)).length, 1, 'un solo titular grande');
  const ini = html.indexOf('<details class="arch-semanas" id="semanales-anteriores">');
  const fin = html.indexOf('</details>', html.lastIndexOf('arch-item--semana'));
  assert.ok(ini > 0 && fin > ini);
  const semanales = NEWS.items.filter(esSemanal).map((it) => it.id);
  const dentro = arts.filter((a) => a.pos > ini && a.pos < fin).map((a) => a.id);
  assert.deepEqual(dentro, semanales.filter((id) => id !== IDS[0]).slice(semanales[0] === IDS[0] ? 0 : 1));
  const meses = [...html.matchAll(/<h2 class="arch-grupo-titulo" id="arch-h-(\d{4}-\d{2})">/g)].map((m) => m[1]);
  assert.deepEqual(meses, [...meses].sort().reverse());
  assert.doesNotMatch(html, /style=/, 'sin estilos en línea en las notas');
});

test('filtros: ocultos sin JavaScript y con la cuenta de cada categoría', () => {
  const f = /<div class="arch-filtros" role="group" aria-label="[^"]+" hidden>([\s\S]*?)<\/div>/.exec(bloque());
  assert.ok(f, 'sin filtros');
  const cuentas = Object.fromEntries([...f[1].matchAll(/data-tipo="([a-z]+)"[^>]*>[^<]*<span class="arch-filtro-n">(\d+)<\/span>/g)].map((m) => [m[1], Number(m[2])]));
  assert.equal(cuentas.todas, NEWS.items.length);
  const suma = Object.entries(cuentas).filter(([k]) => k !== 'todas').reduce((s, [, n]) => s + n, 0);
  assert.equal(suma, NEWS.items.length);
});

test('el JS del archivo no vuelve a pintar: filtra y abre el grupo de la nota enlazada', () => {
  const js = leer('assets/site/noticias-archivo.js');
  assert.doesNotMatch(js, /fetch\(|innerHTML/);
  assert.match(PAGINA, /<script src="assets\/site\/nota-ancla\.js\?v=\d+"><\/script>\s*<script src="assets\/site\/noticias-archivo\.js\?v=\d+"><\/script>/);
  const c = {};
  vm.createContext(c);
  vm.runInContext(js, c);
  const notas = [{ tipo: 'semanal', grupo: 0 }, { tipo: 'semanal', grupo: 1 }, { tipo: 'congreso', grupo: 2 }, { tipo: 'cobertura', grupo: 2 }];
  const v = c.EpiArchivo.visibles(notas, 'congreso');
  assert.deepEqual(Array.from(v.notas), [false, false, true, false]);
  assert.deepEqual({ ...v.grupos }, { 0: false, 1: false, 2: true });
  assert.ok(Array.from(c.EpiArchivo.visibles(notas, 'todas').notas).every(Boolean));
});

test('portada: los 3 destacados estáticos apuntan a notas que existen en el archivo', () => {
  const enlaces = [...HOME.matchAll(/href="novedades\.html#([^"]+)"/g)].map((m) => m[1]);
  const elegidos = Array.from(ctx.EpiNotas.portada(NEWS.items));
  assert.equal(enlaces.length, 3);
  assert.deepEqual(enlaces, elegidos.map((i) => IDS[i]));
  assert.equal(elegidos.filter((i) => ctx.EpiNotas.esSemanal(NEWS.items[i])).length, 1,
    'la portada no repite notas semanales');
  for (const id of enlaces) assert.ok(bloque().includes(`id="${id}"`), id);
});

test('Noticias usa la familia explícita noticias (aria-current=page) y no deja el pie viejo', () => {
  assert.match(PAGINA, /<a href="novedades\.html" aria-current="page">Noticias<\/a>/);
  assert.doesNotMatch(PAGINA, /<nav class="nav" id="nav">/);
  assert.doesNotMatch(PAGINA, /href="#hero"/);
});

test('#hero: alias semántico de la ruta antigua hacia la cabecera real del archivo, sin perder #archivo', () => {
  assert.equal((PAGINA.match(/id="hero"/g) || []).length, 1);
  assert.match(PAGINA, /<section class="edl-hero" id="archivo">\s*<div id="hero" class="edl-wrap edl-article-col">/);
  const cabecera = PAGINA.slice(PAGINA.indexOf('id="hero"'), PAGINA.indexOf('id="newsGrid"'));
  assert.match(cabecera, /<h1 class="edl-headline">Noticias<\/h1>/, 'el alias apunta a la cabecera con título, no a una lista vacía');
});

// ── enmiendas de la auditoría de Astra (20-dic-2026) ──

function cargaArchivo() {
  const ctx = { globalThis: {} };
  ctx.window = ctx.globalThis;
  vm.runInNewContext(leer('assets/site/noticias-archivo.js'), ctx);
  return ctx.globalThis.EpiArchivo;
}

test('filtros: cuentan bien, anuncian el resultado en singular y plural y decodifican el ancla', () => {
  const A = cargaArchivo();
  const notas = [{ tipo: 'semanal', grupo: 0 }, { tipo: 'cobertura', grupo: 1 }, { tipo: 'cobertura', grupo: 1 }];
  const v = A.visibles(notas, 'cobertura');
  assert.deepEqual([...v.notas], [false, true, true]);
  assert.equal(v.grupos[0], false);
  assert.equal(A.mensaje(1, 'correccion'), 'Se muestra una corrección.');
  assert.equal(A.mensaje(24, 'cobertura'), 'Se muestran 24 noticias de padecimientos.');
  assert.equal(A.idDelFragmento('#nota-%E0%A4'), 'nota-%E0%A4');
  assert.equal(A.idDelFragmento('#nota-a%20b'), 'nota-a b');
});

test('archivo: aviso de vigencia, título accesible en «Leer la nota» y encabezado de semanales', () => {
  const news = JSON.parse(leer('news.json')).items;
  const cob = news.filter((n) => n.type === 'cobertura' || n.type === 'correccion').length;
  assert.equal((PAGINA.match(/class="arch-vigente"/g) || []).length, cob);
  assert.match(PAGINA, /<h2 class="arch-semanas-titulo" id="arch-h-semanas">Boletines semanales anteriores<\/h2>/);
  assert.match(PAGINA, /Leer la nota completa<span class="sr-only">/);
  assert.match(PAGINA, /\.sr-only \{/);
  // sin el interceptor viejo de enlaces internos, que rompía «Saltar al contenido»
  assert.doesNotMatch(PAGINA, /Smooth scroll for nav links/);
  for (const n of news) assert.ok(!n.summary || n.summary.length <= 150, n.title);
});
