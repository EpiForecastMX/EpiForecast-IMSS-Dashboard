// Voz del EpiBot, mejoras tras F3 (mesa de voz, 1-dic-2026): aviso si la lectura automática no arranca (iPhone),
// «Escuchar» suena aunque la voz automática esté en silencio, y el micrófono sin dictado explica por qué.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const raiz = new URL('../../', import.meta.url);
const leer = (ruta) => readFileSync(new URL(ruta, raiz), 'utf8');

function nodo(clase = '') {
  const n = {
    className: clase, textContent: '', attrs: {}, hijos: [], handlers: {}, padre: null, title: '', style: {},
    classList: {
      add: (c) => { if (!n.className.split(' ').includes(c)) n.className = `${n.className} ${c}`.trim(); },
      remove: (c) => { n.className = n.className.split(' ').filter((x) => x !== c).join(' '); },
      contains: (c) => n.className.split(' ').includes(c),
      toggle: (c, on) => (on ? n.classList.add(c) : n.classList.remove(c)),
    },
    setAttribute: (k, v) => { n.attrs[k] = String(v); },
    removeAttribute: (k) => { delete n.attrs[k]; },
    addEventListener: (ev, fn) => { (n.handlers[ev] ||= []).push(fn); },
    dispara: (ev) => (n.handlers[ev] || []).forEach((fn) => fn({})),
    focus() {},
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

const hablado = [];
const synth = { speak(u) { hablado.push(u); }, cancel() {}, getVoices: () => [{ name: 'Paulina', lang: 'es-MX' }], addEventListener() {} };
globalThis.window = { speechSynthesis: synth }; // sin reconocimiento: como Firefox
globalThis.SpeechSynthesisUtterance = class { constructor(t) { this.text = t; } };
const guardado = new Map();
globalThis.localStorage = { getItem: (k) => guardado.get(k) ?? null, setItem: (k, v) => guardado.set(k, v) };
globalThis.document = { addEventListener() {}, getElementById: () => campo, querySelector: () => null, createElement: () => nodo() };
Object.defineProperty(globalThis, 'navigator', { configurable: true, value: { userAgent: 'Mozilla/5.0 Firefox/140.0' } });

const voz = await import('../js/voice.js');
const avisos = () => barra.hijos.filter((h) => h.className.includes('voz-duda'));
const RESPUESTA = '**Dengue en Veracruz:** unos 1,234 casos en las próximas 4 semanas.';

test('la lectura automática que no arranca (iPhone) se calla y avisa que se toque «Escuchar»', (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  barra.hijos = [];
  hablado.length = 0;
  voz.speak(RESPUESTA, nodo(), { automatica: true });
  assert.equal(hablado.length, 1); // se pidió, pero onstart nunca llega
  t.mock.timers.tick(3000);
  assert.equal(avisos().length, 1);
  assert.equal(avisos()[0].textContent, voz.AVISO_LECTURA_BLOQUEADA);
  assert.equal(voz.isSpeaking(), false);
});

test('una lectura automática corta que sí sonó no da falsa alarma', (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  barra.hijos = [];
  hablado.length = 0;
  voz.speak(RESPUESTA, nodo(), { automatica: true });
  hablado[0].onstart();
  hablado[0].onend();
  assert.equal(voz.isSpeaking(), false);
  t.mock.timers.tick(5000);
  assert.equal(avisos().length, 0);
});

test('una lectura nueva antes del plazo no recibe el aviso de la anterior', (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  barra.hijos = [];
  hablado.length = 0;
  voz.speak(RESPUESTA, nodo(), { automatica: true });
  voz.speak(RESPUESTA, nodo(), { completo: true, forzar: true }); // la persona pulsa «Escuchar» en otra respuesta
  t.mock.timers.tick(5000);
  assert.equal(avisos().length, 0);
  voz.stopSpeaking();
});

test('con la voz automática en silencio, la lectura automática calla pero «Escuchar» suena', () => {
  if (voz.isTTSEnabled()) voz.toggleMute();
  assert.equal(voz.isTTSEnabled(), false);
  hablado.length = 0;
  voz.speak(RESPUESTA, nodo(), { automatica: true });
  assert.equal(hablado.length, 0);
  voz.speak(RESPUESTA, nodo(), { completo: true, forzar: true });
  assert.equal(hablado.length, 1);
  assert.match(hablado[0].text, /1234 casos/);
  voz.stopSpeaking();
  voz.toggleMute();
});

test('sin dictado en el navegador, el micrófono queda visible y explica por qué al tocarlo', () => {
  barra.hijos = [];
  const boton = nodo('mic-btn');
  voz.initSTT(boton, campo, () => {});
  assert.notEqual(boton.style.display, 'none');
  assert.equal(boton.attrs['aria-disabled'], 'true');
  assert.ok(boton.classList.contains('mic-no-disponible'));
  boton.dispara('click');
  assert.match(avisos()[0].textContent, /Tu navegador no permite dictar/);
});

test('en el navegador de una app (WhatsApp, Instagram, Facebook) sugiere abrir Safari o Chrome', () => {
  const ua = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 Mobile/15E148 Instagram 350.0';
  assert.equal(voz.esNavegadorDeApp(ua), true);
  assert.match(voz.mensajeSinDictado(ua), /Abre la página en Safari o Chrome/);
  assert.equal(voz.esNavegadorDeApp('Mozilla/5.0 (Windows NT 10.0) Chrome/140.0 Safari/537.36'), false);
});

test('app.js: «Escuchar» fuerza la lectura y la lectura tras dictar va vigilada', () => {
  const app = leer('epibot/js/app.js');
  assert.match(app, /speak\(cleanMarkdown, ttsBtn, \{ completo: true, forzar: true \}\)/);
  assert.match(app, /speak\(cleanMarkdown, ttsBtn, \{ automatica: true \}\)/);
  const ver = (re, txt) => Number((txt.match(re) || [])[1]);
  assert.ok(ver(/from '\.\/voice\.js\?v=(\d+)'/, app) >= 12);
  assert.ok(ver(/js\/app\.js\?v=(\d+)/, leer('epibot/index.html')) >= 286);
  assert.ok(ver(/css\/shell\.css\?v=(\d+)/, leer('epibot/index.html')) >= 14);
});
