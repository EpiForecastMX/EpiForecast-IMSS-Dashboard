import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { analizar, bloque, efecto, fichaConAviso, frase, generar, sinAvance } from '../scripts/radar_sin_avance.mjs';

const serie = (sem, acu) => sem.map((s, i) => ({ y: 2026, w: 40 + i, s: 700 + i, n: [s, acu[i]], e: Array(32).fill([s, acu[i]]) }));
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
  const r = analizar(n(10));
  assert.equal(r.ids.length, 10);
  assert.equal(r.semanas.s0, 2);
  assert.deepEqual(r.previas, [], 'el mismo episodio no es un antecedente');
  assert.deepEqual(analizar(n(9)).ids, []);
  // Tercera semana seguida: la cuenta de la anterior incluye a las que continúan.
  const t = serie([5, '-', '-', 3, 5, 4, 2, 7, '-', '-', '-'], [5, 5, 5, 8, 13, 17, 19, 26, 26, 26, 26]);
  const r3 = analizar(Object.fromEntries(Array.from({ length: 10 }, (_, i) => [`t${i}`, t])));
  assert.equal(r3.semanas.t0, 3);
});

// Diez categorías se detienen juntas en la semana 50; después cada una sigue su camino.
const episodio = (colas) => Object.fromEntries(colas.map((cola, i) => {
  const puntos = [5, 4, 6, 3, 5, 4, 2, 7, 5].reduce((xs, y, j) => [...xs, { y: 2026, w: 41 + j, s: 720 + j, n: [y, (xs.at(-1)?.n[1] ?? 0) + y] }], []);
  for (const [k, [anio, w, y, acu]] of [[2026, 50, '-', 41], ...cola].entries()) puntos.push({ y: anio, w, s: 729 + k, n: [y, acu] });
  return [`c${i}`, puntos.map(p => ({ ...p, e: Array(32).fill(p.n) }))];
}));
const diez = (f) => episodio(Array.from({ length: 10 }, (_, i) => f(i)));

test('la semana guardada no se borra cuando la cifra vuelve', () => {
  const r = analizar(diez(() => [[2026, 51, 9, 50]]));
  assert.deepEqual(r.ids, [], 'ya no hay aviso vigente');
  assert.deepEqual(r.guardadas.c0, ['2026-50']);
  assert.deepEqual(r.previas, ['2026-50'], 'ahora sí es un antecedente');
});

test('si sólo unas pocas siguen detenidas, conservan la marca y las demás no la extienden', () => {
  const r = analizar(diez(i => [i < 2 ? [2026, 51, '-', 41] : [2026, 51, 9, 50]]));
  assert.deepEqual(r.ids, ['c0', 'c1']);
  assert.deepEqual(r.guardadas.c0, ['2026-50', '2026-51']);
  assert.deepEqual(r.guardadas.c5, ['2026-50']);
  assert.deepEqual(r.previas, []);
});

test('el paro cruza el año mientras no haya ninguna cifra, y termina con la primera', () => {
  const r = analizar(diez(() => [[2026, 51, '-', 41], [2026, 52, '-', 41], [2027, 1, '-', '-'], [2027, 2, '-', '-'], [2027, 3, 4, 4], [2027, 4, '-', 4]]));
  assert.deepEqual(r.guardadas.c0, ['2026-50', '2026-51', '2026-52', '2027-01', '2027-02']);
  assert.deepEqual(r.ids, []);
});

test('un cuadro que reporta la semana anterior cuenta con los del mismo boletín', () => {
  const s = diez(() => []);
  for (const id of ['c0', 'c1']) s[id] = s[id].map(p => ({ ...p, w: p.w - 1 }));
  const r = analizar(s, '2026-49');
  assert.equal(r.ids.length, 10);
  assert.deepEqual(r.guardadas.c0, ['2026-49']);
  assert.deepEqual(r.guardadas.c2, ['2026-50']);
});

test('la ficha explica las semanas guardadas aunque el cuadro ya traiga cifra', () => {
  assert.match(frase(2026, 51, ['2026-50'], false), /^En la semana 50 este cuadro imprimió guion .*El cero de la semana 50 puede ser/);
  assert.match(frase(2027, 2, ['2026-50', '2026-51'], false), /^En las semanas 50 y 51 de 2026 .*Los ceros de las semanas .* pueden ser .*no conviene leerlos/);
  const v = { series: { 'nacional|mx|general': { observado: [['2026-12-07', 8], ['2026-12-14', 0], ['2026-12-21', 9]], pronostico: [['2026-12-07', 8], ['2026-12-14', 5], ['2026-12-21', 9]] } } };
  assert.match(efecto(v, ['2026-50']), /66\.7 % con esa semana y 0\.0 % sin ella/);
});

test('las semanas guardadas de hoy coinciden con el archivo del EpiBot', () => {
  const raiz = new URL('..', import.meta.url).pathname;
  assert.equal(generar(raiz).get('epibot/js/aviso_semana.js'), readFileSync(`${raiz}epibot/js/aviso_semana.js`, 'utf8'));
});

test('unos pocos cuadros no producen aviso', () => {
  const s = serie(normal, acum);
  const n = k => Object.fromEntries(Array.from({ length: k }, (_, i) => [`s${i}`, s]));
  assert.deepEqual(analizar(n(9)).ids, []);
  assert.equal(analizar(n(10)).ids.length, 10);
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
