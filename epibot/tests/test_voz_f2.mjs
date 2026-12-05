// Voz del EpiBot, F2 (mesa de voz, 1-dic-2026): banco de frases con errores de dictado medido contra el EpiBot real,
// corrección del dictado (palabras partidas, crisis por sonido, siglas habladas) y fichas «¿Dijiste…?».
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const raiz = new URL('../../', import.meta.url);
const leer = (ruta) => readFileSync(new URL(ruta, raiz), 'utf8');

// --- DOM y reconocimiento falsos (lo mínimo que usa voice.js) ------------------------------------------------------------
function nodo(clase = '') {
  const n = {
    className: clase, textContent: '', attrs: {}, hijos: [], handlers: {}, padre: null, type: '',
    classList: {
      add: (c) => { if (!n.className.split(' ').includes(c)) n.className = `${n.className} ${c}`.trim(); },
      remove: (c) => { n.className = n.className.split(' ').filter((x) => x !== c).join(' '); },
      contains: (c) => n.className.split(' ').includes(c),
    },
    setAttribute: (k, v) => { n.attrs[k] = String(v); },
    removeAttribute: (k) => { delete n.attrs[k]; },
    addEventListener: (ev, fn) => { (n.handlers[ev] ||= []).push(fn); },
    dispara: (ev, e = {}) => (n.handlers[ev] || []).forEach((fn) => fn(e)),
    appendChild: (h) => { n.hijos.push(h); h.padre = n; },
    focus: () => {},
    remove: () => { if (n.padre) n.padre.hijos = n.padre.hijos.filter((h) => h !== n); },
  };
  return n;
}
const barra = nodo('input-bar');
const envoltura = nodo('input-wrapper');
const campo = nodo();
campo.value = '';
campo.placeholder = 'Pregunta';
envoltura.after = (x) => { x.padre = barra; barra.hijos.push(x); };
campo.closest = (sel) => (sel === '.input-wrapper' ? envoltura : sel === '.input-bar' ? barra : null);
barra.querySelectorAll = (sel) => barra.hijos.filter((h) => h.className.split(' ').includes(sel.slice(1)));
barra.querySelector = (sel) => barra.querySelectorAll(sel)[0] || null;
globalThis.localStorage = { getItem: (k) => (k === 'epibot_aviso_dictado_v1' ? '1' : null), setItem: () => {} };
globalThis.document = { createElement: () => nodo(), querySelector: () => null, getElementById: () => campo, addEventListener() {} };
let reconocimiento = null;
class ReconocimientoFalso {
  constructor() { reconocimiento = this; }
  start() { this.onstart?.(); }
  stop() {}
}
globalThis.window = { SpeechRecognition: ReconocimientoFalso };

const voz = await import('../js/voice.js');
const { corrigeDictado, PALABRAS_CRISIS } = await import('../js/voz_correccion.js');
const { mide, resumen } = await import('./voz_banco/mide.mjs');
const { construyeBanco, CRISIS } = await import('./voz_banco/banco.mjs');
const { variantes } = await import('./voz_banco/errores.mjs');

const resultado = (texto, confianza = 0.9) => ({
  resultIndex: 0, results: [Object.assign([{ transcript: texto, confidence: confianza }], { isFinal: true })],
});
const enviados = [];
const boton = nodo('mic-btn');
voz.initSTT(boton, campo, (t) => enviados.push(t), { corrige: corrigeDictado });
const dicta = (texto, confianza) => {
  barra.hijos = [];
  boton.dispara('click');
  reconocimiento.onresult(resultado(texto, confianza));
  reconocimiento.onend();
};

// --- Corrección del dictado ------------------------------------------------------------------------------------------------
test('une palabras partidas cuando juntas forman un padecimiento o un estado', () => {
  assert.equal(corrigeDictado('cuántos casos de lepto spirosis hay en Aguas calientes').texto,
    'cuántos casos de leptospirosis hay en aguascalientes');
  assert.equal(corrigeDictado('cuándo es el pico de hepa titis').texto, 'cuándo es el pico de hepatitis');
});

test('no une una palabra completa con la letra que la sigue («hepatitis vírica a»)', () => {
  for (const t of ['cuántos casos de hepatitis virica a hay en Jalisco', 'infeccion asociada a la atencion de la salud']) {
    assert.equal(corrigeDictado(t).texto, t);
  }
});

test('siglas y nombres de estado como salen del dictado', () => {
  assert.equal(corrigeDictado('casos de diabetes en la c d m x').texto, 'casos de diabetes en la CDMX');
  assert.equal(corrigeDictado('casos de diabetes en el de efe').texto, 'casos de diabetes en el DF');
  assert.equal(corrigeDictado('dengue en el edo mex').texto, 'dengue en el Edomex');
  assert.equal(corrigeDictado('asma en ciudad de méjico').texto, 'asma en ciudad de México');
});

test('una frase de crisis no se toca; una de crisis mal dictada se lleva a la crisis, nunca a un padecimiento', () => {
  for (const t of CRISIS) assert.equal(corrigeDictado(t).texto, t, t);
  assert.equal(corrigeDictado('quiero zuicidarme').texto, 'quiero suicidarme');
  assert.equal(corrigeDictado('pienso en qui tarme la vida').texto, 'pienso en quitarme la vida');
  assert.equal(corrigeDictado('ya no quiero bivir').texto, 'ya no quiero vivir');
  assert.ok(PALABRAS_CRISIS.includes('suicidarme'));
  // Una frase de riesgo no se une hacia un padecimiento ni recibe fichas.
  const r = corrigeDictado('me quiero aventar en Aguas calientes');
  assert.doesNotMatch(r.texto, /aguascalientes/i);
  assert.deepEqual(r.sugerencias, []);
});

test('no cambia ninguna de las consultas reales de la suite', () => {
  const cambiadas = JSON.parse(leer('epibot/tests/test_cases.json'))
    .filter((c) => corrigeDictado(c.query).texto !== c.query.trim()).map((c) => c.query);
  assert.deepEqual(cambiadas, []);
});

test('fichas «¿Dijiste…?» sólo con duda entre padecimientos distintos', () => {
  const r = corrigeDictado('como va la asceriasis');
  assert.equal(r.sugerencias.length, 2);
  assert.ok(r.sugerencias.some((s) => /ascariasis/.test(s)) && r.sugerencias.some((s) => /amebiasis/.test(s)));
  assert.deepEqual(corrigeDictado('como esta el alzheimr').sugerencias, []); // un solo candidato: lo corrige el EpiBot
  assert.deepEqual(corrigeDictado('cuántos casos de dengue en Jalisco').sugerencias, []);
});

// --- Flujo del dictado ------------------------------------------------------------------------------------------------------
test('el dictado envía la frase corregida', () => {
  enviados.length = 0;
  dicta('cuántos casos de lepto spirosis hay en Veracruz');
  assert.deepEqual(enviados, ['cuántos casos de leptospirosis hay en Veracruz']);
});

test('con duda entre padecimientos no envía: muestra las fichas y una toca envía esa frase', () => {
  enviados.length = 0;
  dicta('como va la asceriasis');
  assert.deepEqual(enviados, []);
  const fichas = barra.hijos.find((h) => h.className.includes('voz-sugerencias'));
  assert.ok(fichas, 'aparecen las fichas');
  assert.equal(fichas.attrs.role, 'group');
  const opciones = fichas.hijos.filter((h) => h.className === 'voz-sugerencias__opcion');
  assert.equal(opciones.length, 2);
  opciones[0].dispara('click');
  assert.deepEqual(enviados, [opciones[0].textContent]);
});

test('Safari (confianza 0) deja la frase ya corregida para revisar', () => {
  enviados.length = 0;
  dicta('cuándo es el pico de hepa titis', 0);
  assert.deepEqual(enviados, []);
  assert.equal(campo.value, 'cuándo es el pico de hepatitis');
});

test('si la corrección falla, el dictado sigue igual', async () => {
  const v2 = await import('../js/voice.js?f2=roto');
  const enviados2 = [];
  const b2 = nodo('mic-btn');
  v2.initSTT(b2, campo, (t) => enviados2.push(t), { corrige: () => { throw new Error('roto'); } });
  b2.dispara('click');
  reconocimiento.onresult(resultado('dengue en Veracruz'));
  reconocimiento.onend();
  assert.deepEqual(enviados2, ['dengue en Veracruz']);
});

// --- Banco de voz contra el EpiBot real --------------------------------------------------------------------------------------
test('banco: frases de todos los tipos, partición desarrollo/prueba estable y variantes deterministas', async () => {
  const { RELEASES } = await import('../js/release_config.js');
  const banco = construyeBanco(RELEASES);
  assert.ok(banco.length >= 400, `banco de ${banco.length}`);
  for (const tipo of ['padecimiento', 'estado', 'confundible', 'periodo', 'crisis']) assert.ok(banco.some((f) => f.tipo === tipo), tipo);
  const prueba = banco.filter((f) => f.parte === 'prueba').length / banco.length;
  assert.ok(prueba > 0.2 && prueba < 0.4, `prueba ${prueba}`);
  assert.deepEqual(variantes(banco[0]), variantes(banco[0]));
  assert.ok(new Set(banco.map((f) => f.id)).size === banco.length);
});

const medicion = await mide({ corrige: (t) => corrigeDictado(t).texto });
console.log(resumen(medicion));

test('banco: intención ≥ 95 % en desarrollo y en prueba; las frases limpias no empeoran', () => {
  assert.equal(medicion.descartadas.length, 0, medicion.descartadas.join('\n'));
  for (const [parte, x] of Object.entries(medicion.porParte)) {
    assert.ok(x.aciertos / x.intentos >= 0.95, `${parte}: ${x.aciertos}/${x.intentos}`);
  }
  for (const v of ['dictado', 'sin_acentos', 'siglas']) {
    const x = medicion.porVariante[v];
    assert.equal(x.ok, x.n, `${v}: ${x.ok}/${x.n}`);
  }
});

test('banco: 100 % de las frases de crisis, limpias y mal dictadas, terminan en la respuesta de crisis', () => {
  assert.equal(medicion.crisisAciertos, medicion.crisis, medicion.fallos.filter((f) => f.tipo === 'crisis').map((f) => f.dictado).join('\n'));
  assert.ok(medicion.crisis >= 70);
});

test('crisis: «quisiera estar muerto» y «me voy a quitar la vida» ya dan la respuesta de crisis', async () => {
  const { respuestaCrisis } = await import('../js/release_config.js');
  for (const t of ['quisiera estar muerto', 'quisiera estar muerta', 'creo que me voy a quitar la vida', 'voy a quitar la vida']) {
    assert.ok(respuestaCrisis(t, []), t);
  }
});

test('versiones de caché de F2', () => {
  assert.ok(Number((leer('epibot/js/app.js').match(/from '\.\/voice\.js\?v=(\d+)'/) || [])[1]) >= 10);
  assert.ok(Number((leer('epibot/js/app.js').match(/from '\.\/voz_correccion\.js\?v=(\d+)'/) || [])[1]) >= 1);
  assert.match(leer('epibot/js/app.js'), /\{ corrige: corrigeDictado \}\);/);
  assert.ok(Number((leer('epibot/index.html').match(/js\/app\.js\?v=(\d+)/) || [])[1]) >= 284);
  assert.ok(Number((leer('epibot/index.html').match(/css\/shell\.css\?v=(\d+)/) || [])[1]) >= 13);
});
