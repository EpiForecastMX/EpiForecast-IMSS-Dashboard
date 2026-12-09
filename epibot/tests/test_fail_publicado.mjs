/**
 * test_fail_publicado.mjs — Orden del autor (9-dic-2026, «Publicar con FAIL», «si cambia las reglas»): un release con
 * veredicto prospectivo FAIL se publica, y el EpiBot y el corpus RAG dicen que su validación prospectiva de cuatro semanas
 * NO se superó frente al control estacional y que se publica con esa advertencia. Nunca «validación en curso», validado
 * ni control. Los criterios del gate no cambian.
 *
 * La vista real de fiebre paratifoidea se lee y se convierte en una vista FAIL 4/4 sintética (sólo veredicto, semanas y
 * etiqueta), sin tocar publication/.
 *
 * Uso:  node --test tests/test_fail_publicado.mjs
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'fs';

const ID = 'paratifoidea_a011';
const ETIQUETA = 'Validación prospectiva NO superada (4/4 semanas) · pronóstico puntual sin intervalos';
const raiz = new URL('../../', import.meta.url);
const comoFail = (v) => ({ ...v, verdict: 'FAIL', weeks_available: 4, weeks_required: 4, publication_label: ETIQUETA });

globalThis.fetch = async (u) => {
  const s = String(u?.url ?? u);
  const m = s.match(/(publication\/[a-z0-9_]+\/vista\.json|assets\/boletin\/[^?]+\.json)/);
  const local = s.match(/(knowledge|zoom_series|resumen_padecimientos|comparacion_rondas)\.json/);
  const rel = m ? m[1] : (local ? `epibot/${local[1]}.json` : null);
  if (!rel || !existsSync(new URL(rel, raiz))) return { ok: false, json: async () => null };
  const datos = JSON.parse(readFileSync(new URL(rel, raiz), 'utf-8'));
  return { ok: true, json: async () => (rel === `publication/${ID}/vista.json` ? comoFail(datos) : datos) };
};
Math.random = () => 0.42;

const vistaReal = existsSync(new URL(`publication/${ID}/vista.json`, raiz));
const kb = await import('../js/kb.js');
await kb.loadKnowledge();
const pide = async (q) => { kb._resetContext?.(); const r = await kb.answerWithTrace(q); return String(r.response || ''); };

test('«¿está validado?» de un FAIL: No, validación prospectiva NO superada frente al control, publicado con advertencia', { skip: !vistaReal }, async () => {
  const t = await pide('¿está validado el pronóstico de fiebre paratifoidea?');
  assert.match(t, /\*\*¿Está validado\?\*\* No\. Superó su prueba de aceptación de 2025, pero \*\*no superó su validación prospectiva\*\* frente al control estacional \(4 de 4 semanas/);
  assert.match(t, /Se publica con esa advertencia/);
  assert.doesNotMatch(t, /en curso|Todavía no del todo|\*\*¿Está validado\?\*\* Sí/);
});

test('la respuesta llana de un FAIL dice confiabilidad baja y nunca «validación en curso»', { skip: !vistaReal }, async () => {
  const t = await pide('¿cómo va la fiebre paratifoidea?');
  assert.doesNotMatch(t, /validación prospectiva en curso|comprobación con datos reales va en/i);
  assert.match(t, /Confiabilidad: baja/);
});

test('el corpus RAG de un FAIL dice que no superó la validación frente al control y que se publica con advertencia', async () => {
  const { textoFail } = await import('../scripts/lib/corpus.mjs');
  const t = textoFail({ verdict: 'FAIL', weeks_available: 4, weeks_required: 4 });
  assert.match(t, /^La validación prospectiva NO se superó/);
  assert.match(t, /frente al control estacional \(veredicto FAIL\)/);
  assert.match(t, /Se publica con esa advertencia/);
  assert.match(t, /no debe presentarse como validado, como validación en curso ni como control/);
});

test('«para nota» y «para junta» de un FAIL no lo llaman control y dicen que no es un pronóstico validado', { skip: !vistaReal }, async () => {
  // Defecto hallado en el boletín 47: el cierre tomaba por control cualquier texto con «control estacional», y el de un FAIL
  // lo nombra como la referencia que no superó; «Qué no dice» afirmaba «es el control estacional (repite el año anterior)».
  for (const cierre of ['para nota', 'para junta']) {
    kb._resetContext?.();
    await kb.answerWithTrace('fiebre paratifoidea');
    const r = await kb.answerWithTrace(cierre);
    const t = String(r.response || '').replace(/<!--[\s\S]*?-->/g, '');
    assert.equal(r.handler, 'answerCierre', cierre);
    assert.doesNotMatch(t, /es el control estacional|repite el año anterior/, cierre);
    assert.match(t, /no es un pronóstico validado \(no superó su validación prospectiva\)/, cierre);
    assert.doesNotMatch(t, /en curso/, cierre);
  }
  // El control publicado se sigue diciendo como control.
  kb._resetContext?.();
  await kb.answerWithTrace('escabiosis');
  const c = String((await kb.answerWithTrace('para nota')).response || '');
  assert.match(c, /es el control estacional \(repite el año anterior\), no un modelo validado/);
  assert.doesNotMatch(c, /no superó su validación prospectiva/);
});
