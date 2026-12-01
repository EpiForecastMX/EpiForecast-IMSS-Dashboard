/**
 * voz_nube.mjs - Voz en la nube del EpiBot, F3 (mesa de voz, 1-dic-2026). Lo comparten voz-stt.mjs y voz-tts.mjs.
 *
 * Reglas (plan de voz, secciones 3 y 7):
 * - Apagada por omisión: sólo responde si el autor pone `VOZ_NUBE_ACTIVA=1` y las claves del proveedor en Netlify.
 * - El audio y el texto nunca se guardan ni se escriben en los registros; sólo se registran códigos de estado.
 * - El servidor no reescribe lo que se dice: sintetiza exactamente el texto hablado que manda el navegador (`voz_texto.js`).
 * - Tope diario de gasto en dólares (Netlify Blobs); si no se puede comprobar, no se gasta (falla cerrado).
 * - Un 402, 429 o 5xx del proveedor, o un tiempo límite, apagan la nube unos minutos: el navegador vuelve a su voz.
 *
 * Proveedores, elegidos con `VOZ_PROVEEDOR`:
 * - `google`: Speech-to-Text V2 (`GOOGLE_VOZ_MODELO`, por omisión chirp_3) y Text-to-Speech, con una cuenta de servicio
 *   en `GOOGLE_VOZ_CREDENCIALES` (JSON) y la ubicación en `GOOGLE_VOZ_UBICACION` (por omisión `us`).
 * - `azure`: transcripción rápida y voces neuronales, con `AZURE_SPEECH_KEY` y `AZURE_SPEECH_REGION`.
 * Las llamadas reales no se han probado contra los proveedores: no hay claves todavía. Las pruebas usan respuestas falsas
 * con la forma documentada de cada API.
 */
import { createSign } from 'node:crypto';

/** Precios de lista revisados el 1-dic-2026 (US$); sólo sirven para el tope, no para facturar. */
export const PRECIOS = {
  google: { sttPorMinuto: 0.016, ttsPorMillon: 16 },
  azure: { sttPorMinuto: 0.36 / 60, ttsPorMillon: 16 },
};
export const LIMITES = { bytesAudio: 1_000_000, msAudio: 15_000, caracteresTts: 1500, porIpMinuto: 30 };

export function configuracion(env = process.env) {
  const proveedor = env.VOZ_PROVEEDOR === 'azure' ? 'azure' : env.VOZ_PROVEEDOR === 'google' ? 'google' : null;
  const claves = proveedor === 'google' ? !!env.GOOGLE_VOZ_CREDENCIALES
    : proveedor === 'azure' ? !!(env.AZURE_SPEECH_KEY && env.AZURE_SPEECH_REGION) : false;
  const tope = Number(env.VOZ_TOPE_DIARIO_USD);
  return {
    activa: env.VOZ_NUBE_ACTIVA === '1' && !!proveedor && claves,
    proveedor,
    topeDiarioUsd: Number.isFinite(tope) && tope > 0 ? tope : 0.8, // ≈ US$25 al mes
    google: {
      ubicacion: env.GOOGLE_VOZ_UBICACION || 'us',
      modelo: env.GOOGLE_VOZ_MODELO || 'chirp_3',
      voz: env.GOOGLE_VOZ_TTS || '',
      adaptacion: env.GOOGLE_VOZ_ADAPTACION !== '0',
    },
    azure: { region: env.AZURE_SPEECH_REGION || '', voz: env.AZURE_VOZ_TTS || 'es-MX-DaliaNeural' },
  };
}

// --- Interruptor del proveedor (como proveedor.mjs del RAG) -------------------------------------------------------------
let apagadaHasta = 0;
export function nubeApagada(ahora = Date.now()) { return ahora < apagadaHasta; }
/** 401/403/402 apagan cinco minutos; 429, 5xx y tiempo límite, uno. */
export function registraFalloNube(status, ahora = Date.now()) {
  if ([401, 402, 403].includes(status)) apagadaHasta = ahora + 5 * 60e3;
  else if (status === 429 || status >= 500 || status === 0) apagadaHasta = ahora + 60e3;
}
export function _reiniciaNube() { apagadaHasta = 0; porIp.clear(); tokenGoogle = null; }

// --- Límite por dirección IP (en memoria de la instancia) ----------------------------------------------------------------
const porIp = new Map();
export function permitidoPorIp(ip, ahora = Date.now()) {
  const clave = String(ip || 'desconocida');
  const lista = (porIp.get(clave) || []).filter((t) => ahora - t < 60e3);
  if (lista.length >= LIMITES.porIpMinuto) { porIp.set(clave, lista); return false; }
  lista.push(ahora);
  porIp.set(clave, lista);
  return true;
}

// --- Tope diario de gasto -------------------------------------------------------------------------------------------------
export const costoStt = (proveedor, ms) => (PRECIOS[proveedor].sttPorMinuto * Math.max(ms, 1000)) / 60_000;
export const costoTts = (proveedor, caracteres) => (PRECIOS[proveedor].ttsPorMillon * caracteres) / 1e6;

/**
 * Suma `costo` al gasto del día si cabe en el tope. `almacen` es un store de Netlify Blobs (get/setJSON) o un falso.
 * Sin almacén o con error, devuelve false: sin poder contar, no se gasta.
 */
export async function reservaGasto(almacen, costo, tope, hoy = new Date().toISOString().slice(0, 10)) {
  if (!almacen) return false;
  try {
    const actual = (await almacen.get(`gasto-${hoy}`, { type: 'json' })) || { usd: 0 };
    const nuevo = Number(actual.usd || 0) + costo;
    if (nuevo > tope) return false;
    await almacen.setJSON(`gasto-${hoy}`, { usd: nuevo });
    return true;
  } catch (_) {
    return false;
  }
}

export async function almacenGasto() {
  try {
    const { getStore } = await import('@netlify/blobs');
    return getStore('voz-gasto');
  } catch (_) {
    return null;
  }
}

// --- Vocabulario para sesgar el reconocimiento ----------------------------------------------------------------------------
const ESTADOS = ['Aguascalientes', 'Baja California', 'Baja California Sur', 'Campeche', 'Coahuila', 'Colima', 'Chiapas',
  'Chihuahua', 'Ciudad de México', 'Durango', 'Guanajuato', 'Guerrero', 'Hidalgo', 'Jalisco', 'Estado de México',
  'Michoacán', 'Morelos', 'Nayarit', 'Nuevo León', 'Oaxaca', 'Puebla', 'Querétaro', 'Quintana Roo', 'San Luis Potosí',
  'Sinaloa', 'Sonora', 'Tabasco', 'Tamaulipas', 'Tlaxcala', 'Veracruz', 'Yucatán', 'Zacatecas'];

/** Nombres de padecimientos publicados y estados: hasta 400 frases cortas. */
export function frasesDelCatalogo(catalogo = globalThis.EPI_CATALOGO) {
  const nombres = ['depresión', 'Parkinson', 'Alzheimer', 'dengue'];
  for (const r of catalogo?.releases || []) {
    for (const n of [r.nombreCorto, r.consulta]) if (n && n.length <= 60) nombres.push(n);
  }
  return [...new Set([...nombres, ...ESTADOS])].slice(0, 400);
}

// --- Google ---------------------------------------------------------------------------------------------------------------
let tokenGoogle = null;
const b64url = (x) => Buffer.from(x).toString('base64').replace(/=+$/, '').replace(/\+/g, '-').replace(/\//g, '_');

/** Token OAuth de la cuenta de servicio (JWT firmado RS256), en caché hasta un minuto antes de vencer. */
export async function tokenDeGoogle(credenciales, f = fetch, ahora = Date.now()) {
  if (tokenGoogle && tokenGoogle.vence - 60e3 > ahora) return tokenGoogle.valor;
  const cred = typeof credenciales === 'string' ? JSON.parse(credenciales) : credenciales;
  const iat = Math.floor(ahora / 1000);
  const cabeza = b64url(JSON.stringify({ alg: 'RS256', typ: 'JWT' }));
  const cuerpo = b64url(JSON.stringify({ iss: cred.client_email, scope: 'https://www.googleapis.com/auth/cloud-platform',
    aud: 'https://oauth2.googleapis.com/token', iat, exp: iat + 3600 }));
  const firma = createSign('RSA-SHA256').update(`${cabeza}.${cuerpo}`).sign(cred.private_key);
  const jwt = `${cabeza}.${cuerpo}.${b64url(firma)}`;
  const r = await f('https://oauth2.googleapis.com/token', {
    method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: `grant_type=${encodeURIComponent('urn:ietf:params:oauth:grant-type:jwt-bearer')}&assertion=${jwt}`,
  });
  if (!r.ok) throw Object.assign(new Error('token'), { status: r.status });
  const d = await r.json();
  tokenGoogle = { valor: d.access_token, vence: ahora + Number(d.expires_in || 3600) * 1000 };
  return tokenGoogle.valor;
}

export async function transcribeGoogle({ audio, frases }, cfg, env, f = fetch) {
  const cred = JSON.parse(env.GOOGLE_VOZ_CREDENCIALES);
  const token = await tokenDeGoogle(cred, f);
  const { ubicacion, modelo, adaptacion } = cfg.google;
  const host = ubicacion === 'global' ? 'speech.googleapis.com' : `${ubicacion}-speech.googleapis.com`;
  const url = `https://${host}/v2/projects/${cred.project_id}/locations/${ubicacion}/recognizers/_:recognize`;
  const pide = async (conFrases) => f(url, {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      config: {
        autoDecodingConfig: {}, languageCodes: ['es-MX'], model: modelo,
        ...(conFrases ? { adaptation: { phraseSets: [{ inlinePhraseSet: { phrases: frases.map((value) => ({ value, boost: 10 })) } }] } } : {}),
      },
      content: Buffer.from(audio).toString('base64'),
    }),
  });
  let r = await pide(adaptacion && frases.length > 0);
  // Si el modelo no admite la adaptación (400), un intento sin ella.
  if (r.status === 400 && adaptacion) r = await pide(false);
  if (!r.ok) throw Object.assign(new Error('stt'), { status: r.status });
  const d = await r.json();
  const alt = (d.results || []).map((x) => x.alternatives?.[0]).filter(Boolean);
  return {
    texto: alt.map((a) => a.transcript || '').join(' ').replace(/\s+/g, ' ').trim(),
    confianza: alt.length ? Math.min(...alt.map((a) => Number(a.confidence ?? 0))) : 0,
  };
}

export async function sintetizaGoogle({ texto }, cfg, env, f = fetch) {
  const token = await tokenDeGoogle(env.GOOGLE_VOZ_CREDENCIALES, f);
  const r = await f('https://texttospeech.googleapis.com/v1/text:synthesize', {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      input: { text: texto },
      voice: { languageCode: 'es-MX', ...(cfg.google.voz ? { name: cfg.google.voz } : {}) },
      audioConfig: { audioEncoding: 'MP3' },
    }),
  });
  if (!r.ok) throw Object.assign(new Error('tts'), { status: r.status });
  const d = await r.json();
  return Buffer.from(d.audioContent || '', 'base64');
}

// --- Azure ----------------------------------------------------------------------------------------------------------------
export async function transcribeAzure({ audio, tipo, frases }, cfg, env, f = fetch) {
  const url = `https://${cfg.azure.region}.api.cognitive.microsoft.com/speechtotext/transcriptions:transcribe?api-version=2024-11-15`;
  const form = new FormData();
  form.append('audio', new Blob([audio], { type: tipo || 'audio/webm' }), 'dictado');
  form.append('definition', JSON.stringify({ locales: ['es-MX'], ...(frases.length ? { phraseList: { phrases: frases } } : {}) }));
  const r = await f(url, { method: 'POST', headers: { 'Ocp-Apim-Subscription-Key': env.AZURE_SPEECH_KEY }, body: form });
  if (!r.ok) throw Object.assign(new Error('stt'), { status: r.status });
  const d = await r.json();
  const frasesOut = d.phrases || [];
  return {
    texto: String(d.combinedPhrases?.[0]?.text || '').trim(),
    confianza: frasesOut.length ? Math.min(...frasesOut.map((p) => Number(p.confidence ?? 0))) : 0,
  };
}

const escapaXml = (t) => String(t).replace(/[<>&'"]/g, (c) => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', "'": '&apos;', '"': '&quot;' }[c]));

export async function sintetizaAzure({ texto }, cfg, env, f = fetch) {
  const ssml = `<speak version="1.0" xml:lang="es-MX"><voice name="${escapaXml(cfg.azure.voz)}">${escapaXml(texto)}</voice></speak>`;
  const r = await f(`https://${cfg.azure.region}.tts.speech.microsoft.com/cognitiveservices/v1`, {
    method: 'POST',
    headers: {
      'Ocp-Apim-Subscription-Key': env.AZURE_SPEECH_KEY, 'Content-Type': 'application/ssml+xml',
      'X-Microsoft-OutputFormat': 'audio-24khz-48kbitrate-mono-mp3', 'User-Agent': 'EpiBot',
    },
    body: ssml,
  });
  if (!r.ok) throw Object.assign(new Error('tts'), { status: r.status });
  return Buffer.from(await r.arrayBuffer());
}

export const transcribe = (prov, ...a) => (prov === 'azure' ? transcribeAzure(...a) : transcribeGoogle(...a));
export const sintetiza = (prov, ...a) => (prov === 'azure' ? sintetizaAzure(...a) : sintetizaGoogle(...a));

/** Respuesta JSON sin caché. */
export function json(cuerpo, status = 200) {
  return new Response(JSON.stringify(cuerpo), { status, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' } });
}

export const ipDe = (req) => req.headers.get('x-nf-client-connection-ip') || req.headers.get('x-forwarded-for')?.split(',')[0]?.trim() || '';

/** Sólo el EpiBot del mismo sitio: una petición con Origin de otro dominio se rechaza. */
export function origenPermitido(req) {
  const origen = req.headers.get('origin');
  if (!origen) return true;
  try {
    const h = new URL(origen).host;
    return h === new URL(req.url).host || /^(www\.)?epiforecast\.mx$|^(deploy-preview-\d+--)?proyectointegradormna\.netlify\.app$|^localhost(:\d+)?$/.test(h);
  } catch (_) { return false; }
}
