/**
 * El EpiBot contesta primero el periodo pedido (mesa de la plataforma, 25-nov-2026, Codex Sol): «semana N de AAAA» y
 * «en 52 semanas»; y dice que «en lo que va del año» es la suma de las semanas de la serie, no el acumulado impreso.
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
const kb = await import('../js/kb.js');
await kb.loadKnowledge();
const pide = async (q) => { kb._resetContext?.(); return JSON.stringify(await kb.answerWithTrace(q)); };
const primera = (t) => JSON.parse(t).response?.split('\n').filter((l) => l.trim() && !l.startsWith('_') && !/^\*\*[^*]+\*\*$/.test(l.trim()))[0] ?? t;

test('semana N de AAAA: se contesta esa semana, con su rango de fechas', async () => {
  // El cuadro 2 del boletín 50 llega hasta la semana 49: los 2,667 casos de depresión son de la semana 49 (6 al 12 de
  // diciembre; renglón F32 del PDF 2026_sem50). Las semanas 43 a 48 conservan sus 3,293, 2,757, 2,992, 2,678, 2,923 y 2,677 casos.
  const dep = await pide('¿Cuántos casos de depresión hubo en la semana 43 de 2026?');
  assert.match(dep, /\*\*En la semana 43 de 2026\*\* \(25 al 31 de octubre de 2026\) se notificaron \*\*3,293 casos\*\*/);
  assert.match(await pide('depresión en la semana 44 de 2026'), /\*\*En la semana 44 de 2026\*\* \(1 al 7 de noviembre de 2026\) se notificaron \*\*2,757 casos\*\*/);
  assert.match(await pide('depresión en la semana 45 de 2026'), /\*\*En la semana 45 de 2026\*\* \(8 al 14 de noviembre de 2026\) se notificaron \*\*2,992 casos\*\*/);
  assert.match(await pide('depresión en la semana 46 de 2026'), /\*\*En la semana 46 de 2026\*\* \(15 al 21 de noviembre de 2026\) se notificaron \*\*2,678 casos\*\*/);
  assert.match(await pide('depresión en la semana 47 de 2026'), /\*\*En la semana 47 de 2026\*\* \(22 al 28 de noviembre de 2026\) se notificaron \*\*2,923 casos\*\*/);
  assert.match(await pide('depresión en la semana 48 de 2026'), /\*\*En la semana 48 de 2026\*\* \(29 de noviembre al 5 de diciembre de 2026\) se notificaron \*\*2,677 casos\*\*/);
  assert.match(await pide('depresión en la semana 49 de 2026'), /\*\*En la semana 49 de 2026\*\* \(6 al 12 de diciembre de 2026\) se notificaron \*\*2,667 casos\*\*/);
  assert.match(await pide('depresión en la semana 50 de 2026'), /\*\*La semana 50 de 2026\*\* \(13 al 19 de diciembre de 2026\) \*\*aún no tiene dato\*\*/);
  const den = await pide('dengue en la semana 44 de 2026');
  assert.match(den, /se notificaron \*\*575 casos\*\*/);
  // Una semana sin dato todavía: se dice y se da lo esperado, sin inventar un observado.
  // Varicela: la semana 49 ya trae los 983 casos del boletín 50 (renglón B01 del PDF); la 50 aún no tiene dato.
  assert.match(await pide('varicela en la semana 46'), /\*\*En la semana 46 de 2026\*\* \(15 al 21 de noviembre de 2026\) se notificaron \*\*1,005 casos\*\*/);
  assert.match(await pide('varicela en la semana 47'), /\*\*En la semana 47 de 2026\*\* \(22 al 28 de noviembre de 2026\) se notificaron \*\*1,132 casos\*\*/);
  assert.match(await pide('varicela en la semana 48'), /\*\*En la semana 48 de 2026\*\* \(29 de noviembre al 5 de diciembre de 2026\) se notificaron \*\*934 casos\*\*/);
  assert.match(await pide('varicela en la semana 49'), /\*\*En la semana 49 de 2026\*\* \(6 al 12 de diciembre de 2026\) se notificaron \*\*983 casos\*\*/);
  const vari = await pide('varicela en la semana 50');
  assert.match(vari, /\*\*La semana 50 de 2026\*\* \(13 al 19 de diciembre de 2026\) \*\*aún no tiene dato\*\*/);
});

test('en 52 semanas: el total del horizonte encabeza, con su periodo', async () => {
  const r = await pide('¿Cuántos casos de asma se pronostican en México en 52 semanas?');
  assert.match(r, /\*\*En las 52 semanas del pronóstico\*\*, de la semana \d+ \([^)]+\) a la semana \d+ \([^)]+\), se esperan unos \*\*131,068 casos\*\*/);
  // Próximas 4 semanas tras el boletín 50 (W50 de 2026 a W1 de 2027 de la vista): 3,166.1 + 2,674.3 + 2,174.9 + 2,528.6 = 10,543.9.
  assert.match(r, /unos 10,544 casos en las próximas 4 semanas/);
  assert.ok(r.indexOf('131,068') < r.indexOf('10,544'), 'el total de 52 semanas va antes que las próximas 4');
});

test('en lo que va del año: se aclara que es la suma de las semanas de la serie', async () => {
  // Boletín 50: suma de las semanas 2026 de la serie nacional de la vista (52,862); el boletín imprime 53,968 acumulados.
  const r = await pide('casos de varicela en lo que va de 2026');
  assert.match(r, /\*\*En lo que va de 2026\*\* se han notificado \*\*52,862 casos\*\* en el país \(suma de las semanas de la serie publicada/);
  // Plan canónico 2.4: la viñeta ya no lleva la aclaración; va, igual de explícita, en la ficha plegada.
  const [, detalle] = r.split('<!--DETALLE-->');
  assert.match(detalle, /«En lo que va de 2026» es la suma de las semanas de la serie publicada/);
});

test('el año en curso sigue siendo parcial hasta completar sus 52 semanas', async () => {
  // Defecto hallado en el boletín 48: desde la semana 48 el año se daba por completo y entraba en tendencias y comparaciones.
  const r = await pide('tendencia de parkinson ultimos 3 anos');
  assert.match(r, /entre 2023 y 2025/);
  assert.match(r, /2026: [\d,]+ casos \*\(parcial, semana \d+ de 52\)\*/);
});
