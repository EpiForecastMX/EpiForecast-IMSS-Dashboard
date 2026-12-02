// Tercera auditoría (9-nov-2026), A3: un pico aislado impreso en la fuente que el pronóstico repite
// se contextualiza en la página y en el corpus, sin tocar el dato ni el release.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'fs';
import { resolve } from 'path';

import { buildChunks } from '../scripts/lib/corpus.mjs';
import { arrastre, htmlPico, picosHeredados, semanaDe } from '../scripts/lib/picos_heredados.mjs';
import { paginaEsperada, revisa } from '../scripts/picos_heredados.mjs';

const ROOT = resolve(import.meta.dirname, '..', '..');
const vista = (id) => JSON.parse(readFileSync(resolve(ROOT, 'publication', id, 'vista.json'), 'utf-8'));

test('la semana MMWR sale del ds de la vista (lunes de un periodo que empieza en domingo)', () => {
  assert.deepEqual(semanaDe('2025-10-20'), [2025, 43]);
  assert.deepEqual(semanaDe('2026-10-19'), [2026, 42]);
  assert.deepEqual(semanaDe('2026-01-05'), [2026, 1]);
  assert.deepEqual(semanaDe('2027-01-04'), [2027, 1]);
});

// Retiro del boletín 46: linfoma de Hodgkin (pico de Morelos 2025-W43) y pulmón salieron del sitio; la desnutrición
// moderada toma su lugar como caso con el corrimiento de las 53 semanas de 2025.
test('Desnutrición moderada: el pico de Oaxaca de 2025-W52 se repite en 2026-W51', () => {
  const [p, ...resto] = picosHeredados(vista('desnutricion_moderada_e440'));
  assert.equal(resto.length, 0);
  assert.equal(p.estado, 'Oaxaca');
  assert.deepEqual(p.semanaObservada, [2025, 52]);
  assert.deepEqual(p.semanaPronosticada, [2026, 51]);
  assert.equal(p.observado, 139);
  assert.equal(p.pronosticado, 139);
  assert.equal(p.nacional, 249);
  assert.ok(Math.abs(p.participacion - 55.82) < 0.01);
});

// Alta20c (15-nov-2026) añade cinco controles con pico heredado: absceso hepático (Estado de México 2026-W01,
// retirado por la fuente), desnutrición moderada (Oaxaca 2025-W52, retirado), desnutrición severa (Jalisco y
// Querétaro), enterobiasis (Tlaxcala) y fiebre reumática (Querétaro); cada cifra se cotejó con el texto del PDF. La fiebre
// paratifoidea (aceptada) hereda el de Michoacán 2026-W32 (121 casos, conservado en el acumulado); plaguicidas, el del
// Estado de México 2026-W16 (60 casos, retirado por la fuente; aviso en ficha, EpiBot y corpus). En W44 se suma sífilis
// adquirida (Coahuila, 250 casos en fuente abierta p. 24 PDF W12, proyectado en 2027-W11).
// alta_b44 (19-nov-2026): ocho releases más heredan un pico aislado (abeja, avispa, conjuntivitis hemorrágica, ESAVI,
// ideación suicida R45.8, teniasis, VIH y VPH), cotejado contra el raw en planes/alta_b44_2026-11-19/frontend/fichas/.
// Boletín 46: pulmón y linfoma de Hodgkin se retiraron del sitio y salen de la lista (de veintisiete a veinticinco).
test('sólo veinticinco releases publicados heredan un pico aislado de su fuente', () => {
  const { resumen } = revisa(ROOT);
  const con = Object.entries(resumen).filter(([, n]) => n).map(([id]) => id).sort();
  assert.deepEqual(con, [
    'abeja_u604', 'absceso_hepatico_a064', 'alimentaria_a05', 'avispa_u605', 'cancer_ovario_c56', 'cancer_pancreas_c26',
    'cancer_prostata_c61', 'cerebrovascular_i60', 'conjuntivitis_hemorragica_b303',
    'desnutricion_moderada_e440', 'desnutricion_severa_e40', 'displasia_leve_n87', 'enterobiasis_b80', 'esavi_y58',
    'hepatitis_c_b17', 'ideacion_suicida_r458', 'paratifoidea_a011', 'peaton_v01',
    'plaguicidas_t60', 'protozoarios_a07', 'reumatica_i00', 'sifilis_adquirida_a51', 'teniasis_b68', 'vih_b20', 'vph_b97',
  ]);
  const picosA51 = picosHeredados(vista('sifilis_adquirida_a51'));
  assert.ok(picosA51.some((p) => /Coahuila/i.test(p.estado) && p.observado === 250 && p.semanaPronosticada[0] === 2027 && p.semanaPronosticada[1] === 11));
});

const sintetica = (obs, pron) => ({
  series: {
    'nacional|mx|general': { pronostico: pron.map(([ds, y]) => [ds, y + 10]) },
    'estado|01|general': { nivel: 'estado', sexo: 'general', nombre: 'A', observado: obs, pronostico: pron },
  },
});
const semanas = (desde, ys) => ys.map((y, i) => [new Date(Date.parse(`${desde}T00:00:00Z`) + i * 7 * 864e5).toISOString().slice(0, 10), y]);

test('no se marca un pico sin volumen, con vecinas altas o que el pronóstico no repite', () => {
  // El pico observado en 2025-10-20 cae 364 días antes del primer pronóstico (2026-10-19).
  const pron = semanas('2026-10-19', [200, 2, 2]);
  assert.equal(picosHeredados(sintetica(semanas('2025-10-13', [2, 200, 2, 2]), pron)).length, 1, 'pico');
  assert.equal(picosHeredados(sintetica(semanas('2025-10-13', [0, 40, 0, 0]), pron)).length, 0, 'volumen');
  assert.equal(picosHeredados(sintetica(semanas('2025-10-13', [2, 60, 40, 2]), pron)).length, 0, 'vecinas altas');
  const bajo = semanas('2026-10-19', [3, 2, 2]);
  assert.equal(picosHeredados(sintetica(semanas('2025-10-13', [2, 200, 2, 2]), bajo)).length, 0, 'no heredado');
});

test('cada página publicada lleva exactamente la nota que su vista exige', () => {
  assert.deepEqual(revisa(ROOT).errores, []);
  const desn = readFileSync(resolve(ROOT, 'desnutricion_moderada_e440.html'), 'utf-8');
  assert.match(desn, /data-pico="Oaxaca\|2025-W52"/);
  assert.match(desn, /139 casos de Oaxaca: 55\.8 % de los 249 nacionales/);
  assert.doesNotMatch(desn, /errata/i);
  for (const id of ['linfoma_hodgkin_c81', 'cancer_pulmon_c33']) {
    assert.ok(!existsSync(resolve(ROOT, `${id}.html`)), `${id}: página retirada`);
  }
  assert.doesNotMatch(readFileSync(resolve(ROOT, 'obesidad.html'), 'utf-8'), /pico-heredado/);
});

test('la nota se reescribe sin duplicarse y una nota rancia se sustituye', () => {
  const html = readFileSync(resolve(ROOT, 'desnutricion_moderada_e440.html'), 'utf-8');
  const picos = picosHeredados(vista('desnutricion_moderada_e440'));
  assert.equal(paginaEsperada(html, picos), html);
  const rancia = html.replace(htmlPico(picos[0]), htmlPico({ ...picos[0], observado: 999 }));
  assert.notEqual(rancia, html);
  assert.equal(paginaEsperada(rancia, picos), html);
  assert.equal((paginaEsperada(html, picos).match(/pico-heredado/g) || []).length, 1);
  assert.doesNotMatch(paginaEsperada(html, []), /pico-heredado/);
});

test('el corpus contextualiza el pico en las tarjetas nacional y estatal', () => {
  const { chunks } = buildChunks({});
  const de = (id, sufijo) => chunks.find((c) => c.id.startsWith(`release:${id}:`) && c.id.endsWith(`:${sufijo}`));
  for (const s of ['nacional', 'estados']) {
    const c = de('desnutricion_moderada_e440', s);
    assert.match(c.text, /Pico heredado de la fuente: En la semana epidemiológica 2025-W52 el boletín imprimió 139 casos de Oaxaca/);
    assert.match(c.text, /no debe leerse como un aumento esperado/);
  }
  assert.match(de('cerebrovascular_i60', 'nacional').text, /1,150 casos de Hidalgo/);
  assert.doesNotMatch(de('obesidad', 'nacional').text, /Pico heredado/);
  assert.ok(!chunks.some((c) => c.id.startsWith('release:linfoma_hodgkin_c81:')));
});

test('la explicación del arrastre sale del motor de la serie (cuarta auditoría, B3)', () => {
  const [h] = picosHeredados(vista('desnutricion_moderada_e440'));
  assert.deepEqual(h.motores, ['seasonal_naive_lag52']);
  assert.match(arrastre(h), /repite lo observado 52 semanas antes \(2025 tuvo 53 semanas epidemiológicas, por eso 2025-W52 cae en 2026-W51\)/);
  const [pa] = picosHeredados(vista('cancer_pancreas_c26'));
  assert.deepEqual(pa.motores, ['seasonal_mean_2y']);
  assert.match(arrastre(pa), /^La media estacional de dos años, el motor de esa serie, promedia la misma semana epidemiológica/);
  const [pu] = picosHeredados(vista('abeja_u604'));
  assert.doesNotMatch(arrastre(pu), /53 semanas/, 'sin año de 53 semanas no hay corrimiento');
  assert.match(arrastre({ ...h, motores: ['seasonal_mean_2y', 'seasonal_naive_lag52'] }), /repiten o promedian/);
  const desn = readFileSync(resolve(ROOT, 'desnutricion_moderada_e440.html'), 'utf-8');
  assert.doesNotMatch(desn, /misma semana de años anteriores/);
});
