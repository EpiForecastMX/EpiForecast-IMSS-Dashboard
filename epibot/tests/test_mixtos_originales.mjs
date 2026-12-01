// Varios padecimientos con uno o más de los cuatro originales (1-dic-2026): «¿cómo está el dengue y la depresión en
// Chihuahua?» sólo contestaba depresión, y «dengue y varicela» pedía preguntar el dengue por separado.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';

const raiz = new URL('../../', import.meta.url);
globalThis.window ||= {};
const conocimiento = readFileSync(new URL('epibot/knowledge.json', raiz), 'utf8');
globalThis.fetch = async (u) => {
  const s = String(u?.url ?? u);
  const m = s.match(/(publication\/[a-z0-9_]+\/vista\.json|assets\/boletin\/[^?]+\.json)/);
  const local = s.match(/(knowledge|zoom_series|resumen_padecimientos|comparacion_rondas)\.json/);
  if (local?.[1] === 'knowledge') return { ok: true, json: async () => JSON.parse(conocimiento) };
  const rel = m ? m[1] : (local ? `epibot/${local[1]}.json` : null);
  if (!rel || !existsSync(new URL(rel, raiz))) return { ok: false, json: async () => null };
  return { ok: true, json: async () => JSON.parse(readFileSync(new URL(rel, raiz), 'utf-8')) };
};
const kb = await import('../js/kb.js');
await kb.loadKnowledge();
const pregunta = async (q) => { kb._resetContext?.(); return kb.answerWithTrace(q); };

test('dengue y depresión en Chihuahua: contesta los dos, cada uno en Chihuahua', async () => {
  const r = await pregunta('Cómo está el dengue y la depresión en Chihuahua');
  assert.equal(r.handler, 'answerReleasesMixtos');
  assert.match(r.response, /\*\*Dengue\*\* en Chihuahua: [\d,]+ casos en las últimas 4 semanas; unos [\d,]+ en las próximas 4/);
  assert.match(r.response, /\*\*Depresión\*\* en Chihuahua: [\d,]+ casos/);
  assert.doesNotMatch(r.response, /por separado\.$/m);
});

test('un original junto a un release ya no pide preguntarlo por separado', async () => {
  const r = await pregunta('dengue y varicela en Chihuahua');
  assert.match(r.response, /\*\*Dengue\*\* en Chihuahua: [\d,]+ casos/);
  assert.match(r.response, /Varicela \(B01\)\*\* en Chihuahua/);
  assert.doesNotMatch(r.response, /pregúntame por este padecimiento por separado/);
});

test('con sexo y sin estado, ambos originales en el país para ese sexo', async () => {
  const r = await pregunta('parkinson y alzheimer en mujeres');
  assert.match(r.response, /\*\*Parkinson\*\* en el país \(mujeres\)/);
  assert.match(r.response, /\*\*Alzheimer\*\* en el país \(mujeres\)/);
});

test('«cuál sube más rápido» entre originales contesta con el ritmo y sin veredicto repetido', async () => {
  const r = await pregunta('cuál sube más rápido, dengue o depresión');
  assert.match(r.response, /^\*\*(Sube más rápido|Ninguno sube|Sin diferencia clara)/);
  assert.doesNotMatch(r.response, /Ninguna muestra un aumento claro/);
});

test('las preguntas técnicas de dos originales siguen en sus manejadores', async () => {
  const r = await pregunta('motores de depresión y parkinson');
  assert.notEqual(r.handler, 'answerReleasesMixtos');
});
