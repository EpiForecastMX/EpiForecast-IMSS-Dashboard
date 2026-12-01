/**
 * voice.js - Entrada y salida por voz para EpiForecast-MX.
 *
 * STT: Web Speech API (SpeechRecognition) - es-MX
 * TTS: Web Speech Synthesis API - es-MX, seleccion inteligente de voz
 *
 * Voz F1 (mesa de voz, 1-dic-2026): el texto se pasa por `paraVoz` (cifras dichas como se escriben) y se lee en cola,
 * oración por oración, con un turno por lectura; el 911 y la Línea de la Vida nunca se omiten y un control siempre dice
 * que no es un modelo validado.
 */
import { paraVoz, oraciones, tiene911, LINEA_VIDA } from './voz_texto.js?v=1';
import { nubePedida, puedeGrabar, estadoNube, estadoConocido, avisoNube, avisoNubeAceptado, aceptaAvisoNube, graba, transcribeNube,
  desbloqueaAudio, leeNube, callaNube } from './voz_nube.js?v=1';

// ---------------------------------------------------------------------------
// Feature detection
// ---------------------------------------------------------------------------

const SpeechRecognition = window.SpeechRecognition || window.webkitSpeechRecognition;
const synth = window.speechSynthesis;

export const STT_SUPPORTED = !!SpeechRecognition;
export const TTS_SUPPORTED = !!synth;

// ---------------------------------------------------------------------------
// Speech-to-Text (microphone input)
// ---------------------------------------------------------------------------

let recognition = null;
let listening = false;
let micBtn = null;
// Voz F0 (mesa de voz, 30-nov-2026): el toque que detiene el dictado nunca envía.
let cancelado = false;
let campoDictado = null;

/** Voz F1: al ocultar la pestaña se cancela el dictado (nunca envía) y se calla la lectura. */
export function cancelaDictado() {
  if (!listening) return;
  cancelado = true;
  stopSTT(campoDictado);
}

/** Mensajes visibles (y hablados) por error del reconocimiento; nunca un fallo mudo. */
export const MENSAJES_ERROR_STT = {
  'not-allowed': 'El micrófono está bloqueado para este sitio. Para dictar, permite el micrófono en el candado junto a la dirección y vuelve a pulsarlo. También puedes escribir tu pregunta.',
  'service-not-allowed': 'Tu navegador no permite el dictado aquí. Puedes escribir tu pregunta.',
  'audio-capture': 'No encontré un micrófono. Revisa que esté conectado o escribe tu pregunta.',
  network: 'El dictado necesita conexión a internet. Revisa tu conexión o escribe tu pregunta.',
  'no-speech': 'No escuché nada. Pulsa el micrófono y habla cerca de él.',
  'language-not-supported': 'Tu navegador no permite dictar en español de México. Escribe tu pregunta.',
};
const ERROR_STT_GENERICO = 'El dictado falló. Intenta de nuevo o escribe tu pregunta.';
export function mensajeErrorSTT(codigo) {
  if (codigo === 'aborted') return '';
  return MENSAJES_ERROR_STT[codigo] || ERROR_STT_GENERICO;
}

/**
 * Decide qué hacer con lo dictado. Sólo se envía solo un resultado final con confianza
 * reportada y suficiente; una confianza ausente o en 0 (Safari, algunos Android) o un
 * texto que sólo llegó como parcial se deja en la caja para revisar.
 * @returns {'enviar'|'revisar'|'nada'}
 */
export function decideDictado({ texto, esFinal, confianza, cancelado: cancel = false }) {
  if (cancel || !texto || !texto.trim()) return 'nada';
  if (!esFinal) return 'revisar';
  return Number(confianza) >= UMBRAL_DUDA ? 'enviar' : 'revisar';
}

// Aviso de privacidad del dictado: se muestra una vez, antes del primer uso del micrófono.
const AVISO_DICTADO_KEY = 'epibot_aviso_dictado_v1';
export const AVISO_DICTADO = 'El dictado usa el reconocimiento de voz de tu navegador: tu voz se envía al servicio de quien lo fabrica (por ejemplo Google, Apple o Microsoft) para convertirla en texto. EpiForecast-MX no graba ni guarda tu audio. Evita dictar nombres o datos personales.';
function avisoAceptado() {
  try { return localStorage.getItem(AVISO_DICTADO_KEY) === '1'; } catch (_) { return false; }
}

/**
 * Initialise the mic button and wire it to the input field.
 * @param {HTMLElement} btn - The mic toggle button
 * @param {HTMLInputElement} inputField - The text input
 * @param {Function} onResult - Called with the transcript (triggers send)
 * @param {{ corrige?: (t: string) => { texto: string, sugerencias: string[] } }} [opciones] - Voz F2: corrección del dictado
 */
export function initSTT(btn, inputField, onResult, { corrige = null } = {}) {
  // Voz F3: con la voz en la nube pedida, se puede dictar aunque el navegador no tenga reconocimiento (Firefox).
  const nubePosible = nubePedida() && puedeGrabar();
  // Voz F3+: sin dictado posible (Firefox, navegadores dentro de otras apps) el botón explica por qué, no desaparece.
  if (!STT_SUPPORTED && !nubePosible) { marcaSinDictado(btn, inputField); return; }
  if (nubePosible) estadoNube();

  micBtn = btn;
  campoDictado = inputField;
  micBtn.setAttribute('aria-pressed', 'false');
  placeholderOriginal = inputField.placeholder;
  let sent = false; // guard: only fire onResult once per session
  procesaFinal = (final, confianza) => {
    // Voz F2: se corrige lo dictado (palabras partidas, crisis por sonido); con duda entre padecimientos, fichas.
    const c = corrigeSeguro(corrige, final);
    inputField.value = c.texto;
    // Mesa de voz F0: confianza ausente, en 0 o baja => se deja para revisar, no se envía sola.
    const accion = decideDictado({ texto: c.texto, esFinal: true, confianza, cancelado });
    if (accion === 'nada') return;
    if (c.sugerencias.length) { muestraSugerencias(inputField, c.sugerencias, onResult); return; }
    if (accion === 'revisar') { avisaDuda(inputField, Number(confianza) > 0); return; }
    onResult(c.texto.trim());
  };

  if (!STT_SUPPORTED) { conectaBoton(btn, inputField); return; }
  recognition = new SpeechRecognition();
  recognition.lang = 'es-MX';
  recognition.continuous = false;
  recognition.interimResults = true;

  recognition.onstart = () => {
    listening = true;
    sent = false;
    cancelado = false;
    quitaDuda(inputField);
    micBtn.classList.add('mic-active');
    micBtn.classList.remove('mic-bloqueado');
    micBtn.removeAttribute('aria-disabled');
    micBtn.setAttribute('aria-pressed', 'true');
    micBtn.title = 'Detener el dictado';
    inputField.placeholder = 'Escuchando...';
  };

  recognition.onresult = (event) => {
    recibido = true;
    let interim = '';
    let final = '';
    let confianza = 0;
    for (let i = event.resultIndex; i < event.results.length; i++) {
      const t = event.results[i][0].transcript;
      if (event.results[i].isFinal) { final += t; confianza = event.results[i][0].confidence; }
      else interim += t;
    }
    // Show interim in input as visual feedback
    inputField.value = final || interim;
    if (final && !sent) {
      sent = true;
      stopSTT(inputField);
      procesaFinal(final, confianza);
    }
  };

  recognition.onerror = (event) => {
    // Mesa de la plataforma (25-nov-2026): un error o un permiso negado nunca borra lo que la persona ya había escrito.
    if (!recibido) inputField.value = borrador;
    const mensaje = cancelado ? '' : mensajeErrorSTT(event.error);
    if (event.error === 'not-allowed' || event.error === 'service-not-allowed') {
      // Queda marcado, pero recuperable: el siguiente toque vuelve a intentarlo.
      micBtn.title = 'El micrófono está bloqueado; pulsa para volver a intentarlo';
      micBtn.setAttribute('aria-disabled', 'true');
      micBtn.classList.add('mic-bloqueado');
    }
    if (mensaje) {
      huboError = true;
      avisoVoz(inputField, mensaje, 'voz-error');
      hablaAviso(mensaje);
    }
    stopSTT(inputField);
  };

  // Safari: isFinal puede no llegar nunca. Lo dictado se deja en la caja para revisar; no se envía solo.
  recognition.onend = () => {
    // Sólo se trata lo dictado, nunca un borrador escrito antes de pulsar el micrófono.
    if (!recibido) {
      if (inputField.value !== borrador) inputField.value = borrador;
      if (listening) stopSTT(inputField);
      return;
    }
    if (!sent) {
      sent = true;
      const accion = decideDictado({ texto: inputField.value, esFinal: false, cancelado });
      if (listening) stopSTT(inputField);
      if (accion === 'revisar' && !huboError) {
        const c = corrigeSeguro(corrige, inputField.value);
        inputField.value = c.texto;
        if (c.sugerencias.length) muestraSugerencias(inputField, c.sugerencias, onResult);
        else avisaDuda(inputField, false);
      }
    } else if (listening) {
      stopSTT(inputField);
    }
  };

  conectaBoton(btn, inputField);
}

let procesaFinal = () => {};

/** Navegadores dentro de otras apps (Facebook, Instagram, WhatsApp, LINE, TikTok): no traen dictado. */
export function esNavegadorDeApp(ua = globalThis.navigator?.userAgent || '') {
  return /FBAN|FBAV|Instagram|WhatsApp|\bLine\/|musical_ly|TikTok|Snapchat/i.test(ua);
}
export function mensajeSinDictado(ua = globalThis.navigator?.userAgent || '') {
  return esNavegadorDeApp(ua)
    ? 'El navegador de esta app no permite dictar. Abre la página en Safari o Chrome, o escribe tu pregunta.'
    : 'Tu navegador no permite dictar por voz. Prueba con Chrome, Edge o Safari, o escribe tu pregunta.';
}
function marcaSinDictado(btn, inputField) {
  btn.classList.add('mic-no-disponible');
  btn.setAttribute('aria-disabled', 'true');
  btn.title = 'El dictado no está disponible en este navegador';
  btn.addEventListener('click', () => avisoVoz(inputField, mensajeSinDictado(), 'voz-error'));
}
let grabacion = null;

/** ¿Se dicta en la nube? Pedida, con grabadora, y el servidor dice que está activa. */
const usaNube = () => nubePedida() && puedeGrabar() && !!estadoConocido()?.activa;

function conectaBoton(btn, inputField) {
  btn.addEventListener('click', () => {
    // El toque del micrófono interrumpe la lectura en curso y, en ese mismo gesto, habilita la voz en iPhone.
    stopSpeaking();
    desbloqueaVoz();
    if (listening) { cancelado = true; stopSTT(inputField); return; }
    if (usaNube()) {
      if (!avisoNubeAceptado()) { muestraAvisoNubeDictado(inputField); return; }
      dictaNube(inputField);
      return;
    }
    if (!STT_SUPPORTED) { avisoVoz(inputField, 'La voz mejorada no está disponible ahora y este navegador no tiene dictado propio. Escribe tu pregunta.', 'voz-error'); return; }
    if (!avisoAceptado()) { muestraAvisoDictado(inputField); return; }
    startSTT(inputField);
  });
  inputField.addEventListener('input', () => quitaDuda(inputField));
}

function marcaEscuchando(inputField) {
  listening = true;
  quitaDuda(inputField);
  micBtn.classList.add('mic-active');
  micBtn.classList.remove('mic-bloqueado');
  micBtn.removeAttribute('aria-disabled');
  micBtn.setAttribute('aria-pressed', 'true');
  micBtn.title = 'Detener el dictado';
  inputField.placeholder = 'Escuchando...';
}

/** Voz F3: graba, manda el audio a voz-stt y sigue el mismo camino que un resultado final del navegador. */
async function dictaNube(inputField) {
  borrador = inputField.value;
  cancelado = false;
  huboError = false;
  marcaEscuchando(inputField);
  try {
    grabacion = await graba();
  } catch (_) {
    grabacion = null;
    stopSTT(inputField);
    const m = mensajeErrorSTT('not-allowed');
    micBtn.setAttribute('aria-disabled', 'true');
    micBtn.classList.add('mic-bloqueado');
    avisoVoz(inputField, m, 'voz-error');
    hablaAviso(m);
    return;
  }
  const r = await grabacion.fin;
  grabacion = null;
  if (listening) stopSTT(inputField);
  if (!r || cancelado) { inputField.value = borrador; return; }
  inputField.placeholder = 'Transcribiendo...';
  try {
    const { texto, confianza } = await transcribeNube(r);
    inputField.placeholder = placeholderOriginal || inputField.placeholder;
    if (!texto.trim()) { avisoVoz(inputField, mensajeErrorSTT('no-speech'), 'voz-error'); return; }
    procesaFinal(texto, confianza);
  } catch (_) {
    inputField.placeholder = placeholderOriginal || inputField.placeholder;
    inputField.value = borrador;
    avisoVoz(inputField, 'La voz mejorada no respondió; vuelve a pulsar el micrófono para dictar con la voz del navegador.', 'voz-error');
  }
}

/** Voz F3: aviso de la voz en la nube antes del primer dictado; sin aceptarlo no sale audio. */
function muestraAvisoNubeDictado(inputField) {
  const barra = inputField.closest?.('.input-bar');
  barra?.querySelector?.('.voz-privacidad')?.remove();
  const caja = document.createElement('div');
  caja.className = 'voz-privacidad';
  caja.setAttribute('role', 'dialog');
  caja.setAttribute('aria-labelledby', 'vozNubeTitulo');
  caja.innerHTML = '<p id="vozNubeTitulo" class="voz-privacidad__titulo">Voz mejorada (prueba)</p>'
    + '<p class="voz-privacidad__texto"></p>'
    + '<div class="voz-privacidad__acciones">'
    + '<button type="button" class="voz-privacidad__si">Acepto y dicto</button>'
    + '<button type="button" class="voz-privacidad__no">Usar el dictado del navegador</button></div>';
  caja.querySelector('.voz-privacidad__texto').textContent = avisoNube(estadoConocido()?.proveedor);
  caja.querySelector('.voz-privacidad__si').addEventListener('click', () => { aceptaAvisoNube(); caja.remove(); dictaNube(inputField); });
  caja.querySelector('.voz-privacidad__no').addEventListener('click', () => {
    caja.remove();
    try { sessionStorage.removeItem('epibot_voz_nube'); } catch (_) { /* nada */ }
    if (STT_SUPPORTED) { if (avisoAceptado()) startSTT(inputField); else muestraAvisoDictado(inputField); } else inputField.focus();
  });
  caja.addEventListener('keydown', (e) => { if (e.key === 'Escape') { caja.remove(); inputField.focus(); } });
  (inputField.closest?.('.input-wrapper') || inputField).after(caja);
  caja.querySelector('.voz-privacidad__si').focus();
}

/** La corrección nunca rompe el dictado: si falla, queda el texto tal cual. */
function corrigeSeguro(corrige, texto) {
  try {
    const c = corrige ? corrige(texto) : null;
    if (c && typeof c.texto === 'string' && c.texto.trim()) return { texto: c.texto, sugerencias: c.sugerencias || [] };
  } catch (_) { /* sin corrección */ }
  return { texto, sugerencias: [] };
}

/** Voz F2: fichas «¿Dijiste…?» bajo la caja; una toca y se envía esa frase. */
function muestraSugerencias(inputField, sugerencias, onResult) {
  if (typeof document === 'undefined') return;
  quitaDuda(inputField);
  const caja = document.createElement('div');
  caja.className = 'voz-duda voz-sugerencias';
  caja.setAttribute('role', 'group');
  caja.setAttribute('aria-label', '¿Dijiste…?');
  const rotulo = document.createElement('span');
  rotulo.className = 'voz-sugerencias__rotulo';
  rotulo.textContent = '¿Dijiste…?';
  caja.appendChild?.(rotulo);
  for (const s of sugerencias) {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'voz-sugerencias__opcion';
    b.textContent = s;
    b.addEventListener('click', () => { quitaDuda(inputField); inputField.value = s; onResult(s); });
    caja.appendChild?.(b);
  }
  const ancla = inputField?.closest?.('.input-wrapper') || document.querySelector('.input-wrapper');
  ancla?.after?.(caja);
  hablaAviso('No estoy seguro de qué padecimiento dijiste. Elige una opción o corrige el texto.');
}

function startSTT(inputField) {
  if (!recognition || listening) return;
  borrador = inputField.value;
  recibido = false;
  cancelado = false;
  huboError = false;
  try {
    recognition.start();
  } catch (_) { inputField.value = borrador; /* already started */ }
}

const UMBRAL_DUDA = 0.55;
let borrador = '';
let recibido = false;
let huboError = false;
let placeholderOriginal = '';

/** Aviso en la barra de entrada, bajo la caja de texto; reemplaza al anterior. */
function avisoVoz(inputField, texto, clase = '') {
  if (typeof document === 'undefined') return;
  quitaDuda(inputField);
  const p = document.createElement('p');
  p.className = clase ? `voz-duda ${clase}` : 'voz-duda';
  p.setAttribute('role', 'status');
  p.textContent = texto;
  const ancla = inputField?.closest?.('.input-wrapper') || document.querySelector('.input-wrapper');
  ancla?.after?.(p);
}
function avisaDuda(inputField, conConfianzaBaja) {
  avisoVoz(inputField, conConfianzaBaja
    ? 'No estoy seguro de haber entendido. Revisa el texto y pulsa Enviar.'
    : 'Revisa lo que entendí y pulsa Enviar, o corrígelo antes.');
  inputField?.focus?.();
}
function quitaDuda(inputField) {
  if (typeof document === 'undefined') return;
  const barra = inputField?.closest?.('.input-bar') || document.querySelector('.input-bar');
  barra?.querySelectorAll('.voz-duda').forEach((x) => x.remove());
}

function muestraAvisoDictado(inputField) {
  const barra = inputField.closest('.input-bar');
  barra?.querySelector('.voz-privacidad')?.remove();
  const caja = document.createElement('div');
  caja.className = 'voz-privacidad';
  caja.setAttribute('role', 'dialog');
  caja.setAttribute('aria-labelledby', 'vozPrivacidadTitulo');
  caja.innerHTML = '<p id="vozPrivacidadTitulo" class="voz-privacidad__titulo">Antes de dictar</p>'
    + '<p class="voz-privacidad__texto"></p>'
    + '<div class="voz-privacidad__acciones">'
    + '<button type="button" class="voz-privacidad__si">Entendido, dictar</button>'
    + '<button type="button" class="voz-privacidad__no">Prefiero escribir</button></div>';
  caja.querySelector('.voz-privacidad__texto').textContent = AVISO_DICTADO;
  const cierra = () => { caja.remove(); inputField.focus(); };
  caja.querySelector('.voz-privacidad__si').addEventListener('click', () => {
    try { localStorage.setItem(AVISO_DICTADO_KEY, '1'); } catch (_) { /* storage bloqueado: se pregunta otra vez */ }
    caja.remove();
    startSTT(inputField);
  });
  caja.querySelector('.voz-privacidad__no').addEventListener('click', cierra);
  caja.addEventListener('keydown', (e) => { if (e.key === 'Escape') cierra(); });
  (inputField.closest('.input-wrapper') || inputField).after(caja);
  caja.querySelector('.voz-privacidad__si').focus();
}

function stopSTT(inputField) {
  listening = false;
  if (micBtn) {
    micBtn.classList.remove('mic-active');
    micBtn.setAttribute('aria-pressed', 'false');
    if (!micBtn.classList.contains('mic-bloqueado')) micBtn.title = 'Hablar';
  }
  if (inputField) inputField.placeholder = placeholderOriginal || inputField.placeholder;
  if (grabacion) { try { grabacion.detener(cancelado); } catch (_) { /* nada */ } }
  try { recognition?.stop(); } catch (_) { /* not started */ }
}

// ---------------------------------------------------------------------------
// Text-to-Speech (bot reads response aloud)
// ---------------------------------------------------------------------------

let preferredVoice = null;
let voiceReady = false;
// Preferencia de silencio persistida entre sesiones (localStorage).
const TTS_MUTE_KEY = 'epibot_tts_muted';
let ttsEnabled = true;
try { ttsEnabled = localStorage.getItem(TTS_MUTE_KEY) !== '1'; } catch (_) { /* storage bloqueado */ }
let ttsSpeaking = false;
let lastSpokenFromVoice = false;
let currentUtterance = null;

/** Mark that the current query came from voice input (auto-speak response). */
export function setVoiceQuery(isVoice) { lastSpokenFromVoice = isVoice; }
export function wasVoiceQuery() { return lastSpokenFromVoice; }

// ---------------------------------------------------------------------------
// Intelligent voice selection
// ---------------------------------------------------------------------------

/** Android escribe «es_MX»; el resto, «es-MX». */
export function normalizaLang(lang) { return String(lang || '').replace('_', '-'); }

/** Voz F1: el idioma manda (es-MX, luego es-US o es-419, luego es-ES); la calidad sólo desempata dentro de un idioma. */
function puntajeIdioma(lang) {
  const l = normalizaLang(lang).toLowerCase();
  if (l === 'es-mx') return 1000;
  if (l === 'es-us' || l === 'es-419') return 500;
  if (l === 'es-es') return 200;
  return l.startsWith('es') ? 100 : 0;
}

/** Score a voice for quality — higher = better. */
function scoreVoice(v) {
  const name = String(v.name || '').toLowerCase();
  let score = puntajeIdioma(v.lang);
  if (!score) return 0; // not Spanish

  // Google cloud voices are the most natural-sounding
  if (name.includes('google')) score += 80;

  // Microsoft Online voices (Edge) are also good
  if (name.includes('online') || name.includes('natural')) score += 70;

  // macOS premium voices
  if (name.includes('paulina')) score += 60;
  if (name.includes('monica') || name.includes('mónica')) score += 55;

  // Prefer non-novelty voices (Eddy, Flo, Rocko, etc. are robotic)
  const novelty = ['eddy', 'flo', 'grandma', 'grandpa', 'reed', 'rocko', 'sandy', 'shelley'];
  if (novelty.some(n => name.includes(n))) score -= 30;

  // Prefer female voices for assistant personality
  if (name.includes('female') || name.includes('mujer')) score += 5;

  return score;
}

function loadVoice() {
  if (!TTS_SUPPORTED) return;
  const voices = synth.getVoices();
  if (!voices.length) return;

  // Log all Spanish voices for debugging
  const spanishVoices = voices.filter(v => normalizaLang(v.lang).startsWith('es'));
  console.info('TTS voces disponibles (es*):', spanishVoices.map(v => `${v.name} [${v.lang}]`).join(', '));

  const mejor = eligeVoz(voices);
  if (mejor) {
    preferredVoice = mejor;
    console.info(`TTS voz seleccionada: "${mejor.name}" (${mejor.lang})`);
  }
  voiceReady = true;
}

/** La mejor voz en español de la lista, o null. */
export function eligeVoz(voices) {
  const scored = (voices || [])
    .map(v => ({ voice: v, score: scoreVoice(v) }))
    .filter(v => v.score > 0)
    .sort((a, b) => b.score - a.score);
  return scored.length ? scored[0].voice : null;
}

/** Ensure a voice is loaded before speaking. Returns the best available voice. */
function ensureVoice() {
  if (preferredVoice) return preferredVoice;
  // Voices might have loaded since init — retry
  loadVoice();
  if (preferredVoice) return preferredVoice;
  // Last resort: the best Spanish voice by language order
  const fallback = eligeVoz(synth.getVoices());
  if (fallback) {
    preferredVoice = fallback;
    console.info(`TTS fallback voz: "${fallback.name}" (${fallback.lang})`);
  }
  return preferredVoice;
}

// Voz F3: con la voz en la nube pedida, se pregunta al servidor si está activa antes del primer toque.
if (nubePedida()) estadoNube();

if (TTS_SUPPORTED) {
  loadVoice();
  synth.addEventListener('voiceschanged', loadVoice);
  setTimeout(loadVoice, 300);
  setTimeout(loadVoice, 1000);
}

// ---------------------------------------------------------------------------
// Clean text for TTS
// ---------------------------------------------------------------------------

function cleanForTTS(md) {
  return md
    .replace(/<!--.*?-->/gs, '')
    .replace(/\*\*([^*]+)\*\*/g, '$1')
    .replace(/\*([^*]+)\*/g, '$1')
    // Plan canónico 2.7: las cursivas con guion bajo (`_nota_`) se leían «guion bajo».
    .replace(/(^|[\s(«"])_([^_\n]+)_(?=$|[\s.,;:)»"])/gm, '$1$2')
    .replace(/`([^`]+)`/g, '$1')
    .replace(/\s+·\s+/g, ', ')
    .replace(/#{1,6}\s*/g, '')
    .replace(/^\s*>\s?/gm, '')
    .replace(/\|[^\n]+\|/g, '')
    .replace(/^\s*[-*]\s+/gm, ', ')
    .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
    .replace(/\n{2,}/g, '. ')
    .replace(/\n/g, ', ')
    .replace(/([.:;?!])\s*[.,]+/g, '$1')
    // Voz F1: separadores «---» y comas dobles de las listas no se leen.
    .replace(/(^|[\s.,])-{3,}(?=[\s.,]|$)/g, '$1')
    .replace(/,(\s*,)+/g, ',')
    .replace(/:\s*,\s*/g, ': ')
    .replace(/^[\s.,]+|[\s,]+$/g, '')
    .replace(/\s{2,}/g, ' ')
    .trim();
}

// ---------------------------------------------------------------------------
// Speak / Stop
// ---------------------------------------------------------------------------

/** Callbacks for UI updates when speech starts/stops. */
let onSpeakingChange = null;

/** Register a callback for speaking state changes. */
export function onSpeakingStateChange(cb) { onSpeakingChange = cb; }

let turnoArrancado = -1;
function setSpeaking(val) {
  ttsSpeaking = val;
  if (val) turnoArrancado = turnoLectura;
  if (onSpeakingChange) onSpeakingChange(val);
}

/**
 * Speak a markdown text aloud.
 * @param {string} markdown - The bot response in markdown
 * @param {HTMLElement} [speakerBtn] - Optional button to toggle animation
 */
/** Recorta en la última oración completa antes de `max` caracteres. */
function hastaOracion(texto, max) {
  if (texto.length <= max) return { texto, cortado: false };
  const corte = texto.slice(0, max);
  const fin = Math.max(corte.lastIndexOf('. '), corte.lastIndexOf('? '));
  return { texto: fin > max / 4 ? corte.slice(0, fin + 1) : `${corte.replace(/\s+\S*$/, '')}…`, cortado: true };
}

/** La frase de un contacto de ayuda (911 o Línea de la Vida): nunca se omite al hablar. Sin lookbehind (Safari < 16.4). */
function fraseContacto(md, prueba) {
  const linea = String(md).split('\n').find((l) => prueba(l));
  if (!linea) return '';
  const t = cleanForTTS(linea).replace(/^[,\s]+/, '');
  const f = (t.match(/[^.?!]+[.?!]*/g) || [t]).map((x) => x.trim()).find((x) => prueba(x)) || t;
  return /[.?!]$/.test(f) ? f : `${f}.`;
}
const frase911 = (md) => fraseContacto(md, tiene911);
const fraseLineaVida = (md) => fraseContacto(md, (x) => LINEA_VIDA.test(x));
/** Un control (repite el año anterior) lo dice siempre, también en la frase corta. */
const NO_VALIDADO = /no es un modelo validado/i;
const CLAUSULA_CONTROL = 'Confiabilidad baja: no es un modelo validado.';

/** Lo que nunca se omite al hablar: la cláusula del control, la Línea de la Vida y el 911, en ese orden. */
function obligatorios(md, texto) {
  const extra = [];
  if (NO_VALIDADO.test(md) && !/no (es un modelo )?validado/i.test(texto)) extra.push(CLAUSULA_CONTROL);
  const lv = LINEA_VIDA.test(md) && !LINEA_VIDA.test(texto) ? fraseLineaVida(md) : '';
  const e9 = tiene911(md) && !tiene911(`${texto} ${lv}`) ? frase911(md) : '';
  if (lv) extra.push(lv);
  if (e9) extra.push(e9);
  return extra.length ? ` ${extra.join(' ')}` : '';
}

const TABLA = /^\s*\|.*\|\s*$/m;
/** Una cifra que se dice: casos, porcentaje o un número entre paréntesis (no basta «4 semanas» ni el año). */
export const CIFRA = /\d[\d,.]*\s*(casos?|%)|\(\d[\d,.]*\)|:\s*\d[\d,.]*\b(?!\s*de\s+\w+\s+de\s+\d{4})/;
/** Notas del principio que no son la respuesta: cursivas (alias, lugar) o la interpretación del término («Tomo…», «Por…»). */
const esNota = (p) => p.split('\n').every((l) => /^\s*_.*_\s*$/.test(l)) || /^\s*(Tomo|Por) «/.test(p);

/**
 * Lo que se dice en voz alta. Tras una pregunta por voz, sólo el veredicto: lo que va antes de la primera lista, sin las notas
 * en cursiva del principio (alias, lugar) y, si no trae ninguna cifra, con la primera viñeta. Con el botón de escuchar, la
 * respuesta completa hasta 1,500 caracteres. En ambos casos se corta en una oración entera, se conserva siempre la frase del
 * 911 y se avisa si hay una tabla en pantalla (plan canónico 2.7).
 */
export function textoHablado(markdown, completo = false) {
  // Plan canónico 2.5, escalón 2: una ficha de cita trae su propio texto para la voz (rótulo, cita completa y 911).
  const voz = String(markdown).match(/<!--VOZ:([\s\S]*?)-->/);
  if (voz) {
    const r = hastaOracion(voz[1].trim(), completo ? 1500 : 900);
    // Voz F1: el 911 también queda fuera del corte en la rama de la ficha de cita.
    return `${r.texto}${obligatorios(`${voz[1]}\n${markdown}`, r.texto)}${r.cortado ? ' El resto está en pantalla.' : ''}`;
  }
  const md = String(markdown).split('<!--DETALLE-->')[0].replace(/<!--[\s\S]*?-->/g, '');
  const tabla = TABLA.test(md);
  // Voz F1: los contactos de ayuda y la cláusula del control se buscan en toda la respuesta, también en el detalle.
  const completa = String(markdown).replace(/<!--[\s\S]*?-->/g, '');
  const cierre = (texto, cortado) => {
    const ayuda = obligatorios(completa, texto);
    const aviso = tabla ? ' La tabla y el detalle están en pantalla.' : (cortado ? ` ${completo ? 'El resto' : 'El detalle'} está en pantalla.` : '');
    return `${texto}${ayuda}${aviso}`;
  };
  const todo = cleanForTTS(md);
  if (completo) {
    const r = hastaOracion(todo, 1500);
    return cierre(r.texto, r.cortado);
  }
  const parrafos = md.split(/\n\s*\n/).filter((x) => x.trim());
  let i = 0;
  while (i < parrafos.length - 1 && esNota(parrafos[i])) i++;
  const resto = parrafos.slice(i).join('\n\n');
  let veredicto = cleanForTTS(resto.split(/\n\s*[-*] /)[0]);
  // Sin cifra de casos, o si es sólo un título o termina en «:», se completa con la primera viñeta.
  if (!CIFRA.test(veredicto) || /:$/.test(veredicto) || !/[.?!]$/.test(veredicto)) {
    const item = resto.match(/\n\s*[-*] (.+)/);
    const unir = /[.?!]$/.test(veredicto) ? `${veredicto} ` : `${veredicto.replace(/[\s:.,]*$/, ':')} `;
    if (item) veredicto = `${unir}${cleanForTTS(item[1]).replace(/[^.?!]$/, '$&.')}`;
  }
  // Los paréntesis largos sin cifra (fuente, fecha de corte) se quedan en pantalla: la voz va al dato.
  veredicto = veredicto.replace(/\s*\(([^()]{40,})\)/g, (m, dentro) => (CIFRA.test(dentro) ? m : ''));
  const base = veredicto.length >= 40 ? veredicto : todo;
  const r = hastaOracion(base, 320);
  return cierre(r.texto, r.cortado || base !== todo);
}

let vozDesbloqueada = false;
/** iOS sólo deja hablar si la síntesis se inició dentro de un gesto: una frase muda en el toque la habilita. */
export function desbloqueaVoz() {
  // Voz F3: con la voz en la nube, el <audio> único se desbloquea en cada toque (iPhone).
  if (nubePedida()) desbloqueaAudio();
  if (!TTS_SUPPORTED || vozDesbloqueada) return;
  try {
    const u = new SpeechSynthesisUtterance(' ');
    u.volume = 0;
    synth.speak(u);
    vozDesbloqueada = true;
  } catch (_) { /* sin síntesis */ }
}

/** Ajuste de velocidad y tono por tipo de voz. */
function afina(utter, voice) {
  const name = String(voice?.name || '').toLowerCase();
  if (name.includes('google')) { utter.rate = 0.95; utter.pitch = 1.0; }
  else if (name.includes('paulina') || name.includes('monica') || name.includes('mónica')) { utter.rate = 0.92; utter.pitch = 1.05; }
  else { utter.rate = 0.9; utter.pitch = 1.02; }
}

// Voz F1: cada lectura tiene su turno. Los eventos de una lectura ya cancelada (llegan tarde, sobre todo en Chrome) no
// tocan el estado de la siguiente: eso hacía que el botón de detener desapareciera mientras la voz seguía hablando.
let turnoLectura = 0;
let botonLectura = null;
function marcaBoton(btn, leyendo) {
  if (!btn) return;
  btn.classList?.toggle?.('tts-speaking', leyendo);
  btn.setAttribute?.('aria-pressed', leyendo ? 'true' : 'false');
  const rotulo = leyendo ? 'Detener la lectura' : 'Escuchar respuesta';
  btn.setAttribute?.('aria-label', rotulo);
  btn.title = rotulo;
}

/**
 * Voz F3+: si la lectura automática no empezó a sonar a tiempo (iOS la bloquea fuera del toque), se calla y se avisa.
 * El reintento por voces tardías conserva el turno: `speak` lo vuelve a llamar con `reintento` y el mismo vigía sigue.
 */
let turnoVigilado = -1;
function vigilaArranque(turno, ms) {
  turnoVigilado = turno;
  setTimeout(() => {
    // Ya sonó (aunque haya terminado) o ya es otra lectura: nada que avisar.
    if (ttsSpeaking || turnoArrancado === turnoVigilado || turnoVigilado !== turnoLectura) return;
    turnoVigilado = -1;
    cancelaLectura();
    avisoVoz(globalThis.document?.getElementById?.('inputField'), AVISO_LECTURA_BLOQUEADA);
  }, ms);
}

/** Calla la lectura en curso. Separada de `speak`: detener nunca empieza otra lectura. */
export function cancelaLectura() {
  turnoLectura += 1;
  callaNube();
  if (TTS_SUPPORTED) { try { synth.cancel(); } catch (_) { /* sin síntesis */ } }
  marcaBoton(botonLectura, false);
  botonLectura = null;
  currentUtterance = null;
  if (ttsSpeaking) setSpeaking(false);
}

/** El botón «Escuchar» de la respuesta que se está leyendo, si lo hay (para devolverle el foco al detener). */
export function botonLeyendo() { return botonLectura; }

export const AVISO_LECTURA_BLOQUEADA = 'No pude leer la respuesta en voz alta. Toca «Escuchar» en la respuesta para oírla.';

/**
 * @param {{ completo?: boolean, reintento?: boolean, forzar?: boolean, automatica?: boolean }} opciones
 *   `forzar`: la persona pulsó «Escuchar»; suena aunque la voz automática esté en silencio.
 *   `automatica`: lectura tras una pregunta dictada; si no arranca (iPhone fuera del gesto), se avisa en pantalla.
 */
export function speak(markdown, speakerBtn, { completo = false, reintento = false, forzar = false, automatica = false } = {}) {
  const nube = nubePedida() && !!estadoConocido()?.activa;
  if ((!TTS_SUPPORTED && !nube) || (!ttsEnabled && !forzar)) return;

  cancelaLectura();

  const text = textoHablado(markdown, completo);
  if (!text) return;
  if (automatica && !reintento) vigilaArranque(turnoLectura, nube ? 5000 : 3000);
  else if (automatica && reintento && turnoVigilado === turnoLectura - 1) turnoVigilado = turnoLectura;

  if (nube) {
    // Voz F3: la nube lee las mismas oraciones; si falla a la mitad, el navegador sigue desde ahí.
    const partes = oraciones(paraVoz(text));
    const mio = turnoLectura;
    botonLectura = speakerBtn || null;
    leeNube(partes, {
      vigente: () => mio === turnoLectura,
      alEmpezar: () => { if (mio === turnoLectura) { setSpeaking(true); marcaBoton(botonLectura, true); } },
    }).then((i) => {
      if (mio !== turnoLectura) return;
      if (i >= partes.length) { marcaBoton(botonLectura, false); botonLectura = null; setSpeaking(false); return; }
      if (TTS_SUPPORTED && ensureVoice()) hablaNavegador(partes.slice(i), speakerBtn, ensureVoice());
      else { marcaBoton(botonLectura, false); botonLectura = null; setSpeaking(false); }
    });
    return;
  }

  // Ensure we have a Spanish voice — never speak in English
  const voice = ensureVoice();
  if (!voice) {
    if (synth.getVoices().length) { avisaSinVoz(); return; }
    // Las voces pueden cargar tarde: un reintento; si la lista sigue vacía (iOS), se habla con lang es-MX y el navegador
    // elige su voz en español.
    if (!reintento) {
      const turno = turnoLectura;
      setTimeout(() => { if (turno === turnoLectura) speak(markdown, speakerBtn, { completo, reintento: true, forzar, automatica }); }, 800);
      return;
    }
  }

  hablaNavegador(oraciones(paraVoz(text)), speakerBtn, voice);
}

/** Lee las oraciones con la síntesis del navegador, en cola y con el turno vigente. */
function hablaNavegador(partes, speakerBtn, voice) {
  if (!partes.length) return;
  const mio = turnoLectura;
  botonLectura = speakerBtn || null;
  let i = 0;
  const termina = () => {
    if (mio !== turnoLectura) return;
    marcaBoton(botonLectura, false);
    botonLectura = null;
    currentUtterance = null;
    setSpeaking(false);
  };
  const siguiente = () => {
    if (mio !== turnoLectura) return;
    if (i >= partes.length) { termina(); return; }
    const utter = new SpeechSynthesisUtterance(partes[i++]);
    if (voice) utter.voice = voice;
    utter.lang = voice ? normalizaLang(voice.lang) : 'es-MX';
    afina(utter, voice);
    utter.onstart = () => {
      if (mio !== turnoLectura || ttsSpeaking) return;
      setSpeaking(true);
      marcaBoton(botonLectura, true);
    };
    utter.onend = siguiente;
    // Un error de la síntesis termina la lectura (sin bucles); la cancelación propia ya cambió el turno.
    utter.onerror = termina;
    currentUtterance = utter;
    synth.speak(utter);
  };
  siguiente();
}

export const AVISO_SIN_VOZ = 'No puedo leer en voz alta: tu navegador no tiene instalada una voz en español. Puedes agregar una en la configuración de voz de tu sistema; las respuestas siguen en pantalla.';
let sinVozAvisado = false;
/** Voz F0: sin voz en español no se lee (nunca en inglés), pero se avisa una vez por sesión. */
function avisaSinVoz() {
  console.warn('TTS: no se encontró voz en español, omitiendo lectura');
  if (sinVozAvisado) return;
  sinVozAvisado = true;
  avisoVoz(document.getElementById('inputField'), AVISO_SIN_VOZ, 'voz-error');
}

/** Dice un aviso corto (errores del dictado) si la lectura está activa y hay voz en español. */
function hablaAviso(texto) {
  if (!TTS_SUPPORTED || !ttsEnabled || !texto) return;
  const voice = ensureVoice();
  if (!voice) return;
  try {
    cancelaLectura();
    const u = new SpeechSynthesisUtterance(paraVoz(texto));
    u.voice = voice;
    u.lang = normalizaLang(voice.lang);
    synth.speak(u);
  } catch (_) { /* sin síntesis: queda el aviso visible */ }
}

/** Stop any ongoing speech. */
export function stopSpeaking() { cancelaLectura(); }

// Voz F1: al ocultar la pestaña (cambio de app, bloqueo del teléfono) se calla la lectura y se cancela el dictado.
if (typeof document !== 'undefined' && typeof document.addEventListener === 'function') {
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') { cancelaLectura(); cancelaDictado(); }
  });
}

export function isSpeaking() { return ttsSpeaking; }

// ---------------------------------------------------------------------------
// Mute toggle
// ---------------------------------------------------------------------------

/** Toggle TTS on/off globally. Persists the choice. Returns new state. */
export function toggleMute() {
  ttsEnabled = !ttsEnabled;
  if (!ttsEnabled) stopSpeaking();
  try { localStorage.setItem(TTS_MUTE_KEY, ttsEnabled ? '0' : '1'); } catch (_) { /* storage bloqueado */ }
  return ttsEnabled;
}

export function isTTSEnabled() { return ttsEnabled; }
