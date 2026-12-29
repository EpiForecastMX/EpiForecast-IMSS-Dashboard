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
const { avisoSemana } = await import('../js/obesidad_kb.js?v=91');
const d = await kb.loadKnowledge();
await d.obesidad_pendiente;
const A = globalThis.EPI_AVISO_SEMANA;
const leer = (id) => JSON.parse(readFileSync(new URL(`publication/${id}/vista.json`, raiz), 'utf-8'));
const pregunta = async (q) => { kb._resetContext(); const r = await kb.answerWithTrace(q); kb._resetContext(); return String(r.response ?? ''); };

test('cada padecimiento con aviso termina en cero nacional en la semana del aviso', () => {
  for (const id of A.ids) {
    const v = leer(id);
    assert.deepEqual(v.observation_cutoff, [A.anio, A.semana], id);
    const s = Object.values(v.series).find((x) => x.nivel === 'nacional' && x.sexo === 'general');
    assert.equal(s.observado.at(-1)[1], 0, id);
  }
});

test('el aviso sólo vale para su semana y sus padecimientos', () => {
  const id = A.ids[0] ?? 'vih_b20';
  assert.equal(avisoSemana({ disease_id: id, observation_cutoff: [A.anio, A.semana + 1] }), null);
  assert.equal(avisoSemana({ disease_id: 'obesidad', observation_cutoff: [A.anio, A.semana] }), null);
});

test('la respuesta lo dice a la vista, antes del pie, y las demás no lo llevan', async () => {
  if (A.ids.includes('tuberculosis_respiratoria_a15')) {
    const t = (await pregunta('¿cómo va la tuberculosis respiratoria?')).split('<!--DETALLE-->')[0];
    assert.match(t, /\*\*Sin cifra nueva esta semana\.\*\*/);
    assert.ok(t.indexOf('Sin cifra nueva') < t.indexOf('_Casos notificados al boletín'));
  }
  assert.doesNotMatch(await pregunta('¿cómo va la obesidad?'), /Sin cifra nueva/);
});
