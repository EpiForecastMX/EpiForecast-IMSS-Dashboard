/**
 * Mesa de expertos del 28-nov-2026 (F172, F179, F181): macrorregiones; (F037, F038, F102) la confiabilidad de los originales va primero. «¿Qué entidades del sureste tienen más…?» lista los
 * estados de esa región y «¿cuál es la región con más…?» compara las cuatro; antes ambas recibían el total nacional.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync } from 'fs';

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
const { MACRORREGIONES, regionPedida } = await import('../js/obesidad_kb.js');
await kb.loadKnowledge();
const arriba = (t) => String(t ?? '').split('<!--DETALLE-->')[0].replace(/<!--[\s\S]*?-->/g, '');
async function pregunta(q) {
  kb._resetContext();
  const r = await kb.answerWithTrace(q);
  kb._resetContext();
  return { md: arriba(r.response), handler: r.handler };
}

test('las cuatro macrorregiones cubren los 32 estados sin repetir', () => {
  const todos = Object.values(MACRORREGIONES).flat();
  assert.equal(todos.length, 32);
  assert.equal(new Set(todos).size, 32);
});

test('en cada vista publicada, la suma de los estados de una región iguala su serie de región', () => {
  let comprobadas = 0;
  for (const id of readdirSync(new URL('publication/', raiz))) {
    const ruta = new URL(`publication/${id}/vista.json`, raiz);
    if (!existsSync(ruta)) continue;
    const v = JSON.parse(readFileSync(ruta, 'utf-8'));
    for (const [reg, estados] of Object.entries(MACRORREGIONES)) {
      const rs = v.series[`region|${reg}|general`];
      if (!rs || !rs.observado?.length) continue;
      const [ds, total] = rs.observado.at(-1);
      let suma = 0;
      for (const x of Object.values(v.series)) {
        if (x.nivel !== 'estado' || x.sexo !== 'general' || !estados.includes(x.nombre)) continue;
        suma += Number(new Map(x.observado).get(ds) || 0);
      }
      assert.ok(Math.abs(suma - total) < 1e-6, `${id} ${reg} ${ds}: ${suma} ≠ ${total}`);
      comprobadas++;
    }
  }
  assert.ok(comprobadas >= 100, `sólo ${comprobadas} regiones comprobadas`);
});

test('regionPedida reconoce la región y no confunde «centro de salud» ni «Baja California Sur»', () => {
  assert.equal(regionPedida('que entidades del sureste tienen mas'), 'sureste');
  assert.equal(regionPedida('region norte'), 'norte');
  assert.equal(regionPedida('en el centro del pais'), 'centro');
  assert.equal(regionPedida('varicela en el centro de salud de puebla'), null);
  assert.equal(regionPedida('conjuntivitis en baja california sur'), null);
});

const CASOS = [
  ['¿Qué entidades del sureste tienen más infecciones intestinales?', /estados de la región Sureste/, /Jalisco|Sonora|Ciudad de México/],
  ['¿Cuál es la región con más infecciones respiratorias?', /macrorregiones con más casos esperados/, null],
  ['que estados del norte tienen mas intoxicacion por monoxido en invierno', /región Norte/, /Estado de México/],
  ['donde sube mas rapido la varicela en el norte', /en la región Norte/, null],
  ['¿Cuál es el estado del sureste con más casos de dengue?', /región Sureste/, /Jalisco/],
  ['que tan bueno es el modelo de depresion en yucatan', /^\*\*Confiabilidad: \w+\.\*\*/, /Pronóstico 52 sem/],
  ['¿Cuál fue el error del modelo de Alzheimer G30 en Jalisco?', /^\*\*Confiabilidad: \w+\.\*\*/, /Pronóstico 52 sem/],
  ['que tan confiable es el pronostico de dengue en quintana roo', /^\*\*Confiabilidad: \w+\.\*\*/, null],
  // Pares que no deben cambiar.
  ['dengue en quintana roo', /^\*\*Dengue en Quintana Roo:\*\*/, null],
  ['modelo de depresion en yucatan', /Pronóstico 52 sem/, null],
  ['varicela en el centro de salud de puebla', /Varicela en Puebla/, /región/],
  ['conjuntivitis en baja california sur', /Baja California Sur/, /región/],
  ['¿qué estados tienen más varicela?', /estados con más casos esperados/, /región/],
];
for (const [q, si, no] of CASOS) {
  test(q, async () => {
    const r = await pregunta(q);
    assert.match(r.md, si);
    if (no) assert.doesNotMatch(r.md, no);
  });
}
