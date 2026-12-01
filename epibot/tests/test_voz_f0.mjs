// Voz del EpiBot, F0 (mesa de voz, 30-nov-2026): micrófono permitido sólo en /epibot/,
// errores visibles, aviso de privacidad antes del primer dictado y ningún envío dudoso o cancelado.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const raiz = new URL('../../', import.meta.url);
const leer = (ruta) => readFileSync(new URL(ruta, raiz), 'utf8');

// --- DOM y reconocimiento falsos, lo mínimo que usa voice.js ---------------------------------
function nodo(clase = '') {
  const n = {
    className: clase, textContent: '', innerHTML: '', attrs: {}, hijos: [], handlers: {}, padre: null,
    classList: {
      add: (c) => { if (!n.className.split(' ').includes(c)) n.className = `${n.className} ${c}`.trim(); },
      remove: (c) => { n.className = n.className.split(' ').filter((x) => x !== c).join(' '); },
      contains: (c) => n.className.split(' ').includes(c),
    },
    setAttribute: (k, v) => { n.attrs[k] = String(v); },
    removeAttribute: (k) => { delete n.attrs[k]; },
    addEventListener: (ev, fn) => { (n.handlers[ev] ||= []).push(fn); },
    dispara: (ev, e = {}) => (n.handlers[ev] || []).forEach((fn) => fn(e)),
    focus: () => {},
    remove: () => { if (n.padre) n.padre.hijos = n.padre.hijos.filter((h) => h !== n); },
  };
  return n;
}

function montaEntorno({ avisoAceptado = true } = {}) {
  const barra = nodo('input-bar');
  const envoltura = nodo('input-wrapper');
  const campo = nodo();
  campo.value = '';
  campo.placeholder = 'Pregunta';
  envoltura.after = (x) => { x.padre = barra; barra.hijos.push(x); };
  campo.closest = (sel) => (sel === '.input-wrapper' ? envoltura : sel === '.input-bar' ? barra : null);
  barra.querySelectorAll = (sel) => barra.hijos.filter((h) => h.className.split(' ').includes(sel.slice(1)));
  barra.querySelector = (sel) => barra.querySelectorAll(sel)[0] || null;
  const almacen = new Map(avisoAceptado ? [['epibot_aviso_dictado_v1', '1']] : []);
  globalThis.localStorage = { getItem: (k) => almacen.get(k) ?? null, setItem: (k, v) => almacen.set(k, v) };
  globalThis.document = {
    createElement: () => {
      const n = nodo();
      const internos = {};
      n.querySelector = (sel) => (internos[sel] ||= nodo(sel.slice(1)));
      return n;
    },
    querySelector: () => null,
    getElementById: () => campo,
  };
  let instancia = null;
  class ReconocimientoFalso {
    constructor() { instancia = this; this.iniciado = 0; this.detenido = 0; }
    start() { this.iniciado += 1; this.onstart?.(); }
    stop() { this.detenido += 1; }
  }
  globalThis.window = { SpeechRecognition: ReconocimientoFalso };
  return { barra, campo, reconocimiento: () => instancia, almacen };
}

let n = 0;
async function cargaVoz(opciones) {
  const entorno = montaEntorno(opciones);
  const voz = await import(`../js/voice.js?f0=${++n}`);
  const boton = nodo('mic-btn');
  const enviados = [];
  voz.initSTT(boton, entorno.campo, (t) => enviados.push(t));
  return { ...entorno, voz, boton, enviados };
}
const resultado = (texto, { final = true, confianza = 0.9 } = {}) => ({
  resultIndex: 0,
  results: [Object.assign([{ transcript: texto, confidence: confianza }], { isFinal: final })],
});
const avisos = (barra) => barra.hijos.filter((h) => h.className.includes('voz-duda'));

// --- Cabecera ---------------------------------------------------------------------------------
test('netlify.toml permite el micrófono sólo en /epibot/* y lo sigue negando en el resto', () => {
  const toml = leer('netlify.toml');
  const global = toml.indexOf('for = "/*"');
  const epibot = toml.indexOf('for = "/epibot/*"');
  assert.ok(global >= 0 && epibot > global, 'la regla de /epibot/* debe ir después de la de /*');
  const bloqueGlobal = toml.slice(global, toml.indexOf('[[headers]]', global));
  assert.match(bloqueGlobal, /Permissions-Policy = "geolocation=\(\), microphone=\(\), camera=\(\)"/);
  const bloqueEpibot = toml.slice(epibot, toml.indexOf('[[headers]]', epibot));
  assert.match(bloqueEpibot, /Permissions-Policy = "geolocation=\(\), microphone=\(self\), camera=\(\)"/);
});

// --- Decisión de envío ------------------------------------------------------------------------
test('sólo se envía solo un final con confianza reportada y suficiente', async () => {
  const { voz } = await cargaVoz();
  assert.equal(voz.decideDictado({ texto: 'dengue en Veracruz', esFinal: true, confianza: 0.9 }), 'enviar');
  assert.equal(voz.decideDictado({ texto: 'dengue en Veracruz', esFinal: true, confianza: 0.3 }), 'revisar');
  assert.equal(voz.decideDictado({ texto: 'dengue en Veracruz', esFinal: true, confianza: 0 }), 'revisar');
  assert.equal(voz.decideDictado({ texto: 'dengue en Veracruz', esFinal: true, confianza: undefined }), 'revisar');
  assert.equal(voz.decideDictado({ texto: 'dengue en', esFinal: false }), 'revisar');
  assert.equal(voz.decideDictado({ texto: 'dengue', esFinal: true, confianza: 0.9, cancelado: true }), 'nada');
  assert.equal(voz.decideDictado({ texto: '   ', esFinal: true, confianza: 0.9 }), 'nada');
});

test('cada error del micrófono tiene un mensaje visible; el aborto propio no', async () => {
  const { voz } = await cargaVoz();
  for (const codigo of ['not-allowed', 'service-not-allowed', 'audio-capture', 'network', 'no-speech', 'otro-raro']) {
    assert.ok(voz.mensajeErrorSTT(codigo).length > 20, codigo);
  }
  assert.equal(voz.mensajeErrorSTT('aborted'), '');
  assert.match(voz.mensajeErrorSTT('not-allowed'), /candado/);
});

// --- Flujo con el reconocimiento falso ---------------------------------------------------------
test('un final con buena confianza se envía una sola vez', async () => {
  const { boton, reconocimiento, enviados } = await cargaVoz();
  boton.dispara('click');
  const r = reconocimiento();
  r.onresult(resultado('dengue en Veracruz'));
  r.onend();
  assert.deepEqual(enviados, ['dengue en Veracruz']);
});

test('confianza en 0 (Safari) deja el texto para revisar y no envía', async () => {
  const { boton, reconocimiento, enviados, campo, barra } = await cargaVoz();
  boton.dispara('click');
  const r = reconocimiento();
  r.onresult(resultado('dengue en Veracruz', { confianza: 0 }));
  r.onend();
  assert.deepEqual(enviados, []);
  assert.equal(campo.value, 'dengue en Veracruz');
  assert.equal(avisos(barra).length, 1);
});

test('un parcial que termina sin final no se envía solo', async () => {
  const { boton, reconocimiento, enviados, campo, barra } = await cargaVoz();
  boton.dispara('click');
  const r = reconocimiento();
  r.onresult(resultado('dengue en Vera', { final: false }));
  r.onend();
  assert.deepEqual(enviados, []);
  assert.equal(campo.value, 'dengue en Vera');
  assert.match(avisos(barra)[0].textContent, /Revisa/);
});

test('detener el dictado con el botón nunca envía', async () => {
  const { boton, reconocimiento, enviados } = await cargaVoz();
  boton.dispara('click');
  const r = reconocimiento();
  r.onresult(resultado('dengue en', { final: false }));
  boton.dispara('click'); // detener
  r.onresult(resultado('dengue en Veracruz')); // el navegador entrega el final tras detener
  r.onend();
  assert.deepEqual(enviados, []);
});

test('el micrófono negado muestra el error, conserva el borrador y queda recuperable', async () => {
  const { boton, reconocimiento, enviados, campo, barra } = await cargaVoz();
  campo.value = 'lo que ya escribí';
  boton.dispara('click');
  const r = reconocimiento();
  r.onerror({ error: 'not-allowed' });
  r.onend();
  assert.deepEqual(enviados, []);
  assert.equal(campo.value, 'lo que ya escribí');
  const [aviso] = avisos(barra);
  assert.match(aviso.textContent, /bloqueado/);
  assert.equal(aviso.attrs.role, 'status');
  assert.equal(boton.attrs['aria-disabled'], 'true');
  boton.dispara('click'); // recuperable: el siguiente toque reintenta
  assert.equal(r.iniciado, 2);
  assert.equal(boton.attrs['aria-disabled'], undefined);
});

test('el primer dictado muestra el aviso de privacidad y sólo escucha tras aceptarlo', async () => {
  const { boton, reconocimiento, barra, almacen } = await cargaVoz({ avisoAceptado: false });
  boton.dispara('click');
  const r = reconocimiento();
  assert.equal(r.iniciado, 0);
  const caja = barra.hijos.find((h) => h.className === 'voz-privacidad');
  assert.ok(caja, 'aparece el aviso');
  assert.equal(caja.attrs.role, 'dialog');
  caja.querySelector('.voz-privacidad__si').dispara('click');
  assert.equal(r.iniciado, 1);
  assert.equal(almacen.get('epibot_aviso_dictado_v1'), '1');
});

test('el aviso de privacidad dice a dónde va la voz y que no se guarda', async () => {
  const { voz } = await cargaVoz();
  assert.match(voz.AVISO_DICTADO, /fabrica/);
  assert.match(voz.AVISO_DICTADO, /no graba ni guarda/);
});

test('sin voz en español la lectura avisa en pantalla en lugar de callar', () => {
  const fuente = leer('epibot/js/voice.js');
  const speak = fuente.slice(fuente.indexOf('export function speak('), fuente.indexOf('export const AVISO_SIN_VOZ'));
  assert.match(speak, /avisaSinVoz\(\)/);
  assert.doesNotMatch(speak, /omitiendo lectura'\);\s*return;/);
});

test('las versiones de caché se subieron con el cambio (F0 o posterior)', () => {
  const ver = (re, txt) => Number((txt.match(re) || [])[1]);
  assert.ok(ver(/from '\.\/voice\.js\?v=(\d+)'/, leer('epibot/js/app.js')) >= 8);
  assert.ok(ver(/js\/app\.js\?v=(\d+)/, leer('epibot/index.html')) >= 282);
  assert.ok(ver(/css\/shell\.css\?v=(\d+)/, leer('epibot/index.html')) >= 11);
});
