/**
 * voz-tts.mjs - Lectura en la nube del EpiBot, F3 (mesa de voz, 1-dic-2026).
 *
 * POST { texto }: el texto hablado que ya preparó el navegador (voz_texto.js), una oración de hasta 1,500 caracteres.
 * Devuelve audio MP3. El servidor no cambia ni una palabra: el texto llega, se sintetiza y no se guarda. Con cualquier
 * fallo responde { respaldo: true } y el navegador lee con su propia voz.
 */
import {
  configuracion, nubeApagada, registraFalloNube, permitidoPorIp, ipDe, origenPermitido, costoTts, reservaGasto,
  almacenGasto, sintetiza, json, LIMITES,
} from '../lib/voz_nube.mjs';

export async function handler(req, { env = process.env, f = fetch, almacen = null } = {}) {
  const cfg = configuracion(env);
  if (req.method !== 'POST') return json({ error: 'método' }, 405);
  if (!origenPermitido(req)) return json({ error: 'origen' }, 403);
  if (!cfg.activa || nubeApagada()) return json({ respaldo: true }, 503);
  if (!permitidoPorIp(ipDe(req))) return json({ respaldo: true }, 429);
  let texto = '';
  try { texto = String((await req.json())?.texto ?? ''); } catch (_) { return json({ error: 'cuerpo' }, 400); }
  texto = texto.trim();
  if (!texto || texto.length > LIMITES.caracteresTts) return json({ error: 'tamaño' }, 413);
  if (!(await reservaGasto(almacen || (await almacenGasto()), costoTts(cfg.proveedor, texto.length), cfg.topeDiarioUsd))) {
    return json({ respaldo: true, motivo: 'tope' }, 503);
  }
  try {
    const audio = await sintetiza(cfg.proveedor, { texto }, cfg, env, f);
    if (!audio.length) throw Object.assign(new Error('vacío'), { status: 502 });
    return new Response(audio, { status: 200, headers: { 'Content-Type': 'audio/mpeg', 'Cache-Control': 'private, max-age=86400' } });
  } catch (e) {
    const status = Number(e?.status) || 0;
    registraFalloNube(status);
    console.warn(`voz-tts: proveedor ${cfg.proveedor} respondió ${status || 'sin respuesta'}`);
    return json({ respaldo: true }, 502);
  }
}

export default (req) => handler(req);
