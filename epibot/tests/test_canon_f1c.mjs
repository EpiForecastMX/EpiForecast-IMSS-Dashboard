/**
 * Plan canónico del EpiBot, fase 1, entrega C (26-nov-2026): 1.3 «qué va al alza» sin controles ni modelos desviados en el
 * bloque de expectativas, con el corte de cada grupo; 1.5 confiabilidad coherente.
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
const pide = async (q) => { kb._resetContext?.(); const r = await kb.answerWithTrace(q); return String(r.response || ''); };
const resumen = JSON.parse(readFileSync(new URL('epibot/resumen_padecimientos.json', raiz), 'utf-8'));

test('1.3 ningún control ni modelo desviado en «lo que más se espera que suba»; controles en su bloque; corte por grupo; marcador con series', async () => {
  const t = await pide('¿qué enfermedades van al alza?');
  const sube = t.split('**Lo que más se espera que baje')[0];
  const controles = new Set(resumen.padecimientos.filter((x) => x.control).map((x) => x.nombre));
  for (const n of controles) assert.doesNotMatch(sube, new RegExp(`\\*\\*${n.replace(/[()]/g, '\\$&')}\\*\\*`), `control en el bloque de alzas: ${n}`);
  assert.doesNotMatch(sube, /Leptospirosis|Hepatitis vírica A/);
  assert.match(t, /\*\*Controles estacionales, sin modelo validado:\*\*/);
  // Boletín 50: los mismos 130 (142 del runner menos 12 temas sensibles); 108 con último observado W49 y 22 con W50
  // (resumen_padecimientos.json, campo «ultimo»: 2026-12-07 y 2026-12-14).
  // Mesa remota (29-dic-2026): 14 de los 22 imprimen guion con el acumulado detenido y se cuentan hasta la 49, su última cifra.
  assert.match(t, /Comparo 130 padecimientos, 122 con datos hasta la semana 49 \(6 al 12 de diciembre de 2026\) y 8 con datos hasta la semana 50 \(13 al 19 de diciembre de 2026\)\. Dejo fuera/);
  const g = JSON.parse(t.match(/<!--ALZA:(.*?)-->/)[1]);
  assert.equal(g.modo, 'cambio');
  assert.ok(g.filas.every((x) => x.serie && x.serie.o.length === 12 && x.serie.f.length === 4));
  assert.ok(g.filas.filter((x) => x.control).every((x) => controles.has(x.n)));
});

test('1.5 confiabilidad coherente: desvío grande con una semana baja la confiabilidad; PASS no dice «acertó»; asma explica su semana no prospectiva', async () => {
  // Boletín 50: tuberculosis respiratoria y tricomoniasis superaron la regla frente al control (PASS) pero en el nacional se
  // desviaron (2,015 esperados frente a 631 y 1,731 frente a 1,279): la confiabilidad baja aquí, sin decir «alta».
  // La tendencia de tricomoniasis sigue en «disminuya» (687 esperados frente a 859, −20 %).
  assert.match(await pide('tuberculosis respiratoria en el país'), /no hay una señal clara de cambio[\s\S]*en las semanas ya comprobadas se ha pasado[\s\S]*\*\*Confiabilidad: baja aquí\.\*\*/);
  assert.match(await pide('tricomoniasis en el país'), /se espera que \*\*disminuya\*\*[\s\S]*\*\*Confiabilidad: baja aquí\.\*\* El modelo superó su prueba, pero en esta serie se ha desviado/);
  const hepA = await pide('hepatitis A en el país');
  // Boletín 50: hepatitis A (FAIL) pasa a «notificación atípica»: W46 a W49 suman 128 casos, menos del 60 % de lo habitual (437 en
  // las 8 semanas previas, 218.5 por cada 4) y de 2025 (223). La confiabilidad sigue siendo la de un FAIL.
  assert.match(hepA, /\*\*muy por debajo de lo habitual\*\* \(128 casos frente a unos 219 en las 4 semanas típicas previas\)[\s\S]*no afirmo una tendencia[\s\S]*\*\*Confiabilidad: baja\.\*\* No superó su validación prospectiva frente al control estacional/);
  // El supuesto anterior (FAIL cuyo sesgo comprobado anula la tendencia) lo cumple hoy herida por arma de fuego: 3,446 esperados
  // frente a 2,689 (+28 %) con un sesgo de +39 % en sus 6 semanas (5,855 esperados frente a 4,204).
  const arma = await pide('herida por arma de fuego en el país');
  assert.match(arma, /no hay una señal clara de cambio[\s\S]*en las semanas ya comprobadas se ha pasado[\s\S]*\*\*Confiabilidad: baja\.\*\* No superó su validación prospectiva frente al control estacional/);
  for (const t of [hepA, arma]) assert.doesNotMatch(t, /Confiabilidad: baja aquí|superó su prueba, pero|en curso/);
  const ob = await pide('obesidad en el país');
  assert.match(ob, /no fue peor que el control estacional/);
  assert.doesNotMatch(ob, /acertó/);
  // Boletín 50: asma tiene observadas W42 a W49; la semana 42 sigue declarada como no prospectiva y quedan 7 prospectivas.
  assert.match(await pide('¿qué tan confiable es el pronóstico de asma?'), /La semana 42 \(18 al 24 de octubre de 2026\) ya era pública al emitir el pronóstico: cuenta como observada, no como prospectiva\. Sólo las prospectivas \(7\)/);
});
