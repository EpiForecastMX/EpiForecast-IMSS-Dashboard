// Voz del EpiBot, F3 (mesa de voz, 1-dic-2026): voz en la nube detrás de `?voz=nube`, apagada hasta que el autor ponga
// las claves. Las llamadas a Google y Azure se prueban con respuestas falsas con la forma documentada de cada API.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { generateKeyPairSync } from 'node:crypto';

const raiz = new URL('../../', import.meta.url);
const leer = (ruta) => readFileSync(new URL(ruta, raiz), 'utf8');

const lib = await import('../netlify/lib/voz_nube.mjs');
const stt = await import('../netlify/functions/voz-stt.mjs');
const tts = await import('../netlify/functions/voz-tts.mjs');

const { privateKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
const CRED = JSON.stringify({ client_email: 'voz@proyecto.iam.gserviceaccount.com', project_id: 'proyecto-voz',
  private_key: privateKey.export({ type: 'pkcs8', format: 'pem' }) });
const ENV_GOOGLE = { VOZ_NUBE_ACTIVA: '1', VOZ_PROVEEDOR: 'google', GOOGLE_VOZ_CREDENCIALES: CRED };
const ENV_AZURE = { VOZ_NUBE_ACTIVA: '1', VOZ_PROVEEDOR: 'azure', AZURE_SPEECH_KEY: 'k', AZURE_SPEECH_REGION: 'southcentralus' };

/** Almacén de gasto en memoria con la interfaz de Netlify Blobs. */
const almacen = () => { const m = new Map(); return { m, get: async (k) => m.get(k) ?? null, setJSON: async (k, v) => { m.set(k, v); } }; };
const AUDIO = new Uint8Array([1, 2, 3, 4, 5, 6, 7, 8]);
const pideStt = (h = {}, cuerpo = AUDIO) => new Request('https://epiforecast.mx/.netlify/functions/voz-stt', {
  method: 'POST', headers: { 'Content-Type': 'audio/webm', 'X-Duracion-Ms': '4000', Origin: 'https://epiforecast.mx', ...h }, body: cuerpo,
});
const pideTts = (texto, h = {}) => new Request('https://epiforecast.mx/.netlify/functions/voz-tts', {
  method: 'POST', headers: { 'Content-Type': 'application/json', Origin: 'https://epiforecast.mx', ...h }, body: JSON.stringify({ texto }),
});

/** fetch falso: registra cada llamada y responde según la URL. */
function proveedorFalso(respuestas) {
  const llamadas = [];
  const f = async (url, op = {}) => {
    llamadas.push({ url: String(url), op });
    for (const [re, resp] of respuestas) if (re.test(String(url))) return typeof resp === 'function' ? resp(op, llamadas) : resp;
    throw new Error(`url inesperada ${url}`);
  };
  return { f, llamadas };
}
const jsonResp = (d, status = 200) => new Response(JSON.stringify(d), { status, headers: { 'Content-Type': 'application/json' } });
const TOKEN = [/oauth2\.googleapis\.com\/token/, () => jsonResp({ access_token: 'tok', expires_in: 3600 })];

test.beforeEach(() => lib._reiniciaNube());

// --- Apagada por omisión -----------------------------------------------------------------------------------------------
test('sin VOZ_NUBE_ACTIVA o sin claves, la nube está apagada y no se llama a nadie', async () => {
  const { f, llamadas } = proveedorFalso([]);
  for (const env of [{}, { VOZ_PROVEEDOR: 'google', GOOGLE_VOZ_CREDENCIALES: CRED }, { VOZ_NUBE_ACTIVA: '1', VOZ_PROVEEDOR: 'google' },
    { VOZ_NUBE_ACTIVA: '1', VOZ_PROVEEDOR: 'azure', AZURE_SPEECH_KEY: 'k' }]) {
    const g = await (await stt.handler(new Request('https://epiforecast.mx/.netlify/functions/voz-stt'), { env, f })).json();
    assert.deepEqual(g, { activa: false, proveedor: null });
    assert.equal((await stt.handler(pideStt(), { env, f, almacen: almacen() })).status, 503);
    assert.equal((await tts.handler(pideTts('Hola.'), { env, f, almacen: almacen() })).status, 503);
  }
  assert.equal(llamadas.length, 0);
});

test('activa con claves: GET dice el proveedor', async () => {
  const g = await (await stt.handler(new Request('https://epiforecast.mx/x'), { env: ENV_AZURE })).json();
  assert.deepEqual(g, { activa: true, proveedor: 'azure' });
});

// --- Google -------------------------------------------------------------------------------------------------------------
test('Google: token de cuenta de servicio y reconocimiento es-MX con chirp_3 y frases del catálogo', async () => {
  const { f, llamadas } = proveedorFalso([TOKEN, [/us-speech\.googleapis\.com\/v2\/projects\/proyecto-voz\/locations\/us\/recognizers\/_:recognize/,
    () => jsonResp({ results: [{ alternatives: [{ transcript: 'casos de dengue en Jalisco', confidence: 0.93 }] }] })]]);
  const r = await stt.handler(pideStt(), { env: ENV_GOOGLE, f, almacen: almacen() });
  assert.equal(r.status, 200);
  assert.deepEqual(await r.json(), { texto: 'casos de dengue en Jalisco', confianza: 0.93 });
  const jwt = new URLSearchParams(llamadas[0].op.body).get('assertion');
  assert.equal(jwt.split('.').length, 3);
  assert.equal(JSON.parse(Buffer.from(jwt.split('.')[1], 'base64url')).iss, 'voz@proyecto.iam.gserviceaccount.com');
  const cuerpo = JSON.parse(llamadas[1].op.body);
  assert.deepEqual(cuerpo.config.languageCodes, ['es-MX']);
  assert.equal(cuerpo.config.model, 'chirp_3');
  const frases = cuerpo.config.adaptation.phraseSets[0].inlinePhraseSet.phrases.map((p) => p.value);
  assert.ok(frases.includes('dengue') && frases.includes('Jalisco') && frases.length <= 400);
  assert.equal(Buffer.from(cuerpo.content, 'base64').length, AUDIO.length);
  assert.equal(llamadas[1].op.headers.Authorization, 'Bearer tok');
});

test('Google: si el modelo no admite la adaptación (400), un intento sin ella', async () => {
  let n = 0;
  const { f, llamadas } = proveedorFalso([TOKEN, [/recognize/, () => (++n === 1 ? jsonResp({ error: 'x' }, 400)
    : jsonResp({ results: [{ alternatives: [{ transcript: 'asma', confidence: 0.8 }] }] }))]]);
  const d = await (await stt.handler(pideStt(), { env: ENV_GOOGLE, f, almacen: almacen() })).json();
  assert.equal(d.texto, 'asma');
  assert.equal(JSON.parse(llamadas.at(-1).op.body).config.adaptation, undefined);
});

test('Google: la lectura sintetiza exactamente el texto recibido, en es-MX y MP3', async () => {
  const texto = 'Dengue en Veracruz: unos 1234 casos en las próximas 4 semanas.';
  const { f, llamadas } = proveedorFalso([TOKEN, [/texttospeech\.googleapis\.com\/v1\/text:synthesize/,
    () => jsonResp({ audioContent: Buffer.from('mp3').toString('base64') })]]);
  const r = await tts.handler(pideTts(texto), { env: ENV_GOOGLE, f, almacen: almacen() });
  assert.equal(r.status, 200);
  assert.equal(r.headers.get('content-type'), 'audio/mpeg');
  assert.equal(Buffer.from(await r.arrayBuffer()).toString(), 'mp3');
  const cuerpo = JSON.parse(llamadas.at(-1).op.body);
  assert.equal(cuerpo.input.text, texto);
  assert.equal(cuerpo.voice.languageCode, 'es-MX');
  assert.equal(cuerpo.audioConfig.audioEncoding, 'MP3');
});

// --- Azure --------------------------------------------------------------------------------------------------------------
test('Azure: transcripción rápida es-MX con lista de frases y la clave en cabecera', async () => {
  const { f, llamadas } = proveedorFalso([[/southcentralus\.api\.cognitive\.microsoft\.com\/speechtotext\/transcriptions:transcribe\?api-version=/,
    () => jsonResp({ combinedPhrases: [{ text: 'tos ferina en Puebla' }], phrases: [{ confidence: 0.7 }, { confidence: 0.9 }] })]]);
  const d = await (await stt.handler(pideStt(), { env: ENV_AZURE, f, almacen: almacen() })).json();
  assert.deepEqual(d, { texto: 'tos ferina en Puebla', confianza: 0.7 });
  const op = llamadas[0].op;
  assert.equal(op.headers['Ocp-Apim-Subscription-Key'], 'k');
  const def = JSON.parse(op.body.get('definition'));
  assert.deepEqual(def.locales, ['es-MX']);
  assert.ok(def.phraseList.phrases.includes('Puebla'));
  assert.equal(op.body.get('audio').size, AUDIO.length);
});

test('Azure: la lectura usa SSML con la voz es-MX y escapa el texto', async () => {
  const { f, llamadas } = proveedorFalso([[/southcentralus\.tts\.speech\.microsoft\.com\/cognitiveservices\/v1/, () => new Response(new Uint8Array([9, 9]))]]);
  const r = await tts.handler(pideTts('Casos <5 & "pocos".'), { env: ENV_AZURE, f, almacen: almacen() });
  assert.equal(r.status, 200);
  assert.equal(llamadas[0].op.body, '<speak version="1.0" xml:lang="es-MX"><voice name="es-MX-DaliaNeural">Casos &lt;5 &amp; &quot;pocos&quot;.</voice></speak>');
  assert.equal(llamadas[0].op.headers['X-Microsoft-OutputFormat'], 'audio-24khz-48kbitrate-mono-mp3');
});

// --- Gasto, fallos y límites --------------------------------------------------------------------------------------------
test('tope diario: al pasarlo no se llama al proveedor; sin almacén no se gasta (falla cerrado)', async () => {
  const { f, llamadas } = proveedorFalso([[/microsoft/, () => jsonResp({ combinedPhrases: [{ text: 'x' }], phrases: [] })]]);
  const a = almacen();
  const env = { ...ENV_AZURE, VOZ_TOPE_DIARIO_USD: '0.0005' };
  assert.equal((await stt.handler(pideStt(), { env, f, almacen: a })).status, 200); // 4 s ≈ US$0.0004
  const r = await stt.handler(pideStt(), { env, f, almacen: a });
  assert.equal(r.status, 503);
  assert.equal((await r.json()).motivo, 'tope');
  assert.equal(llamadas.length, 1);
  const roto = { get: async () => { throw new Error('blobs'); }, setJSON: async () => {} };
  assert.equal((await stt.handler(pideStt(), { env: ENV_AZURE, f, almacen: roto })).status, 503);
  assert.equal(await lib.reservaGasto(null, 0.001, 1), false);
});

test('un 402 del proveedor devuelve respaldo y apaga la nube cinco minutos', async () => {
  const { f, llamadas } = proveedorFalso([[/microsoft/, () => jsonResp({}, 402)]]);
  assert.equal((await stt.handler(pideStt(), { env: ENV_AZURE, f, almacen: almacen() })).status, 502);
  const g = await (await stt.handler(new Request('https://epiforecast.mx/x'), { env: ENV_AZURE })).json();
  assert.equal(g.activa, false);
  assert.equal((await tts.handler(pideTts('Hola.'), { env: ENV_AZURE, f, almacen: almacen() })).status, 503);
  assert.equal(llamadas.length, 1);
  assert.equal(lib.nubeApagada(Date.now() + 6 * 60e3), false);
});

test('límites: audio vacío, de más de 1 MB o de otro tipo; texto de más de 1,500 caracteres; otro origen; 30 por minuto', async () => {
  const env = ENV_AZURE;
  const { f } = proveedorFalso([[/microsoft/, () => jsonResp({ combinedPhrases: [{ text: 'x' }], phrases: [] })]]);
  assert.equal((await stt.handler(pideStt({}, new Uint8Array(0)), { env, f, almacen: almacen() })).status, 413);
  assert.equal((await stt.handler(pideStt({}, new Uint8Array(1_000_001)), { env, f, almacen: almacen() })).status, 413);
  assert.equal((await stt.handler(pideStt({ 'Content-Type': 'text/plain' }), { env, f, almacen: almacen() })).status, 415);
  assert.equal((await tts.handler(pideTts('a'.repeat(1501)), { env, f, almacen: almacen() })).status, 413);
  assert.equal((await stt.handler(pideStt({ Origin: 'https://otro-sitio.netlify.app' }), { env, f, almacen: almacen() })).status, 403);
  assert.equal((await stt.handler(pideStt({ Origin: 'https://deploy-preview-176--proyectointegradormna.netlify.app' }), { env, f, almacen: almacen() })).status, 200);
  lib._reiniciaNube();
  const estados = [];
  for (let i = 0; i < 31; i++) estados.push((await stt.handler(pideStt({ 'x-nf-client-connection-ip': '1.2.3.4' }), { env, f, almacen: almacen() })).status);
  assert.equal(estados.filter((s) => s === 200).length, 30);
  assert.equal(estados.at(-1), 429);
});

test('privacidad: ni el audio ni el texto llegan a los registros, ni en errores', async () => {
  const escrito = [];
  const orig = { log: console.log, warn: console.warn, error: console.error, info: console.info };
  for (const k of Object.keys(orig)) console[k] = (...a) => escrito.push(a.map(String).join(' '));
  try {
    const secreto = 'quiero saber de mi diagnostico de sifilis';
    const ok = proveedorFalso([[/microsoft/, () => jsonResp({ combinedPhrases: [{ text: secreto }], phrases: [] })]]);
    await stt.handler(pideStt(), { env: ENV_AZURE, f: ok.f, almacen: almacen() });
    await tts.handler(pideTts(secreto), { env: ENV_AZURE, f: proveedorFalso([[/microsoft/, () => new Response(new Uint8Array([1]))]]).f, almacen: almacen() });
    lib._reiniciaNube();
    await tts.handler(pideTts(secreto), { env: ENV_AZURE, f: proveedorFalso([[/microsoft/, () => jsonResp({ e: secreto }, 500)]]).f, almacen: almacen() });
  } finally { Object.assign(console, orig); }
  assert.ok(escrito.every((l) => !/sifilis|diagnostico/.test(l)), escrito.join('\n'));
  for (const f of ['epibot/netlify/functions/voz-stt.mjs', 'epibot/netlify/functions/voz-tts.mjs', 'epibot/netlify/lib/voz_nube.mjs']) {
    assert.doesNotMatch(leer(f), /console\.\w+\([^)]*(texto|audio|cuerpo|body)/, f);
  }
});

// --- Navegador ----------------------------------------------------------------------------------------------------------
test('cliente: ?voz=nube se recuerda en la pestaña, ?voz=navegador la quita y un fallo la apaga', async () => {
  const m = new Map();
  globalThis.sessionStorage = { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => m.set(k, String(v)), removeItem: (k) => m.delete(k) };
  const c = await import('../js/voz_nube.js');
  assert.equal(c.nubePedida(''), false);
  assert.equal(c.nubePedida('?voz=nube'), true);
  assert.equal(c.nubePedida(''), true);
  await assert.rejects(c.transcribeNube({ blob: new Blob([AUDIO]), ms: 1000, tipo: 'audio/webm' }, async () => jsonResp({ respaldo: true }, 503)));
  assert.equal(c.nubePedida(''), false, 'apagada tras el fallo');
  assert.equal(c.nubePedida('?voz=navegador'), false);
  assert.equal(c.nubePedida('?voz=nube'), true);
  assert.match(c.avisoNube('azure'), /Microsoft Azure/);
  assert.match(c.avisoNube('google'), /no la conserva/);
});

test('cliente: la lectura en la nube suena oración por oración y, si falla a la mitad, sigue con la voz del navegador', async () => {
  const m = new Map([['epibot_voz_nube', '1']]);
  globalThis.sessionStorage = { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => m.set(k, String(v)), removeItem: (k) => m.delete(k) };
  globalThis.localStorage = { getItem: () => null, setItem: () => {} };
  const hablado = [];
  const synth = { speak(u) { hablado.push(u); }, cancel() {}, getVoices: () => [{ name: 'Paulina', lang: 'es-MX' }], addEventListener() {} };
  globalThis.window = { speechSynthesis: synth };
  globalThis.SpeechSynthesisUtterance = class { constructor(t) { this.text = t; } };
  globalThis.document = { addEventListener() {}, getElementById: () => null, querySelector: () => null, createElement: () => ({ setAttribute() {}, classList: { add() {} } }) };
  globalThis.location = { search: '' };
  const sonados = [];
  globalThis.Audio = class {
    play() { sonados.push(this.src); setTimeout(() => this.onended?.(), 0); return Promise.resolve(); }
    pause() {}
  };
  globalThis.URL.createObjectURL = (b) => `blob:${b.size}`;
  let n = 0;
  globalThis.fetch = async (url, op = {}) => {
    if (String(url).endsWith('voz-stt') && op.method === 'GET') return jsonResp({ activa: true, proveedor: 'google' });
    n += 1;
    if (n >= 3) return jsonResp({ respaldo: true }, 502); // la tercera oración ya no llega
    return new Response(new Uint8Array(n), { headers: { 'Content-Type': 'audio/mpeg' } });
  };
  const c = await import('../js/voz_nube.js?lectura=1');
  const voz = await import('../js/voice.js?f3=lectura');
  await new Promise((r) => setTimeout(r, 10)); // estado del servidor
  const texto = `${'Primera oración con 1,234 casos. Segunda oración con 56 casos. Tercera oración. Cuarta oración. '.repeat(1)}`;
  voz.speak(texto, null, { completo: true });
  await new Promise((r) => setTimeout(r, 50));
  assert.equal(sonados.length, 2);
  assert.ok(hablado.length >= 1, 'el navegador sigue desde la oración que falló');
  assert.match(hablado.map((u) => u.text).join(' '), /Tercera/);
  assert.doesNotMatch(hablado.map((u) => u.text).join(' '), /Primera/);
  void c;
});

test('cliente: dictado en la nube de punta a punta, con aviso antes del primer envío y corte por silencio', async () => {
  const m = new Map([['epibot_voz_nube', '1']]);
  globalThis.sessionStorage = { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => m.set(k, String(v)), removeItem: (k) => m.delete(k) };
  const almacenLocal = new Map();
  globalThis.localStorage = { getItem: (k) => almacenLocal.get(k) ?? null, setItem: (k, v) => almacenLocal.set(k, v) };
  globalThis.location = { search: '' };
  // Un nodo mínimo para la barra de entrada.
  const nodo = (clase = '') => {
    const n = { className: clase, attrs: {}, hijos: [], handlers: {}, textContent: '', innerHTML: '', title: '',
      classList: { add: (c) => { n.className += ` ${c}`; }, remove: (c) => { n.className = n.className.replace(c, '').trim(); }, contains: (c) => n.className.includes(c) },
      setAttribute: (k, v) => { n.attrs[k] = String(v); }, removeAttribute: (k) => { delete n.attrs[k]; },
      addEventListener: (ev, fn) => { (n.handlers[ev] ||= []).push(fn); }, dispara: (ev) => (n.handlers[ev] || []).forEach((fn) => fn({})),
      focus() {}, remove() { if (n.padre) n.padre.hijos = n.padre.hijos.filter((h) => h !== n); } };
    const internos = {};
    n.querySelector = (sel) => (internos[sel] ||= nodo(sel.slice(1)));
    return n;
  };
  const barra = nodo('input-bar');
  const envoltura = nodo('input-wrapper');
  const campo = nodo();
  campo.value = '';
  campo.placeholder = 'Pregunta';
  envoltura.after = (x) => { x.padre = barra; barra.hijos.push(x); };
  campo.closest = (sel) => (sel === '.input-wrapper' ? envoltura : sel === '.input-bar' ? barra : null);
  barra.querySelectorAll = (sel) => barra.hijos.filter((h) => h.className.split(' ').includes(sel.slice(1)));
  barra.querySelector = (sel) => barra.querySelectorAll(sel)[0] || null;
  globalThis.document = { addEventListener() {}, getElementById: () => campo, querySelector: () => null, createElement: () => nodo() };
  globalThis.window = {}; // sin reconocimiento del navegador (como Firefox) y sin síntesis
  // Micrófono y grabadora falsos: voz durante 300 ms y luego silencio.
  const t0 = Date.now();
  let pistasDetenidas = 0;
  Object.defineProperty(globalThis, 'navigator', { configurable: true, value: { mediaDevices: { getUserMedia: async () => ({ getTracks: () => [{ stop: () => { pistasDetenidas += 1; } }] }) } } });
  globalThis.MediaRecorder = class {
    static isTypeSupported(t) { return t === 'audio/webm;codecs=opus'; }
    constructor() { this.state = 'inactive'; this.mimeType = 'audio/webm;codecs=opus'; }
    start() { this.state = 'recording'; }
    stop() { this.state = 'inactive'; this.ondataavailable?.({ data: new Blob([AUDIO]) }); this.onstop?.(); }
  };
  globalThis.AudioContext = class {
    createAnalyser() { return { fftSize: 1024, getFloatTimeDomainData(b) { b.fill(Date.now() - t0 < 300 ? 0.2 : 0); } }; }
    createMediaStreamSource() { return { connect() {} }; }
    close() {}
  };
  const pedidos = [];
  globalThis.fetch = async (url, op = {}) => {
    if (op.method === 'GET') return jsonResp({ activa: true, proveedor: 'azure' });
    pedidos.push(op);
    return jsonResp({ texto: 'casos de lepto spirosis en Veracruz', confianza: 0.9 });
  };
  // La lectura anterior apagó la nube en su instancia (como en una pestaña tras un fallo): esta prueba empieza de cero.
  (await import('../js/voz_nube.js?v=1'))._reiniciaNubeCliente();
  const voz = await import('../js/voice.js?f3=dictado');
  await new Promise((r) => setTimeout(r, 10));
  const enviados = [];
  const boton = nodo('mic-btn');
  const { corrigeDictado } = await import('../js/voz_correccion.js');
  voz.initSTT(boton, campo, (t) => enviados.push(t), { corrige: corrigeDictado });
  boton.dispara('click');
  const aviso = barra.hijos.find((h) => h.className === 'voz-privacidad');
  assert.ok(aviso, 'aparece el aviso de la voz en la nube antes del primer envío');
  assert.equal(pedidos.length, 0);
  aviso.querySelector('.voz-privacidad__si').dispara('click');
  assert.equal(almacenLocal.get('epibot_aviso_voz_nube_v1'), '1');
  await new Promise((r) => setTimeout(r, 2600)); // voz, 1.8 s de silencio y la respuesta
  assert.equal(pedidos.length, 1);
  assert.equal(pedidos[0].headers['Content-Type'], 'audio/webm');
  assert.ok(Number(pedidos[0].headers['X-Duracion-Ms']) >= 1800);
  assert.ok(pistasDetenidas >= 1, 'el micrófono se apaga al terminar');
  assert.deepEqual(enviados, ['casos de leptospirosis en Veracruz']);
});

test('CSP del EpiBot permite el audio de la nube (blob:) y el silencio que desbloquea iPhone (data:)', () => {
  assert.match(leer('epibot/index.html'), /media-src 'self' blob: data:/);
});

test('versiones de caché de F3', () => {
  assert.ok(Number((leer('epibot/js/app.js').match(/from '\.\/voice\.js\?v=(\d+)'/) || [])[1]) >= 11);
  assert.match(leer('epibot/js/voice.js'), /from '\.\/voz_nube\.js\?v=1'/);
  assert.ok(Number((leer('epibot/index.html').match(/js\/app\.js\?v=(\d+)/) || [])[1]) >= 285);
  assert.match(leer('epibot/package.json'), /"@netlify\/blobs"/);
});
