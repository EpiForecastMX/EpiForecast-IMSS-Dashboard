// Voz del EpiBot, F1 (mesa de voz, 1-dic-2026): el texto hablado dice las mismas cifras que la pantalla, nunca omite el 911
// ni la Línea de la Vida, un control siempre dice que no está validado, y la lectura va en cola por oraciones con un turno.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';

const raiz = new URL('../../', import.meta.url);
const leer = (ruta) => readFileSync(new URL(ruta, raiz), 'utf8');

// --- Síntesis falsa: registra lo que se habla y deja disparar los eventos a mano -----------------------------------
const hablado = [];
const synth = {
  cola: [],
  voces: [],
  speak(u) { this.cola.push(u); hablado.push(u); },
  cancel() { this.cola = []; this.cancelados = (this.cancelados || 0) + 1; },
  getVoices() { return this.voces; },
  addEventListener() {},
  speaking: false,
  pending: false,
};
const visibilidad = [];
globalThis.window = { speechSynthesis: synth };
globalThis.SpeechSynthesisUtterance = class { constructor(t) { this.text = t; } };
globalThis.localStorage = { getItem: () => null, setItem: () => {} };
globalThis.document = {
  visibilityState: 'visible',
  addEventListener: (ev, fn) => { if (ev === 'visibilitychange') visibilidad.push(fn); },
  getElementById: () => null,
  querySelector: () => null,
  createElement: () => ({ setAttribute() {}, classList: { add() {} } }),
};

const vt = await import('../js/voz_texto.js');
const voz = await import('../js/voice.js');
const { paraVoz, desdeVoz, cifras, oraciones, tiene911, LINEA_VIDA } = vt;

function boton() {
  const b = { attrs: {}, clases: new Set(), title: '' };
  b.setAttribute = (k, v) => { b.attrs[k] = String(v); };
  b.classList = { toggle: (c, on) => (on ? b.clases.add(c) : b.clases.delete(c)) };
  return b;
}
const esMX = { name: 'Paulina', lang: 'es-MX' };

// --- Texto para la voz ------------------------------------------------------------------------------------------------
test('paraVoz: miles, decimales, signos, porcentajes, fechas, semanas, ordinales y rangos', () => {
  assert.equal(paraVoz('unos 12,854 casos (+22 %)'), 'unos 12854 casos (más 22 por ciento)');
  assert.equal(paraVoz('116,805 casos (-1.2% vs 2017)'), '116805 casos (menos 1 punto 2 por ciento frente a 2017)');
  assert.equal(paraVoz('Horizonte: 2026-09-20'), 'Horizonte: 20 de septiembre de 2026');
  assert.equal(paraVoz('de 2026-W38 a 2027-W36, corte W37'), 'de semana 38 de 2026 a semana 36 de 2027, corte semana 37');
  assert.equal(paraVoz('2.º de 32'), 'segundo de 32');
  assert.equal(paraVoz('Sífilis adquirida (A51-A53), 2018-2026'), 'Sífilis adquirida (A51 a A53), 2018 a 2026');
  assert.equal(paraVoz('32 estados × 3, 1,780 → 1,737'), '32 estados por 3, 1780 a 1737');
  // La Línea de la Vida se dice entera y como se marca.
  assert.equal(paraVoz('800 911 2000'), '800 911 2000');
  assert.equal(paraVoz('Sem 34 (23–29 ago 2026)'), 'semana 34 (23 a 29 de agosto de 2026)');
});

test('ida y vuelta: las cifras que se dicen son las que se escriben', () => {
  for (const s of ['Depresion (2018): 116,805 casos (-1.2% vs 2017).', 'semanas 2026-W38 a 2027-W36 (51 semanas), corte W37.',
    'datos hasta la semana del 2 de noviembre de 2026; 2.º de 32; 0.387 de MASE; 267/288 (92.7 %).',
    'hacen falta al menos 4 semanas; Sem 34 (23–29 ago 2026): 43 casos; 35 % menos que en 2025.']) {
    assert.deepEqual(cifras(desdeVoz(paraVoz(s))), cifras(s), s);
  }
});

test('el 911 de emergencias no se confunde con el de la Línea de la Vida', () => {
  assert.equal(tiene911('Línea de la Vida: 800 911 2000.'), false);
  assert.equal(tiene911('llama al **911**'), true);
  assert.equal(tiene911('800 911 2000, o al 911 en una emergencia'), true);
  assert.equal(tiene911('Total pronosticado: **4,911 casos**.'), false);
});

test('oraciones: cortas, sin perder texto ni partir cifras', () => {
  const largo = `${'Una frase con una cifra de 1234 casos, y otra pausa; y más texto para llegar al límite. '.repeat(12)}¿Fin?`;
  const partes = oraciones(paraVoz(largo));
  assert.ok(partes.length > 5);
  for (const p of partes) assert.ok(p.length <= 160, p);
  assert.equal(partes.join(' ').replace(/\s+/g, ' '), paraVoz(largo).replace(/\s+/g, ' '));
  assert.deepEqual(cifras(partes.join(' ')), cifras(paraVoz(largo)));
});

test('sin lookbehind en el código de voz (Safari < 16.4 rompería todo el módulo)', () => {
  for (const f of ['epibot/js/voice.js', 'epibot/js/voz_texto.js']) assert.doesNotMatch(leer(f), /\(\?<[=!]/, f);
});

// --- Lo que nunca se omite ---------------------------------------------------------------------------------------------
test('con la Línea de la Vida en pantalla, la frase corta dice también «llama al 911»', () => {
  const md = 'No entendí bien tu mensaje y prefiero no adivinar.\n\nPuedo contarte cómo va un padecimiento en tu estado; por ejemplo, «¿cómo va el dengue en Jalisco?».\n\nSi estás pasando por un momento difícil, la **Línea de la Vida** atiende gratis, las 24 horas: **800 911 2000**. Si alguien está en peligro inmediato, llama al **911**.';
  const h = voz.textoHablado(md);
  assert.match(h, /800 911 2000/);
  assert.match(h, /llama al 911\./);
});

test('un control dice «no es un modelo validado» también en la frase corta', () => {
  const md = '**Neumonías en Jalisco:** si se repite lo del año pasado, se espera que **se mantenga estable**: unos 1,403 casos en las próximas 4 semanas, frente a 1,386 en las 4 anteriores.\n\n- **Frente a 2025:** 11 % más.\n\n**Confiabilidad: baja.** No es un modelo validado: repite el año anterior.';
  const h = voz.textoHablado(md);
  assert.match(h, /1,403 casos/);
  assert.match(h, /no es un modelo validado/i);
});

test('el aviso de ayuda que va en el detalle también se dice', () => {
  const md = '**Intoxicación por plaguicidas en el país:** unos 145 casos en las próximas 4 semanas.\n\n<!--DETALLE-->\n- **No distingue intención.** Si estás pensando en hacerte daño, llama a la Línea de la Vida, gratis y las 24 horas: 800 911 2000, o al 911 en una emergencia.';
  const h = voz.textoHablado(md);
  assert.match(h, /800 911 2000, o al 911 en una emergencia\./);
});

test('la ficha de cita (<!--VOZ:-->) conserva el 911 aunque su texto se corte', () => {
  const md = `<!--VOZ:${'Una oración larga de la ficha de cita. '.repeat(40)}Ante signos de alarma, llama al 911.-->Ficha`;
  assert.match(voz.textoHablado(md), /llama al 911\./);
});

// --- Corpus de aceptación: respuestas reales de plantilla ----------------------------------------------------------------
const kr = leer('epibot/knowledge.json');
globalThis.fetch = async (u) => {
  const s = String(u?.url ?? u);
  const m = s.match(/(publication\/[a-z0-9_]+\/vista\.json|assets\/boletin\/[^?]+\.json)/);
  const local = s.match(/(knowledge|zoom_series|resumen_padecimientos|comparacion_rondas)\.json/);
  if (local?.[1] === 'knowledge') return { ok: true, json: async () => JSON.parse(kr) };
  const rel = m ? m[1] : (local ? `epibot/${local[1]}.json` : null);
  if (!rel || !existsSync(new URL(rel, raiz))) return { ok: false, json: async () => null };
  return { ok: true, json: async () => JSON.parse(readFileSync(new URL(rel, raiz), 'utf-8')) };
};
const azar = Math.random;
Math.random = () => 0.42;
const { answerWithTrace, loadKnowledge, _resetContext } = await import('../js/kb.js');
const { RELEASES } = await import('../js/release_config.js');
await loadKnowledge();
const consultas = [
  ...JSON.parse(leer('epibot/tests/test_cases.json')).map((c) => c.query),
  ...RELEASES.map((r) => `cómo va ${r.consulta || r.nombre}`),
  ...RELEASES.slice(0, 40).map((r) => `${r.consulta || r.nombre} en Jalisco`),
  'me quiero morir', 'ya no quiero vivir', 'tengo fiebre muy alta qué hago', 'qué medicamento tomo para el dengue',
];
const corpus = [];
for (const q of consultas) {
  _resetContext?.();
  let r = null;
  try { r = await answerWithTrace(q); } catch (_) { /* una consulta que falla no entra al corpus */ }
  const md = r?.response;
  if (typeof md === 'string' && md.trim()) corpus.push({ q, md, corto: voz.textoHablado(md), largo: voz.textoHablado(md, true) });
}
Math.random = azar;

test('corpus: al menos 300 respuestas reales, con controles y crisis', () => {
  assert.ok(corpus.length >= 300, `corpus de ${corpus.length}`);
  assert.ok(corpus.filter((c) => /no es un modelo validado/i.test(c.md)).length >= 20);
  assert.ok(corpus.filter((c) => LINEA_VIDA.test(c.md)).length >= 2);
});

test('corpus: 100 % de las cifras dichas se reconstruyen iguales y vienen de la respuesta escrita', () => {
  const malos = [];
  for (const c of corpus) {
    const escritas = new Set(cifras(c.md));
    for (const h of [c.corto, c.largo]) {
      const dicho = paraVoz(h);
      if (JSON.stringify(cifras(desdeVoz(dicho))) !== JSON.stringify(cifras(h))) malos.push(`${c.q}: ida y vuelta`);
      for (const n of cifras(h)) if (!escritas.has(n)) malos.push(`${c.q}: ${n} no está en la respuesta`);
      for (const o of oraciones(dicho)) if (o.length > 160) malos.push(`${c.q}: oración de ${o.length}`);
    }
  }
  assert.deepEqual(malos, []);
});

test('corpus: 100 % de las respuestas con 911 o Línea de la Vida los dicen completos', () => {
  const malos = corpus.filter((c) => [c.corto, c.largo].some((h) =>
    (LINEA_VIDA.test(c.md) && !LINEA_VIDA.test(h)) || (tiene911(c.md) && !tiene911(h))));
  assert.deepEqual(malos.map((c) => c.q), []);
});

test('corpus: 100 % de los controles dicen que no son un modelo validado', () => {
  const malos = corpus.filter((c) => /no es un modelo validado/i.test(c.md) && !/no (es un modelo )?validado/i.test(c.corto));
  assert.deepEqual(malos.map((c) => c.q), []);
});

// --- Selección de voz ----------------------------------------------------------------------------------------------------
test('voz: es-MX primero (también «es_MX» de Android), luego es-US, luego es-ES; nunca otra lengua', () => {
  const voces = [{ name: 'Google español', lang: 'es-ES' }, { name: 'Microsoft Sabina', lang: 'es_MX' },
    { name: 'Google US English', lang: 'en-US' }, { name: 'Paulina', lang: 'es-US' }];
  assert.equal(voz.eligeVoz(voces).name, 'Microsoft Sabina');
  assert.equal(voz.eligeVoz(voces.filter((v) => v.lang !== 'es_MX')).name, 'Paulina');
  assert.equal(voz.eligeVoz([{ name: 'Monica', lang: 'es-ES' }]).name, 'Monica');
  assert.equal(voz.eligeVoz([{ name: 'Samantha', lang: 'en-US' }]), null);
});

// --- Cola por oraciones con turno ----------------------------------------------------------------------------------------
const textoLargo = `${'Una oración de prueba con 1,234 casos para la cola. '.repeat(8)}Fin.`;

test('la lectura va en cola, una oración tras otra, con lang es-MX y sin temporizador de resume()', () => {
  synth.voces = [esMX];
  hablado.length = 0;
  const b = boton();
  voz.speak(textoLargo, b, { completo: true });
  assert.equal(hablado.length, 1, 'una sola oración a la vez');
  hablado[0].onstart();
  assert.equal(b.attrs['aria-pressed'], 'true');
  assert.equal(voz.isSpeaking(), true);
  for (let i = 0; i < 30 && voz.isSpeaking(); i++) hablado[hablado.length - 1].onend();
  assert.ok(hablado.length > 1);
  assert.ok(hablado.every((u) => u.lang === 'es-MX' && u.text.length <= 160));
  assert.match(hablado.map((u) => u.text).join(' '), /1234 casos/);
  assert.equal(voz.isSpeaking(), false);
  assert.equal(b.attrs['aria-pressed'], 'false');
  assert.doesNotMatch(leer('epibot/js/voice.js'), /synth\.resume\(\)/);
});

test('los eventos tardíos de una lectura cancelada no tocan la siguiente', () => {
  synth.voces = [esMX];
  hablado.length = 0;
  const a = boton();
  const b = boton();
  voz.speak(textoLargo, a, { completo: true });
  const vieja = hablado[0];
  vieja.onstart();
  voz.speak('Otra respuesta corta con 5 casos.', b, { completo: true });
  const nueva = hablado[hablado.length - 1];
  nueva.onstart();
  vieja.onend(); // Chrome entrega el fin de la cancelada después
  vieja.onerror?.({ error: 'interrupted' });
  assert.equal(voz.isSpeaking(), true);
  assert.equal(b.attrs['aria-pressed'], 'true');
  assert.equal(a.attrs['aria-pressed'], 'false');
  voz.stopSpeaking();
  assert.equal(voz.isSpeaking(), false);
});

test('detener no empieza otra lectura y devuelve el botón que leía', () => {
  synth.voces = [esMX];
  hablado.length = 0;
  const b = boton();
  voz.speak(textoLargo, b, { completo: true });
  hablado[0].onstart();
  assert.equal(voz.botonLeyendo(), b);
  const antes = hablado.length;
  voz.cancelaLectura();
  hablado[0].onend();
  assert.equal(hablado.length, antes);
  assert.equal(voz.botonLeyendo(), null);
});

test('sin voces cargadas (iOS) se habla igual con lang es-MX tras un reintento', async () => {
  synth.voces = [];
  const vozIOS = await import('../js/voice.js?ios=1'); // instancia nueva, sin voz elegida
  hablado.length = 0;
  vozIOS.speak('Texto con 7 casos.', boton(), { completo: true, reintento: true });
  assert.equal(hablado.length, 1);
  assert.equal(hablado[0].lang, 'es-MX');
  assert.equal(hablado[0].voice, undefined);
  vozIOS.stopSpeaking();
  synth.voces = [esMX];
});

test('al ocultar la pestaña se calla la lectura', () => {
  synth.voces = [esMX];
  hablado.length = 0;
  voz.speak(textoLargo, boton(), { completo: true });
  hablado[0].onstart();
  assert.ok(visibilidad.length, 'hay manejador de visibilitychange');
  globalThis.document.visibilityState = 'hidden';
  visibilidad.forEach((fn) => fn());
  globalThis.document.visibilityState = 'visible';
  assert.equal(voz.isSpeaking(), false);
  hablado[0].onend();
  assert.equal(hablado.length, 1);
});

// --- Interfaz -------------------------------------------------------------------------------------------------------------
test('app.js: lectura automática sólo del turno dictado, «Escuchar» alterna, foco al detener y aria-live en pausa', () => {
  const app = leer('epibot/js/app.js');
  assert.match(app, /const turno = \+\+turnoEnvio;\s*\n\s*if \(wasVoiceQuery\(\)\) \{ setVoiceQuery\(false\); turnoPorVoz = turno; \}/);
  assert.match(app, /if \(turnoPorVoz === turnoEnvio\) \{/);
  assert.doesNotMatch(app, /if \(wasVoiceQuery\(\)\) \{\n\s*setVoiceQuery\(false\);\n\s*requestAnimationFrame/);
  assert.match(app, /getAttribute\('aria-pressed'\) === 'true'\) \{ stopSpeaking\(\); ttsBtn\.focus\(\)/);
  assert.match(app, /const destino = botonLeyendo\(\) \|\| inputField;/);
  assert.match(app, /chatArea\.setAttribute\('aria-live', speaking \? 'off' : 'polite'\)/);
});

test('CSS: dictar, escuchar, detener y silenciar miden al menos 44 × 44 px', () => {
  const css = leer('epibot/css/shell.css');
  assert.match(css, /\.input-wrapper \.mic-btn,#micBtn\{width:44px!important;min-width:44px!important;height:44px!important/);
  assert.match(css, /\.msg-action-btn\.tts-btn,#ttsStopBtn,#ttsMuteBtn\{min-width:44px;min-height:44px\}/);
});

test('versiones de caché de F1 (o posteriores)', () => {
  const ver = (re, txt) => Number((txt.match(re) || [])[1]);
  assert.ok(ver(/from '\.\/voice\.js\?v=(\d+)'/, leer('epibot/js/app.js')) >= 9);
  assert.match(leer('epibot/js/voice.js'), /from '\.\/voz_texto\.js\?v=1'/);
  assert.ok(ver(/js\/app\.js\?v=(\d+)/, leer('epibot/index.html')) >= 283);
  assert.ok(ver(/css\/shell\.css\?v=(\d+)/, leer('epibot/index.html')) >= 12);
});
