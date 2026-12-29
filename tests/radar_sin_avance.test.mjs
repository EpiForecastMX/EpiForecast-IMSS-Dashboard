import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { analizar, bloque, fichaConAviso, sinAvance } from '../scripts/radar_sin_avance.mjs';

const serie = (sem, acu) => sem.map((s, i) => ({ y: 2026, w: 40 + i, n: [s, acu[i]], e: Array(32).fill([s, acu[i]]) }));
const normal = [5, 4, 6, 3, 5, 4, 2, 7, '-'];
const acum = [5, 9, 15, 18, 23, 27, 29, 36, 36];

test('sin avance: exige guion, acumulado idéntico y casos habituales', () => {
  assert.equal(sinAvance(serie(normal, acum), 8), true);
  assert.equal(sinAvance(serie(normal, [...acum.slice(0, 8), 38]), 8), false, 'el acumulado avanzó');
  assert.equal(sinAvance(serie([...normal.slice(0, 8), 0], acum), 8), false, 'un cero impreso no es guion');
  assert.equal(sinAvance(serie(['-', '-', '-', '-', 5, 4, 2, 7, '-'], acum), 8), false, 'categoría de pocos casos');
  const e = serie(normal, acum); e[8].e = [...Array(31).fill(['-', 36]), ['-', 35]];
  assert.equal(sinAvance(e, 8), false, 'una entidad cambió');
  e[8].e = [...Array(31).fill(['-', 36]), [1, 36]];
  assert.equal(sinAvance(e, 8), false, 'una entidad imprime casos');
  e[8].e = [];
  assert.equal(sinAvance(e, 8), false, 'faltan entidades');
});

test('un cuadro detenido junto con otros conserva el aviso si sigue parado; uno aislado no', () => {
  const s = serie([5, '-', '-', 3, 5, 4, 2, 7, '-', '-'], [5, 5, 5, 8, 13, 17, 19, 26, 26, 26]);
  assert.equal(sinAvance(s, 9), false, 'por sí sola, la segunda semana ya no cumple');
  const n = k => Object.fromEntries(Array.from({ length: k }, (_, i) => [`s${i}`, s]));
  const r = analizar(n(10), 2026, 49);
  assert.equal(r.ids.length, 10);
  assert.equal(r.semanas.s0, 2);
  assert.deepEqual(r.previas, [], 'el mismo episodio no es un antecedente');
  assert.deepEqual(analizar(n(9), 2026, 49).ids, []);
  // Tercera semana seguida: la cuenta de la anterior incluye a las que continúan.
  const t = serie([5, '-', '-', 3, 5, 4, 2, 7, '-', '-', '-'], [5, 5, 5, 8, 13, 17, 19, 26, 26, 26, 26]);
  const r3 = analizar(Object.fromEntries(Array.from({ length: 10 }, (_, i) => [`t${i}`, t])), 2026, 50);
  assert.equal(r3.semanas.t0, 3);
});

test('unos pocos cuadros no producen aviso', () => {
  const s = serie(normal, acum);
  const n = k => Object.fromEntries(Array.from({ length: k }, (_, i) => [`s${i}`, s]));
  assert.deepEqual(analizar(n(9), 2026, 48).ids, []);
  assert.equal(analizar(n(10), 2026, 48).ids.length, 10);
  assert.doesNotMatch(bloque({}, { ids: [], previas: [] }), /aside/);
});

test('boletin.html lleva el aviso generado y sus categorías existen en la foto', () => {
  const raiz = new URL('..', import.meta.url);
  const leer = r => readFileSync(new URL(r, raiz), 'utf8');
  const html = leer('boletin.html');
  assert.equal(html.split('<!-- radar:sin-avance:start -->').length, 2);
  const m = html.match(/data-ids="([^"]+)"/);
  if (!m) return;
  const data = JSON.parse(leer(`${JSON.parse(leer('assets/boletin/actual.json')).carpeta}/data.json`));
  for (const id of m[1].split(' ')) {
    const d = data.diseases.find(x => x.id === id);
    assert.equal(d.weekly, '-', id);
    assert.ok(d.states.every(s => s.values[0] === '-'), id);
  }
});

test('la ficha recibe el aviso y lo pierde sin dejar rastro', () => {
  const html = '<p>intro</p>\n\n      <div class="controls">\n</div>\n';
  const con = fichaConAviso(html, 'Texto.');
  assert.match(con, /data-aviso="sin-avance"[^>]*><strong>Sin cifra nueva esta semana\.<\/strong> Texto\.<\/p>/);
  assert.equal(fichaConAviso(con, 'Texto.'), con);
  assert.equal(fichaConAviso(con, null), html);
});
