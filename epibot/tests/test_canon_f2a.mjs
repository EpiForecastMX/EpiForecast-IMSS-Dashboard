/**
 * Plan canónico del EpiBot, fase 1, fase 2, entrega A (26-nov-2026): 2.1 «¿dónde sube más rápido?»
 * ordena por cambio porcentual entre entidades comparables, sin estados que bajan, y marca las bases pequeñas.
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

test('2.1 «dónde sube más rápido» ordena por cambio porcentual, con el veredicto en la primera línea', async () => {
  // Boletín 50: en hepatitis A sólo hay un estado con base suficiente (Ciudad de México), así que el orden se
  // prueba con la amebiasis intestinal (PASS), donde sube más rápido Tabasco (de 213 a unos 288 casos).
  const t = await pide('¿dónde sube más rápido la amebiasis intestinal?');
  const primera = t.split('\n').find((l) => l.trim());
  assert.match(primera, /^\*\*Amebiasis intestinal \(A06\.0-A06\.3, A06\.9\), ambos sexos: sube más rápido en Tabasco\*\* \(\+35 %/);
  const pcts = [...t.split('\n').filter((l) => l.startsWith('- ')).join('\n').matchAll(/\(([+\u2212]\d+) %\)/g)].map((m) => Number(m[1].replace('\u2212', '-')));
  assert.ok(pcts.length >= 2, 'varias entidades comparables');
  assert.ok(pcts.every((p) => p > 0), 'ningún estado que baja en «sube»');
  for (let i = 1; i < pcts.length; i++) assert.ok(pcts[i] <= pcts[i - 1], 'orden descendente');
  assert.match(t, /con muy pocos casos \(menos de 10 de base o menos de 20 en ambas ventanas\)/);
});

test('2.1 «dónde sube» sin ningún estado que suba no dice que falten casos', async () => {
  // Defecto hallado en el boletín 47: con estados comparables que bajan todos, la respuesta decía «ningún estado tiene casos
  // suficientes para comparar porcentajes», falso: dos estados tienen base suficiente y ninguno sube.
  // Boletín 50: en hepatitis A la Ciudad de México ya sube (de 22 a unos 26 casos); el supuesto lo cumple hoy la escarlatina, cuyo
  // único estado comparable (Ciudad de México, con 10 casos de base y 20 en alguna ventana) baja de 21 a 13.
  const t = await pide('¿dónde sube más rápido la escarlatina?');
  const primera = t.split('\n').find((l) => l.trim());
  assert.match(primera, /^\*\*Escarlatina \(A38\), ambos sexos:\*\* el único estado con casos suficientes para comparar no sube en las próximas 4 semanas frente a las 4 anteriores\./);
  // La forma plural, con los 32 estados comparables y ninguno que suba: infección de vías urinarias. Hasta el boletín 48 era
  // conjuntivitis; con la W49 Yucatán subió un 2 % (dentro de la variación normal) y la respuesta cambió de forma. Con el
  // boletín 50 siguen bajando los 32 estados en vías urinarias.
  assert.match(await pide('¿dónde sube más rápido la infección de vías urinarias?'), /^\*\*Infección de vías urinarias \(N30, N34, N39\.0\), ambos sexos:\*\* ninguno de los 32 estados con casos suficientes para comparar sube/);
  assert.doesNotMatch(t, /ningún estado tiene casos suficientes/);
  assert.doesNotMatch(t.split('<!--DETALLE-->')[0], /^- /m, 'sin filas');
  const baja = await pide('¿dónde baja más la escarlatina?');
  assert.match(baja, /- \*\*Ciudad de México\*\*: de 21 a unos 13 casos/);
  assert.doesNotMatch(baja, /- \*\*Guerrero\*\*/, 'con menos de 10 casos de base no se compara (de 5 a 2)');
  // La forma simétrica: en hepatitis A el único estado comparable sube, así que «¿dónde baja más?» no tiene filas.
  assert.match(await pide('¿dónde baja más la hepatitis A?'), /^\*\*Hepatitis vírica A \(B15\), ambos sexos:\*\* el único estado con casos suficientes para comparar no baja en las próximas 4 semanas frente a las 4 anteriores\./);
});

test('2.1 «dónde baja» sólo trae estados que bajan', async () => {
  // Boletín 50: en hepatitis A ya no baja ningún estado comparable; en escarlatina baja la Ciudad de México (−38 %).
  const t = await pide('¿dónde baja más la escarlatina?');
  const pcts = [...t.split('\n').filter((l) => l.startsWith('- ')).join('\n').matchAll(/\(([+\u2212]\d+) %\)/g)].map((m) => Number(m[1].replace('\u2212', '-')));
  assert.ok(pcts.length >= 1);
  assert.ok(pcts.every((p) => p < 0), 'ningún estado que sube en «baja»');
});

test('2.1 el ranking por volumen advierte las bases pequeñas', async () => {
  const t = await pide('ranking de estados para hepatitis A');
  assert.match(t, /base muy pequeña, el salto puede ser ruido/);
});

test('2.1 en los originales: «¿en qué estado sube más rápido el dengue?» y «¿dónde baja más?» ordenan por cambio porcentual', async () => {
  const lista = (t) => [...t.split('\n').filter((l) => l.startsWith('- ')).join('\n').matchAll(/\(([+−][\d,]+) %\)/g)].map((m) => Number(m[1].replace('−', '-').replace(/,/g, '')));
  const sube = await pide('¿en qué estado sube más rápido el dengue?');
  assert.match(sube.split('\n')[0], /^\*\*Dengue, ambos sexos: sube más rápido en [A-ZÁÉÍÓÚ]/);
  const ps = lista(sube);
  assert.ok(ps.length >= 2 && ps.every((p) => p > 0));
  for (let i = 1; i < ps.length; i++) assert.ok(ps[i] <= ps[i - 1]);
  const baja = await pide('¿dónde baja más el dengue?');
  assert.match(baja.split('\n')[0], /^\*\*Dengue, ambos sexos: baja más rápido en /);
  assert.ok(lista(baja).every((p) => p < 0));
  assert.match(await pide('¿en qué estado sube más rápido la depresión?'), /^\*\*Depresión, ambos sexos: sube más rápido en /);
  assert.match(await pide('¿dónde sube más el alzheimer en hombres?'), /^\*\*Alzheimer, hombres:\*\* no lo puedo decir/);
  // Boletín 48, p. 70 del PDF (cuadro 17): en Nuevo León el acumulado de mujeres pasa de 47 a 82, así que ya hay un estado comparable.
  assert.match(await pide('¿dónde sube más el alzheimer en mujeres?'), /^\*\*Alzheimer, mujeres:\*\* ningún estado con casos suficientes sube/);
  assert.match(await pide('¿qué estados tendrán más casos de dengue el próximo mes?'), /^\*\*Estados con más casos de dengue esperados/, 'el ranking por volumen sigue');
});
