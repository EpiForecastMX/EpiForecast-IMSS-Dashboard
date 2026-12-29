/**
 * Aviso de «sin cifra nueva» (boletín 50, 29-dic-2026): el EpiBot no presenta como baja de casos un cuadro que el último
 * boletín imprime con guion y el acumulado sin avance. La lista sale de scripts/radar_sin_avance.mjs.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const raiz = new URL('../../', import.meta.url);
const K = readFileSync(new URL('epibot/knowledge.json', raiz), 'utf-8');
const vista = (u) => String(u).match(/publication\/([a-z0-9_]+)\/vista\.json/);
globalThis.fetch = async (u) => ({
  ok: true,
  json: async () => JSON.parse(vista(u) ? readFileSync(new URL(`publication/${vista(u)[1]}/vista.json`, raiz), 'utf-8') : K),
});
const kb = await import('../js/kb.js');
const { avisoSemana, desempeno, vistaConCifra } = await import('../js/sin_cifra.js?v=1');
const d = await kb.loadKnowledge();
await d.obesidad_pendiente;
const A = globalThis.EPI_AVISO_SEMANA;
const leer = (id) => JSON.parse(readFileSync(new URL(`publication/${id}/vista.json`, raiz), 'utf-8'));
const pregunta = async (q) => { kb._resetContext(); const r = await kb.answerWithTrace(q); kb._resetContext(); return String(r.response ?? ''); };

const IDS = Object.keys(A.ids);
const nacional = (v) => Object.values(v.series).find((x) => x.nivel === 'nacional' && x.sexo === 'general');

test('cada padecimiento con aviso termina en cero nacional en sus semanas detenidas', () => {
  for (const id of IDS) {
    const v = leer(id);
    assert.deepEqual(v.observation_cutoff, [A.anio, A.semana], id);
    assert.ok(nacional(v).observado.slice(-A.ids[id]).every(([, y]) => y === 0), id);
  }
});

test('el desempeño recalculado usa la misma definición que la vista publicada', () => {
  for (const id of [...IDS, 'obesidad', 'asma_j45', 'hepatitis_a_b15']) {
    const x = nacional(leer(id));
    const mio = desempeno(x.observado, x.pronostico);
    assert.equal(mio.semanas, x.oos.semanas, id);
    assert.equal(mio.observado_total, x.oos.observado_total, id);
    // La vista parte del pronóstico sin redondear; la serie publicada lleva una décima.
    if (x.oos.smape != null) assert.ok(Math.abs(mio.smape - x.oos.smape) < 1.5, `${id}: ${mio.smape} frente a ${x.oos.smape}`);
  }
});

test('la vista se recorta a la última semana con cifra, sin tocar la original ni el veredicto', () => {
  const v = { disease_id: 'x', verdict: 'PASS', observation_cutoff: [2026, 50], observation_cutoff_ds: '2026-12-14',
    series: { n: { nivel: 'nacional', sexo: 'general', observado: [['2026-11-30', 10], ['2026-12-07', 8], ['2026-12-14', 0]],
      pronostico: [['2026-12-07', 12], ['2026-12-14', 9]], oos: { semanas: 2 } } } };
  const r = vistaConCifra(v, { anio: 2026, semana: 50, ids: { x: 1 } });
  assert.deepEqual(r.observation_cutoff, [2026, 49]);
  assert.deepEqual(r.series.n.oos, { semanas: 1, smape: 40, mae: 4, sesgo_pct: 50, observado_total: 8, pronostico_total: 12 });
  assert.equal(r.verdict, 'PASS');
  assert.equal(v.series.n.observado.length, 3);
  assert.match(avisoSemana(r), /boletín 50 .*llegan a la semana 49, la última con cifra\.$/);
  assert.equal(vistaConCifra(v, { anio: 2026, semana: 51, ids: { x: 1 } }), v, 'otra semana');
  assert.equal(vistaConCifra(v, { anio: 2026, semana: 50, ids: {} }), v, 'sin aviso');
  assert.equal(avisoSemana(v), null);
});

test('la respuesta lo dice a la vista y no presenta el guion como «0 casos»', async () => {
  if (A.ids.vih_b20) {
    const t = (await pregunta('¿cuántos casos de VIH hubo la última semana?')).split('<!--DETALLE-->')[0];
    assert.doesNotMatch(t, /\*\*0 casos\*\*/);
    assert.match(t, /\*\*Sin cifra nueva esta semana\.\*\*/);
    assert.ok(t.indexOf('Sin cifra nueva') < t.indexOf('_Casos notificados al boletín'));
  }
  assert.doesNotMatch(await pregunta('¿cómo va la obesidad?'), /Sin cifra nueva/);
});
