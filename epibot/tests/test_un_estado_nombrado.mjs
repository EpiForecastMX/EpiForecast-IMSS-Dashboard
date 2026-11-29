/**
 * Calificador del EpiBot (28-nov-2026): una pregunta de un padecimiento del runner que nombra UN solo estado y suena a
 * comparación o a lista («compara la conjuntivitis de este año con la del pasado en Yucatán», «¿habrá más casos en
 * Coahuila?», «Tlaxcala frente al promedio nacional») contestaba con los cinco estados con más casos y omitía el pedido.
 * Ahora responde la ficha de ese estado. Una lista pedida explícitamente y la comparación de dos estados no cambian.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'fs';

const raiz = new URL('../../', import.meta.url);
globalThis.fetch = async (u) => {
  const s = String(u?.url ?? u);
  const m = s.match(/(publication\/[a-z0-9_]+\/vista\.json|assets\/boletin\/[^?]+\.json)/);
  const local = s.match(/(knowledge|zoom_series|resumen_padecimientos|comparacion_rondas)\.json/);
  const rel = m ? m[1] : (local ? `epibot/${local[1]}.json` : null);
  if (!rel || !existsSync(new URL(rel, raiz))) return { ok: false, json: async () => null };
  return { ok: true, json: async () => JSON.parse(readFileSync(new URL(rel, raiz), 'utf-8')) };
};
Math.random = () => 0.42;
const kb = await import('../js/kb.js');
await kb.loadKnowledge();
const arriba = (t) => String(t).split('<!--DETALLE-->')[0].replace(/<!--[\s\S]*?-->/g, '');

async function pregunta(q) {
  kb._resetContext();
  const r = await kb.answerWithTrace(q);
  kb._resetContext();
  return arriba(r.response);
}

const UN_ESTADO = [
  ['quiero comparar la conjuntivitis de este año con la del año pasado en yucatan', 'Yucatán'],
  ['Mi papá tiene una enfermedad isquémica del corazón, ¿el pronóstico dice que habrá más casos en Coahuila?', 'Coahuila'],
  ['¿Podemos comparar a Tlaxcala con el promedio nacional en IRA?', 'Tlaxcala'],
  ['Tengo un brote de intoxicación alimentaria en una escuela, ¿hay más casos en Morelos?', 'Morelos'],
  ['Datos de chikungunya en Veracruz 2024 vs 2025 vs 2026', 'Veracruz'],
];

for (const [q, estado] of UN_ESTADO) {
  test(`un estado nombrado responde ese estado: ${q}`, async () => {
    const t = await pregunta(q);
    assert.ok(t.includes(estado), t.slice(0, 300));
    assert.doesNotMatch(t, /los cinco con más casos|estados con más casos esperados/);
  });
}

test('una lista pedida sigue siendo lista aunque nombre un estado', async () => {
  const t = await pregunta('¿en qué estados hay más casos de varicela además de Jalisco?');
  assert.match(t, /estados con más casos esperados/);
});

test('dos estados nombrados siguen siendo una comparación', async () => {
  const t = await pregunta('Quiero comparar la varicela entre Puebla y Tlaxcala en lo que va del año');
  assert.match(t, /comparación de estados/);
  assert.ok(t.includes('Puebla') && t.includes('Tlaxcala'));
});

/** Conversación de varios turnos; devuelve la última respuesta visible. */
async function conversa(...qs) {
  kb._resetContext();
  let r;
  for (const q of qs) r = await kb.answerWithTrace(q);
  kb._resetContext();
  return { t: arriba(r.response), handler: r.handler };
}

test('«¿cuál subió más?» tras dos estados seguidos compara esos dos estados', async () => {
  const { t } = await conversa('Me da cifras de conjuntivitis en Baja California', 'y Sonora', 'cual subio mas?');
  assert.match(t, /comparación de estados/);
  assert.ok(t.includes('Baja California') && t.includes('Sonora'), t.slice(0, 300));
});

test('«¿cuál de los dos…?» tras dos estados con un original (dengue) compara esos dos estados', async () => {
  const { t } = await conversa('¿Cuántos casos de dengue lleva Tabasco este año?', '¿y Campeche?', '¿cuál de los dos tiene peor pronóstico para diciembre?');
  assert.match(t, /comparación de estados/);
  assert.ok(t.includes('Tabasco') && t.includes('Campeche'), t.slice(0, 300));
});

test('«¿cuál de las dos…?» tras dos padecimientos sigue comparando padecimientos', async () => {
  const { handler } = await conversa('varicela en Jalisco', 'y la parotiditis', 'cual de las dos sube mas');
  assert.equal(handler, 'answerReleasesMixtos');
});
