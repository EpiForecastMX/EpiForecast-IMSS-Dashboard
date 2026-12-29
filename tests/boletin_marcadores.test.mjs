// El guion impreso por el boletín llega a la página y a las curvas como marcador, nunca como 0.
// Fuentes verificadas: revisión archivada 43/2026 (2026-w43-r1, sha256 f24aea93…) y corte vigente
// 47/2026 (2026-w47, sha256 845d9177…). Simbología, p. 4 y 5: «( - ) : no se presentaron casos».
// Sarampión y paludismo por P. falciparum imprimen guiones mientras la propia fuente registra
// casos (2025-SE53: 6,152 y siete): ahí el guion es una cifra no publicada.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { resolve } from 'node:path';
import { numero, suma, compararDesc, muestra, significado, clase, guionNoPublicado } from '../assets/boletin/celdas.mjs';

const root = fileURLToPath(new URL('../', import.meta.url));
const leer = r => JSON.parse(readFileSync(resolve(root, r), 'utf8'));
const actual = leer('assets/boletin/actual.json');
const data = leer(`${actual.carpeta}/data.json`);
const ids = Object.fromEntries(data.diseases.map(d => [d.id, d]));
const NO_PUB = { semantica: 'no_publicado', desde: 2025 };

test('celdas: cero impreso, guion bajo simbología y cifra no publicada son distintos', () => {
  assert.equal(numero(0), 0);
  assert.equal(numero('-'), 0);
  assert.equal(numero('-', NO_PUB, 2026), null);
  assert.equal(numero('-', NO_PUB, 2013), 0, 'la excepción sólo rige desde el año con evidencia');
  assert.equal(numero('n.d.'), null);
  assert.equal(numero(null), null);
  assert.equal(suma(['-', '-']), '-');
  assert.equal(suma(['-', 7]), 7);
  assert.equal(suma(['-', 7], NO_PUB, 2026), null);
  assert.deepEqual([3, null, 0, 9].sort(compararDesc), [9, 3, 0, null]);
  assert.equal(muestra('-'), '–');
  assert.equal(muestra(0), '0');
  assert.equal(muestra(null), 'Sin dato');
  assert.match(significado('-', { simbolos: data.meta.symbols }), /no se presentaron casos.*p\. 4 y 5/);
  assert.match(significado('-', { guion: NO_PUB, anio: 2026 }), /no publicada/);
  assert.equal(clase(5), '');
  assert.equal(clase('-'), 'marcador');
  assert.equal(clase('-', NO_PUB, 2026), 'marcador no-publicado');
});

test('archivo histórico 2026-w43-r1: revisión corregida, original sellado y guion de Jalisco inmutables', () => {
  const original = leer('assets/boletin/2026-w43/data.json');
  const revision = leer('assets/boletin/2026-w43-r1/data.json');
  const correccion = leer('assets/boletin/2026-w43-r1/correccion.json');
  assert.equal(correccion.foto_original, 'assets/boletin/2026-w43');
  assert.equal(correccion.pdf_fuente.sha256, 'f24aea9306d95d1489d3a8f373527918db1ae31a9c6a6f6aeab63826842f3c8a');
  assert.ok(original.diseases.every(d => d.totals.every(v => typeof v === 'number' || v === null)), 'la foto sellada conserva su representación');
  assert.equal(revision.meta.pdf_sha256, original.meta.pdf_sha256);
  assert.equal(revision.meta.symbols.simbolos['-'], 'no se presentaron casos');
  const revIds = Object.fromEntries(revision.diseases.map(d => [d.id, d]));
  assert.equal(revIds.p10b2.page, 15);
  assert.equal(revIds.p33b1.page, 38);
  assert.deepEqual(revIds.p10b2.totals, ['-', '-', '-', '-']);
  assert.deepEqual(revIds.p33b1.totals, ['-', '-', '-', '-']);
  const tb43 = revIds.p21b1;
  assert.equal(tb43.page, 26);
  const jal43 = tb43.states.find(s => s.state === 'Jalisco');
  assert.deepEqual(jal43.values, ['-', 507, 256, 808]);
  assert.equal(suma(jal43.values.slice(1, 3)), 763);
});

test('foto vigente 2026-w50: digest del PDF, páginas y simbología verificados', () => {
  assert.match(actual.carpeta, /^assets\/boletin\/2026-w50$/);
  assert.equal(data.meta.year, 2026);
  assert.equal(data.meta.week, 50);
  assert.equal(data.meta.pdf_sha256, 'b2c6b1d505cb7eddb1a555dc147dba1df9f161d22d7c41bf6f01fbccd9ecf8ec');
  assert.equal(data.meta.platform_published, 146);
  // Primera comprobación verificable propia: 2026-12-29T15:58:20Z, 29-dic 09:58 en Ciudad de México (DISPONIBILIDAD.json).
  assert.equal(data.meta.publication, '29 de diciembre de 2026');
  assert.equal(data.meta.publication_date_basis, 'first_verified_availability', 'fecha de primera disponibilidad comprobada, no de publicación');
  assert.equal(data.meta.symbols.simbolos['-'], 'no se presentaron casos');
  // El boletín 50 imprime su simbología (p. 4 y 5): no se hereda de la foto anterior.
  assert.deepEqual(data.meta.symbols.paginas, [4, 5]);
  assert.equal(data.meta.symbols.origen, undefined);
  assert.equal(data.meta.symbols.heredada_de, undefined);
  const verification = leer(`${actual.carpeta}/verification.json`);
  assert.equal((verification.warnings ?? []).filter(w => w?.tipo === 'simbologia_heredada').length, 0);
  assert.equal(ids.p10b2.page, 10);
  assert.equal(ids.p10b3.page, 10);
  assert.equal(ids.p21b1.page, 21);
  assert.equal(ids.p33b1.page, 33);
});

test('sarampión y falciparum: guiones conservados y sin valor numérico', () => {
  for (const id of ['p10b2', 'p33b1']) {
    const d = ids[id];
    assert.equal(d.guion.semantica, 'no_publicado', id);
    assert.ok(d.guion.evidencia.every(e => /^[0-9a-f]{64}$/.test(e.sha256) && e.pagina && e.cita), id);
    assert.deepEqual(d.totals, ['-', '-', '-', '-'], id);
    assert.equal(numero(d.cumulative, d.guion, data.meta.year), null, id);
  }
  const rub = ids.p10b3;
  assert.equal(rub.guion, undefined);
  assert.equal(numero(rub.cumulative, rub.guion, data.meta.year), 0, 'rubéola sigue la simbología');
});

test('una fila con guion y cifras conserva cada celda impresa y distingue semanas con casos', () => {
  const tb = ids.p21b1;
  // Boletín 50, p. 21 (Cuadro 5, tuberculosis respiratoria hasta la semana 50): Sem., Acum. H, Acum. M, Acum. 2025.
  const son = tb.states.find(s => s.state === 'Sonora');
  assert.deepEqual(son.values, ['-', 554, 236, 1064]);
  assert.equal(suma(son.values.slice(1, 3)), 790);
  const ags = tb.states.find(s => s.state === 'Aguascalientes');
  assert.deepEqual(ags.values, ['-', 41, 24, 102]);
  assert.equal(suma(ags.values.slice(1, 3)), 65);
  // En el boletín 50 las 32 entidades imprimen guion y ningún acumulado de 2026 se mueve respecto del 49 (como en los cierres
  // de 2021 a 2024): se conserva lo impreso. Jalisco sigue en 531 + 267.
  const jal = tb.states.find(s => s.state === 'Jalisco');
  assert.deepEqual(jal.values, ['-', 531, 267, 917]);
  assert.equal(suma(jal.values.slice(1, 3)), 798);
  // Chiapas pasa de 27 a guion, con el mismo acumulado.
  const chi = tb.states.find(s => s.state === 'Chiapas');
  assert.deepEqual(chi.values, ['-', 903, 584, 1436]);
  assert.equal(suma(chi.values.slice(1, 3)), 1487);
  assert.ok(tb.states.every(s => s.values[0] === '-'));
  // Una semana con casos impresos y guiones en el mismo cuadro: dengue no grave.
  const den = ids.p31b1.states.map(s => s.values[0]);
  assert.ok(den.includes('-') && den.some(v => Number(v) > 0));
  assert.equal(suma(den.filter(v => v !== '-')), 222);
});

test('ordenar y graficar no producen NaN ni ceros inventados', () => {
  for (const metric of ['weekly', 'cumulative']) {
    const ns = data.diseases.filter(d => !d.aggregate).map(d => numero(d[metric], d.guion, data.meta.year));
    assert.ok(ns.every(n => n === null || Number.isFinite(n)), metric);
    const orden = data.diseases.filter(d => !d.aggregate)
      .sort((a, b) => compararDesc(numero(a[metric], a.guion, 2026), numero(b[metric], b.guion, 2026)));
    const ultimos = orden.slice(-2).map(d => d.id).sort();
    assert.deepEqual(ultimos, ['p10b2', 'p33b1'], `${metric}: las cifras no publicadas van al final`);
  }
});

test('curvas: los puntos migrados son guiones y el sarampión no dibuja ceros', () => {
  const index = leer('assets/boletin/history/index.json');
  const cat = Object.fromEntries(index.categories.map(c => [c.id, c]));
  assert.equal(cat.p10b2.guion.semantica, 'no_publicado');
  const sar = leer('assets/boletin/history/p10b2.json');
  const valores = sar.points.flatMap(p => [p.n[0], p.n[1]]);
  assert.ok(valores.every(v => v === '-' || v === null), 'sarampión 2025-2026: todo guion impreso');
  assert.ok(sar.points.every(p => numero(p.n[0], cat.p10b2.guion, p.y) === null), 'ningún punto graficado');
  const tb = leer('assets/boletin/history/p21b1.json');
  const jal = index.states.indexOf('Jalisco');
  const son = index.states.indexOf('Sonora');
  const w43 = tb.points.find(p => p.y === 2026 && p.w === 43);
  assert.ok(w43, 'el corte 2026-W43 permanece intacto en el histórico');
  assert.deepEqual(w43.e[jal], ['-', 763]);
  assert.equal(numero(w43.e[jal][0], cat.p21b1.guion, w43.y), 0, 'bajo la simbología, el guion se grafica en 0 y se rotula «–»');
  const ultimo = tb.points.at(-1);
  assert.equal(ultimo.y, 2026);
  assert.equal(ultimo.w, 50);
  const chi = index.states.indexOf('Chiapas');
  assert.deepEqual(ultimo.e[chi], ['-', 1487]);
  assert.equal(numero(ultimo.e[chi][0], cat.p21b1.guion, ultimo.y), 0);
  const previo = tb.points.at(-2);
  assert.deepEqual([previo.w, previo.e[chi], previo.e[jal]], [49, [27, 1487], [6, 798]]);
  assert.equal(numero(previo.e[chi][0], cat.p21b1.guion, previo.y), 27);
  assert.deepEqual(ultimo.e[jal], ['-', 798]);
  assert.equal(numero(ultimo.e[jal][0], cat.p21b1.guion, ultimo.y), 0);
  assert.deepEqual(ultimo.e[son], ['-', 790]);
  assert.equal(numero(ultimo.e[son][0], cat.p21b1.guion, ultimo.y), 0, 'en 2026-W50 los estados con guion siguen graficándose en 0 con rótulo «–»');
  for (const id of Object.keys(index.series)) {
    const sh = leer(`assets/boletin/history/${id}.json`);
    for (const p of [...sh.points, ...sh.revisions, ...sh.unplaced]) {
      for (const v of [...p.n, p.prev, ...(p.e || []).flat()]) {
        assert.ok(v === null || v === undefined || v === '-' || Number.isFinite(v), `${id} ${p.y}-${p.w}: ${v}`);
      }
    }
  }
});

test('el radar y las curvas usan el módulo de celdas, no fmt sobre cifras', () => {
  const radar = readFileSync(resolve(root, 'assets/boletin/radar.js'), 'utf8');
  assert.match(radar, /from '\.\/celdas\.mjs\?v=1'/);
  assert.doesNotMatch(radar, /fmt\(d(\[metric\]|\.weekly|\.cumulative|\.previous)\)|fmt\(ds\.reduce/);
  assert.doesNotMatch(radar, /b\[metric\]-a\[metric\]|\(b\[sort\]\?\?-1\)/);
  const curvas = readFileSync(resolve(root, 'assets/boletin/curves.js'), 'utf8');
  assert.match(curvas, /import\('\/assets\/boletin\/celdas\.mjs\?v=1'\)/);
  assert.match(curvas, /lectura_del_simbolo/);
  assert.equal(guionNoPublicado(NO_PUB, 2024), false);
});
