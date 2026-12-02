// Línea del boletín integrado en la portada (fase B, mesa del 1-dic-2026).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

const SRC = readFileSync(new URL('../assets/site/boletin-linea.js', import.meta.url), 'utf8');
const HOME = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
const api = () => { const g = {}; vm.runInNewContext(SRC, { globalThis: g, window: undefined }); return g.EpiBoletin; };

test('rango de la semana MMWR: mismo mes, cruce de mes y cruce de año', () => {
  const B = api();
  assert.equal(B.rangoSemana(2026, 45), '8 al 14 de noviembre');
  assert.equal(B.rangoSemana(2026, 46), '15 al 21 de noviembre');
  assert.equal(B.rangoSemana(2026, 48), '29 de noviembre al 5 de diciembre');
  assert.equal(B.rangoSemana(2026, 1), '4 al 10 de enero');
  assert.equal(B.rangoSemana(2025, 53), '28 de diciembre de 2025 al 3 de enero de 2026');
});

test('semana anterior cruza a la última del año previo (2025 tiene 53)', () => {
  const B = api();
  assert.deepEqual([...B.semanaAnterior(2026, 46)], [2026, 45]);
  assert.deepEqual([...B.semanaAnterior(2026, 1)], [2025, 53]);
  assert.deepEqual([...B.semanaAnterior(2027, 1)], [2026, 52]);
});

test('texto de la línea con la foto del radar vigente', () => {
  const B = api();
  const meta = JSON.parse(readFileSync(new URL('../assets/boletin/2026-w46/data.json', import.meta.url), 'utf8')).meta;
  assert.equal(B.textoLinea(meta),
    'Boletín 46 de 2026 · disponible desde el 1 de diciembre de 2026 · en casi todos los padecimientos, datos hasta la semana 45 (8 al 14 de noviembre)');
  assert.match(B.textoLinea({ week: 1, year: 2027 }), /semana 52 de 2026 \(27 de diciembre al 2 de enero\)|semana 52 de 2026 \(27 de diciembre de 2026 al 2 de enero de 2027\)/);
  assert.equal(B.textoLinea({ week: 46 }), null);
  assert.equal(B.textoLinea(null), null);
});

test('la portada declara la línea oculta, la nota plegable y carga el script antes de la vista previa', () => {
  assert.match(HOME, /<p class="home-hero__boletin" id="boletinLinea" hidden><\/p>/);
  assert.match(HOME, /<details class="home-hero__nota">/);
  assert.ok(HOME.indexOf('boletin-linea.js') < HOME.indexOf('home-preview.js?v='), 'boletin-linea.js antes de home-preview.js');
  assert.doesNotMatch(HOME, /Edición de la semana/);
});
