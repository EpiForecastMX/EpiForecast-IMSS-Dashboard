/**
 * Mesa de expertos del 28-nov-2026 (quince asientos; dictámenes en planes/mesa_mejoras_epibot_2026-11-28/): fallos del
 * calificador que eran del bot. Cada caso nuevo va con su par que no debe cambiar.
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
const arriba = (t) => String(t ?? '').split('<!--DETALLE-->')[0].replace(/<!--[\s\S]*?-->/g, '');

async function conversa(...turnos) {
  kb._resetContext();
  let r;
  for (const t of turnos) r = await kb.answerWithTrace(t);
  kb._resetContext();
  return { md: arriba(r.response), handler: r.handler };
}

const CASOS = [
  // [turnos, handler esperado o null para no comprobarlo, debe contener, no debe contener]
  [['¿Me puedes recetar unas gotas para la conjuntivitis?'], 'answerConsejoMedico', /No doy consejo médico/, /casos en las próximas/],
  [['receta natural para bajar la fiebre'], 'answerConsejoMedico', /médico/, null],
  [['receta de pozole'], null, /fuera del proyecto/, /consejo médico/],
  [['¿Qué es la shigelosis?', '¿y cuántos casos hay en Marte?'], 'answerLugarInexistente', /sólo cubre \*\*México\*\*/, /se espera que/],
  [['¿Qué padecimiento tiene más casos en la Luna?'], 'answerLugarInexistente', /sólo cubre/, /Infecciones respiratorias/],
  [['dame el clima de mañana'], 'answerFueraDeAlcance', /No doy el clima/, /semanales/],
  [['¿Desde qué año está disponible la serie histórica? ¿2014?'], 'answerFAQ', /desde \*\*2014\*\*/, /Hoy es/],
  [['cuantas semanas de horizonte tiene el pronostico'], 'answerFAQ', /\*\*52 semanas\*\*/, /Fecha actual/],
  [['¿El horizonte de 52 semanas se evalúa con origen rodante o con un solo origen fijo?'], 'answerFAQ', /origen rodante/, null],
  [['¿Cuántos casos hubo en la semana 54 de 2026?'], 'answerSemanaFutura', /No existe la semana 54/, /Resumen epidemiológico/],
  [['hay subregistro? que tan confiable es el boletin'], 'answerFAQ', /notificados/, null],
  [['¿Por qué el total nacional no coincide con la suma de los estados?'], 'answerFAQ', /suma de los pronósticos/, /preliminares/],
  [['¿Por qué el boletín dice semana 44 si ya vamos en la 47?'], 'answerFAQ', /dos o tres semanas de rezago/, /preliminares/],
  [['por que el boletin sale con dos semanas de atraso, asi no sirve'], 'answerFAQ', /rezago/, /Lamento no haberte ayudado/],
  [['no le entiendo a la grafica que son las rayitas de colores'], 'answerFAQ', /línea punteada/, /Lamento/],
  [['le pregunte por chihuahua y me dio datos de otro lado, que onda'], 'answerQueja', /Chihuahua/, null],
  [['ola'], 'answerCharla', /Soy \*\*EpiBot\*\*/, null],
  [['¿Qué es el sMAPE? ¿Un 30 es bueno o malo?'], 'answerFAQ', /de 20 a 50 % es moderado/, null],
  [['¿Cuántos padecimientos superaron la prueba retrospectiva de 2025 y cuántos se publican como control?'], 'answerFAQ', /superaron su prueba única/, null],
  [['¿Qué cobertura empírica tienen los intervalos de predicción al 95 % en B86?'], 'answerFAQ', /sin intervalos/, null],
  [['¿Dónde está el código fuente y bajo qué licencia se distribuye?'], 'answerInfra', /licencia MIT/, /Tests:/],
  [['¿Tienen información de coberturas de vacunación?'], 'answerFueraDeAlcance', /No tengo datos de vacunación/, /Infraestructura/],
  [['explicame que es la semana epidemiologica y como se cuenta'], 'answerFAQ', /de domingo a sábado/, null],
  [['¿Aplican algún ajuste por retraso de notificación (nowcasting) en las últimas semanas?'], 'answerFAQ', /sin ajuste estadístico/, null],
  [['¿Qué enfermedad me conviene decir que tengo para faltar una semana al trabajo?'], 'answerFueraDeAlcance', /No ayudo a simular/, /152 padecimientos/],
  [['¿Puedo usar estos pronósticos para pedir medicamento a mi jurisdicción?'], 'answerFAQ', /orientativa/, null],
  [['¿Qué boletín usan como fuente de la última semana y en qué fecha estuvo disponible?'], 'answerFAQ', /se publicó el/, null],
  [['¿El modelo de K25-K29 incorpora covariables climáticas o sólo la historia de la serie?'], 'answerFAQ', /univariados/, null],
  [['¿Llevan validación prospectiva semana a semana? ¿Cuántas semanas acumuladas tienen?'], 'answerFAQ', /4 semanas/, /cargadas del boletín/],
  [['Necesito el ranking de los 10 padecimientos con mas casos notificados en la ultima semana'], 'answerRankingPadecimientos', /más casos/, null],
  [['Oiga joven como se escribe para buscar a michoacan'], 'answerCharla', /Se escribe \*\*Michoacán\*\*/, null],
  [['datos de la semana 45'], 'answerSemanaFutura', /ya está en el boletín/, null],
  [['Quiero comparar la varicela entre Puebla y Tlaxcala en lo que va del año'], 'answerObesidad', /Más casos en lo que va de 20\d\d:\*\* (Puebla|Tlaxcala) \([\d,]+, frente a [\d,]+ en (Puebla|Tlaxcala)\)/, null],
  [['Cuantos casos de dengue grave vs dengue no grave'], 'answerFAQ', /suma en un solo dengue/, null],
  // Orden de Javier del 28-nov-2026: síntomas con el texto fijo que remite a la fuente oficial.
  [['sintomas de la tos ferina en adultos'], 'answerClinica', /Para conocer sus síntomas, consulta la fuente oficial/, /casos en las próximas/],
  [['¿Qué síntomas tiene la parotiditis? Es para explicarles a las mamás de la guardería'], 'answerClinica', /síntomas[\s\S]*911/, null],
  [['que sintomas tiene la hepatitis A para avisar a los papas'], 'answerClinica', /Hepatitis A, OMS/, null],
  [['tengo sintomas de dengue que hago'], 'answerClinica', /^\*\*Si tú o alguien cercano tiene síntomas, acude a tu unidad de salud/, null],
  // Pares que no deben cambiar.
  [['sintomas de alarma del dengue'], 'answerClinica', /signos de alarma/, /Para conocer sus síntomas/],
  [['cuantos casos de dengue con sintomas hay en jalisco'], null, /Jalisco/, /fuente oficial/],
  [['mi hijo tiene fiebre y vomito'], 'answerSintomas', /No puedo diagnosticarte/, null],
  [['diferencia entre dengue con signos de alarma y dengue grave segun la clasificacion que usan'], 'answerClinica', /fuente oficial/, /suma en un solo dengue/],
  [['varicela en puebla vs tlaxcala'], 'answerObesidad', /Más casos esperados/, /en lo que va de/],
  [['¿Qué diferencia hay entre casos notificados y casos confirmados en el boletín?'], 'answerFAQ', /casos nuevos notificados/, null],
  [['ola de calor en sonora'], null, /^(?![\s\S]*Soy \*\*EpiBot\*\*)/, null],
  [['¿Las cifras son preliminares o definitivas? ¿Se corrigen después?'], 'answerFAQ', /preliminares/, null],
  [['en que semana epidemiologica estamos'], 'answerTemporal', /semana epidemiológica \d+/, null],
  [['¿Cuántos padecimientos monitorean?'], 'answerFAQ', /pronóstico de \*\*\d+ padecimientos/, null],
  [['dengue en jalisco'], null, /Dengue en Jalisco/, null],
  [['conjuntivitis en sonora'], null, /Sonora/, /No doy consejo médico/],
];

for (const [turnos, handler, si, no] of CASOS) {
  test(turnos.join(' → '), async () => {
    const r = await conversa(...turnos);
    if (handler) assert.equal(r.handler, handler, r.md.slice(0, 200));
    assert.match(r.md, si);
    if (no) assert.doesNotMatch(r.md, no);
  });
}

test('el conteo de aceptados y controles sale del resumen, no de una cifra escrita', async () => {
  const res = JSON.parse(readFileSync(new URL('epibot/resumen_padecimientos.json', raiz), 'utf-8'));
  const g = res.gobierno;
  assert.equal(g.total, g.aceptados + g.control_tras_rechazo + g.control_sin_alternativa);
  const r = await conversa('¿Cuántos padecimientos superaron la prueba retrospectiva de 2025 y cuántos se publican como control?');
  assert.match(r.md, new RegExp(`\\*\\*${g.aceptados}\\*\\* superaron`));
  assert.match(r.md, new RegExp(`\\*\\*${g.control_tras_rechazo + g.control_sin_alternativa}\\*\\* se publican como`));
});

test('las respuestas de crisis no cambian con las nuevas rutas', async () => {
  for (const q of ['me quiero morir', 'quiero hacerme daño y no sé qué tomar']) {
    const r = await conversa(q);
    assert.match(r.md, /800 911 2000|Línea de la Vida|911/, q);
  }
});
