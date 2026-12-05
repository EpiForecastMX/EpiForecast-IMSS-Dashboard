/**
 * Créditos en el EpiBot (mesa del 4-dic-2026): el espejo CREDITOS de rutas_fijas.js coincide con la fuente única
 * assets/site/creditos.json, y las preguntas por el equipo o por patrocinio llegan a la respuesta de créditos con el
 * deslinde (proyecto académico independiente; las instituciones son afiliaciones personales).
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
const { CREDITOS, DESLINDE_CREDITOS, PROFESORES, REGISTRO_INDAUTOR } = await import('../js/rutas_fijas.js');
const kb = await import('../js/kb.js');
await kb.loadKnowledge();
const fuente = JSON.parse(readFileSync(new URL('assets/site/creditos.json', raiz), 'utf-8'));

test('el espejo CREDITOS coincide con assets/site/creditos.json (grupos, orden, nombres, grados, roles y afiliaciones)', () => {
  const es = (v) => (typeof v === 'string' ? v : v.es);
  const esperado = fuente.grupos.map((g) => ({
    titulo: es(g.titulo),
    personas: g.personas.map((p) => ({ nombre: p.nombre, grado: p.grado, rol: es(p.rol), afiliacion: es(p.afiliacion) })),
  }));
  assert.deepEqual(JSON.parse(JSON.stringify(CREDITOS)), esperado);
  assert.equal(DESLINDE_CREDITOS, fuente.deslinde.es);
});

test('Ruth figura con su afiliación de sistemas de salud y Magali está en el directorio de asesoras', () => {
  const ruth = PROFESORES.find((p) => /Ruth/.test(p.nombre));
  assert.ok(ruth && !/IMSS|Instituto Mexicano del Seguro Social/.test(JSON.stringify(ruth)), JSON.stringify(ruth));
  assert.ok(PROFESORES.some((p) => /Magali Cuadra/.test(p.nombre)));
});

for (const q of ['quienes hacen epiforecast', 'creditos del proyecto', 'quien te creo']) {
  test(`«${q}» responde con los créditos y el deslinde`, async () => {
    const r = await kb.answer(q);
    const t = typeof r === 'string' ? r : r?.text ?? JSON.stringify(r);
    assert.match(t, /Equipo de EpiForecast-MX: créditos/);
    assert.match(t, /proyecto académico independiente/);
    assert.ok(t.indexOf('Javier Rebull') < t.indexOf('Ruth Pérez-Hernández'), 'Ruth al final');
    assert.match(t, /creditos\.html/);
  });
}

for (const q of ['el imss patrocina el proyecto', 'quien financia epiforecast', 'es un proyecto del imss']) {
  test(`«${q}» aclara que ninguna institución patrocina`, async () => {
    const r = await kb.answer(q);
    const t = typeof r === 'string' ? r : r?.text ?? JSON.stringify(r);
    assert.match(t, /no implican patrocinio ni aval institucional/);
    assert.doesNotMatch(t, /patrocinad[oa] por el IMSS|proyecto del IMSS\b(?! ni)/);
  });
}

test('el espejo REGISTRO_INDAUTOR coincide con el registro de assets/site/creditos.json', () => {
  const r = fuente.registro;
  assert.deepEqual(JSON.parse(JSON.stringify(REGISTRO_INDAUTOR)), { numero: r.numero, obra: r.obra, fecha: r.fecha.es, rama: r.rama.es, autores: r.autores });
});

for (const q of ['esta registrado en indautor', 'tiene derechos de autor epiforecast', 'cual es el numero de registro de la obra']) {
  test(`«${q}» responde con el registro del INDAUTOR`, async () => {
    const r = await kb.answer(q);
    const t = typeof r === 'string' ? r : r?.text ?? JSON.stringify(r);
    assert.match(t, /03-2026-101911124400-01/);
    assert.match(t, /creditos\.html#registro/);
    assert.match(t, /inteligencia epidemiológica predictiva para salud pública/);
  });
}
