/**
 * voz_nube.js - Voz en la nube del EpiBot, lado del navegador (mesa de voz, F3, 1-dic-2026).
 *
 * Sólo se usa si la persona la pide con `?voz=nube` (se recuerda en la pestaña; `?voz=navegador` la quita), el servidor
 * dice que está activa (el autor puso las claves y `VOZ_NUBE_ACTIVA=1`) y, para dictar, la persona aceptó el aviso.
 * Cualquier fallo (red, tope, 402/429/5xx, tiempo límite) apaga la nube en esta pestaña y la voz vuelve al navegador.
 *
 * Dictado: `MediaRecorder` hasta 15 s; se detiene solo tras 1.8 s de silencio después de haber oído voz, o con el botón.
 * Lectura: cada oración se pide a voz-tts y suena en un único `<audio>` que se desbloquea en el toque (iPhone).
 */

const CLAVE_PEDIDA = 'epibot_voz_nube';
const CLAVE_CAIDA = 'epibot_voz_nube_caida';
export const AVISO_NUBE_KEY = 'epibot_aviso_voz_nube_v1';
const NOMBRES = { google: 'Google Cloud', azure: 'Microsoft Azure' };

/**
 * BORRADOR pendiente de la aprobación del autor (F3_PROPUESTA_draft_2026-12-01.md, 5.1). No se muestra a nadie mientras
 * la nube esté apagada en el servidor.
 */
export function avisoNube(proveedor) {
  return `Para entender mejor los nombres de enfermedades, esta opción envía la grabación de lo que dictes a ${NOMBRES[proveedor] || 'un proveedor de reconocimiento de voz'}, que la convierte en texto y no la conserva. EpiForecast-MX tampoco guarda tu audio ni lo que dictas. Lo que digas puede revelar información de salud: evita dictar nombres, datos personales o síntomas propios. Puedes usar el dictado del navegador o escribir en su lugar.`;
}

const ss = () => { try { return globalThis.sessionStorage || null; } catch (_) { return null; } };
const ls = () => { try { return globalThis.localStorage || null; } catch (_) { return null; } };

/** Lee `?voz=nube` / `?voz=navegador` y lo recuerda en la pestaña. */
export function nubePedida(busqueda = globalThis.location?.search || '') {
  const v = new URLSearchParams(busqueda).get('voz');
  const s = ss();
  if (v === 'nube') s?.setItem(CLAVE_PEDIDA, '1');
  if (v === 'navegador') { s?.removeItem(CLAVE_PEDIDA); s?.removeItem(CLAVE_CAIDA); }
  return s?.getItem(CLAVE_PEDIDA) === '1' && s?.getItem(CLAVE_CAIDA) !== '1';
}

/** Apaga la nube en esta pestaña tras un fallo. */
export function marcaCaida() { ss()?.setItem(CLAVE_CAIDA, '1'); estadoCache = { activa: false, proveedor: null }; }

export const puedeGrabar = () => typeof globalThis.MediaRecorder === 'function' && !!globalThis.navigator?.mediaDevices?.getUserMedia;

let estadoCache = null;
/** Estado del servidor, una vez por página. */
export async function estadoNube(f = globalThis.fetch) {
  if (estadoCache) return estadoCache;
  try {
    const r = await conTiempo(f('/.netlify/functions/voz-stt', { method: 'GET' }), 3000);
    const d = r.ok ? await r.json() : null;
    estadoCache = { activa: !!d?.activa, proveedor: d?.proveedor || null };
  } catch (_) {
    estadoCache = { activa: false, proveedor: null };
  }
  return estadoCache;
}
/** El último estado conocido, sin esperar (para decisiones síncronas en el toque). */
export const estadoConocido = () => estadoCache;
export function _reiniciaNubeCliente() { estadoCache = null; cacheAudio.clear(); }

export const avisoNubeAceptado = () => ls()?.getItem(AVISO_NUBE_KEY) === '1';
export const aceptaAvisoNube = () => { try { ls()?.setItem(AVISO_NUBE_KEY, '1'); } catch (_) { /* storage bloqueado */ } };

function conTiempo(promesa, ms) {
  return Promise.race([promesa, new Promise((_, no) => setTimeout(() => no(new Error('tiempo')), ms))]);
}

// --- Dictado -----------------------------------------------------------------------------------------------------------
const MAX_MS = 15_000;
const SILENCIO_MS = 1800;

/**
 * Graba hasta que la persona detiene, se cumplen 15 s o hay 1.8 s de silencio tras haber hablado.
 * @returns {Promise<{ detener: (cancelar?: boolean) => void, fin: Promise<{ blob: Blob, ms: number, tipo: string } | null> }>}
 */
export async function graba() {
  const flujo = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } });
  const tipo = ['audio/webm;codecs=opus', 'audio/mp4', 'audio/webm'].find((t) => MediaRecorder.isTypeSupported?.(t)) || '';
  const rec = new MediaRecorder(flujo, tipo ? { mimeType: tipo } : undefined);
  const trozos = [];
  const inicio = Date.now();
  let cancelado = false;
  let ctx = null;
  let vigia = null;
  rec.ondataavailable = (e) => { if (e.data?.size) trozos.push(e.data); };
  const apaga = () => {
    clearInterval(vigia);
    try { ctx?.close(); } catch (_) { /* nada */ }
    flujo.getTracks().forEach((t) => t.stop());
  };
  const fin = new Promise((resuelve) => {
    rec.onstop = () => {
      apaga();
      if (cancelado || !trozos.length) { resuelve(null); return; }
      const t = (rec.mimeType || tipo || 'audio/webm').split(';')[0];
      resuelve({ blob: new Blob(trozos, { type: t }), ms: Date.now() - inicio, tipo: t });
    };
  });
  const detener = (cancelar = false) => { cancelado = cancelado || cancelar; if (rec.state !== 'inactive') rec.stop(); };
  // Silencio: energía RMS del micrófono; sólo cuenta después de haber oído voz.
  try {
    const AC = globalThis.AudioContext || globalThis.webkitAudioContext;
    ctx = new AC();
    const an = ctx.createAnalyser();
    an.fftSize = 1024;
    ctx.createMediaStreamSource(flujo).connect(an);
    const buf = new Float32Array(an.fftSize);
    let oyoVoz = false;
    let callado = 0;
    vigia = setInterval(() => {
      an.getFloatTimeDomainData(buf);
      const rms = Math.sqrt(buf.reduce((s, x) => s + x * x, 0) / buf.length);
      if (rms > 0.02) { oyoVoz = true; callado = 0; } else if (oyoVoz) callado += 100;
      if (callado >= SILENCIO_MS || Date.now() - inicio >= MAX_MS) detener();
    }, 100);
  } catch (_) {
    vigia = setInterval(() => { if (Date.now() - inicio >= MAX_MS) detener(); }, 200);
  }
  rec.start();
  return { detener, fin };
}

/** Manda la grabación a voz-stt. Devuelve { texto, confianza } o lanza (y apaga la nube en la pestaña). */
export async function transcribeNube({ blob, ms, tipo }, f = globalThis.fetch) {
  try {
    const r = await conTiempo(f('/.netlify/functions/voz-stt', {
      method: 'POST', headers: { 'Content-Type': tipo, 'X-Duracion-Ms': String(Math.round(ms)) }, body: blob,
    }), 8000);
    const d = await r.json().catch(() => null);
    if (!r.ok || !d || typeof d.texto !== 'string') throw new Error('respaldo');
    return { texto: d.texto, confianza: Number(d.confianza) || 0 };
  } catch (e) {
    marcaCaida();
    throw e;
  }
}

// --- Lectura -----------------------------------------------------------------------------------------------------------
const SILENCIO_MP3 = 'data:audio/mpeg;base64,SUQzBAAAAAAAIlRTU0UAAAAOAAADTGF2ZjYyLjMuMTAwAAAAAAAAAAAAAAD/4zjAAAAAAAAAAAAASW5mbwAAAA8AAAAEAAAB+ACSkpKSkpKSkpKSkpKSkpKSkpKSkpKSkpK2tra2tra2tra2tra2tra2tra2tra2tra229vb29vb29vb29vb29vb29vb29vb29vb2/////////////////////////////////8AAAAATGF2YzYyLjExAAAAAAAAAAAAAAAAJAOgAAAAAAAAAfhBGl3hAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAD/4xjEAAAAA0gAAAAATEFNRTMuMTAwVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVX/4xjEOwAAA0gAAAAAVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVX/4xjEdgAAA0gAAAAAVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVX/4xjEsQAAA0gAAAAAVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVU=';
let reproductor = null;
let cortaActual = null;
const cacheAudio = new Map();

/** En el toque: un único <audio> reproduce un silencio para que iOS deje sonar las lecturas siguientes. */
export function desbloqueaAudio() {
  if (typeof Audio !== 'function') return;
  if (!reproductor) reproductor = new Audio();
  try {
    reproductor.src = SILENCIO_MP3;
    const p = reproductor.play?.();
    p?.catch?.(() => {});
  } catch (_) { /* sin audio */ }
}

/** Audio de una oración (caché por texto). Lanza si la nube falla o tarda más de 2.5 s. */
export async function audioDe(texto, f = globalThis.fetch) {
  if (cacheAudio.has(texto)) return cacheAudio.get(texto);
  try {
    const r = await conTiempo(f('/.netlify/functions/voz-tts', {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ texto }),
    }), 2500);
    if (!r.ok || !String(r.headers?.get?.('content-type') || '').startsWith('audio/')) throw new Error('respaldo');
    const url = URL.createObjectURL(await r.blob());
    cacheAudio.set(texto, url);
    return url;
  } catch (e) {
    marcaCaida();
    throw e;
  }
}

/**
 * Lee las oraciones en orden con el reproductor único. `vigente()` dice si la lectura sigue siendo la del turno.
 * Resuelve con el índice de la primera oración que no pudo sonar (partes.length si todas sonaron).
 */
export async function leeNube(partes, { vigente, alEmpezar }) {
  if (!reproductor && typeof Audio === 'function') reproductor = new Audio();
  if (!reproductor) return 0;
  let siguiente = audioDe(partes[0]);
  for (let i = 0; i < partes.length; i++) {
    let url;
    try { url = await siguiente; } catch (_) { return i; }
    if (!vigente()) return partes.length;
    if (i + 1 < partes.length) { siguiente = audioDe(partes[i + 1]); siguiente.catch(() => {}); }
    const ok = await new Promise((resuelve) => {
      cortaActual = () => resuelve(false);
      reproductor.onended = () => resuelve(true);
      reproductor.onerror = () => resuelve(false);
      reproductor.src = url;
      const p = reproductor.play();
      if (i === 0) alEmpezar?.();
      p?.catch?.(() => resuelve(false));
    });
    cortaActual = null;
    if (!ok) return vigente() ? i : partes.length;
  }
  return partes.length;
}

export function callaNube() {
  if (!reproductor) return;
  try { reproductor.onended = null; reproductor.onerror = null; reproductor.pause(); } catch (_) { /* nada */ }
  const corta = cortaActual;
  cortaActual = null;
  corta?.();
}
