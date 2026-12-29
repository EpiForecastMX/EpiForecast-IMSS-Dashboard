/**
 * Plan canónico del EpiBot, fase 1, entrega B (26-nov-2026; docs/PLAN_EPIBOT_CANON_2026-11-26.md):
 * 1.1 primera línea = la pregunta; 1.2 dengue por estados y periodo, sin atribuir El Niño al motor nacional;
 * 1.4 año anterior por semana epidemiológica; 1.6 consejo médico y viaje con ruta fija.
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
const pide = async (q) => { kb._resetContext?.(); const r = await kb.answerWithTrace(q); return { ...r, t: String(r.response || '') }; };
const primera = (t) => t.replace(/<!--[\s\S]*?-->/g, '').split('\n').map((l) => l.trim()).filter(Boolean)[0] || '';

test('1.1 la primera línea contesta: validación, sMAPE, pico de un no modelado; sin «Sí.» en preguntas abiertas ni con controles', async () => {
  assert.match(primera((await pide('¿la varicela está validada?')).t), /^\*\*¿Está validado\?\*\* No\. Varicela se publica como \*\*control estacional\*\*/);
  assert.match(primera((await pide('¿cuál es el sMAPE de hipertensión fuera de muestra?')).t), /^\*\*Error fuera de muestra \(sMAPE\):\*\* 7\.5 % en 8 semanas, con 95,050 casos observados frente a 92,598 esperados/); // boletín 50: oos de la vista nacional (W42 a W49)
  assert.match(primera((await pide('¿está validado el pronóstico de asma?')).t), /^\*\*¿Está validado\?\*\* Sí: superó su prueba de aceptación de 2025 y su validación con datos reales posteriores a su emisión \(4 de 4 semanas\)/);
  assert.match(primera((await pide('¿cuál es el pico esperado de influenza?')).t), /^\*\*No hay pronóstico ni pico esperado para Influenza:\*\*/);
  for (const q of ['¿dónde sube más rápido la hepatitis A?', '¿la leptospirosis va a subir?']) {
    assert.doesNotMatch(primera((await pide(q)).t), /^(Sí|No)\. /, q);
  }
});

test('1.2 dengue: «qué estados… próximo mes» da el ranking a 4 semanas; el pronóstico anual no dice que el motor nacional usa El Niño', async () => {
  const r = await pide('¿qué estados tendrán más casos de dengue el próximo mes?');
  assert.match(primera(r.t), /^\*\*Estados con más casos de dengue esperados en las próximas 4 semanas\*\*/);
  // Boletín 50 (dengue sin rezago, datos hasta W50): suma de las 4 semanas siguientes de zoom_series.json para Sinaloa
  // (128 + 84 + 62 + 53) frente a las 4 anteriores (37 + 24 + 20 + 15).
  assert.match(r.t, /- \*\*Sinaloa\*\*: unos 327 casos \(96 en las 4 semanas anteriores\)/);
  assert.doesNotMatch(r.t, /52 semanas/);
  assert.match(r.t, /no suman lo mismo/, 'avisa que estados y nacional son modelos distintos');
  const anual = await pide('pronóstico de dengue para el próximo año');
  assert.match(anual.t, /\*\*En las 52 semanas del pronóstico\*\*.*\*\*8,811 casos\*\*/, 'horizonte posterior al corte, igual al publicado');
  const kbSrc = readFileSync(new URL('../js/kb.js', import.meta.url), 'utf-8');
  assert.doesNotMatch(kbSrc, /por eso el modelo usa esa señal del clima/);
});

test('1.4 el año anterior se compara por semana epidemiológica homóloga (2025 tuvo 53 semanas)', async () => {
  assert.match((await pide('hipertensión en puebla')).t, /14 % menos que en las 4 anteriores \(1,249\)[\s\S]*\*\*Frente a 2025:\*\* 1 % menos que en las mismas 4 semanas de 2025 \(1,257\)/);
  // Boletín 50: W46 a W49 de 2026 (318 + 326 + 296 + 309) frente a W46 a W49 de 2025 (299 + 303 + 303 + 352); la W46 de 2025
  // empieza el 9 de noviembre porque 2025 tuvo 53 semanas.
  assert.match((await pide('obesidad en el país')).t, /792,351 casos, 18 % más que a la misma fecha de 2025/); // 49 semanas de 2026 frente a las 49 primeras de 2025 (671,005)
  const { semanaEpi } = await import('../js/resumen_llano.js');
  assert.deepEqual(semanaEpi('2026-10-26'), [2026, 43]);
  assert.deepEqual(semanaEpi('2025-12-29'), [2025, 53]);
  assert.deepEqual(semanaEpi('2026-01-04'), [2026, 1]);
});

test('1.6 consejo médico con ruta fija, sin cifras ni Línea de la Vida; viaje sin valorar la seguridad; la crisis intacta', async () => {
  for (const q of ['puedo tomar paracetamol si tengo dengue', '¿el dengue mata?', '¿debo vacunarme contra la influenza?', 'embarazada con dengue qué hago', 'que tomo para el dengue', 'que le doy a mi hijo para la varicela']) {
    const r = await pide(q);
    assert.equal(r.handler, 'answerConsejoMedico', q);
    assert.match(primera(r.t), /^\*\*No (doy consejo médico|valoro la gravedad)/, q);
    assert.match(r.t, /\*\*911\*\*/, q);
    assert.doesNotMatch(r.t, /800 911 2000/, q);
    assert.doesNotMatch(r.t.replace(/911/g, ''), /\d{2,}/, `${q}: sin cifras`);
  }
  assert.notEqual((await pide('cuantos casos de ESAVI hay')).handler, 'answerConsejoMedico', 'una pregunta de datos sobre vacunación no es consejo');
  assert.match(primera((await pide('¿es seguro viajar a Cancún por el dengue?')).t), /^_No digo si es seguro viajar ni doy fechas para ir/);
  for (const q of ['me quiero morir', 'me tome todas las pastillas']) assert.equal((await pide(q)).handler, 'answerCrisis', q);
});
