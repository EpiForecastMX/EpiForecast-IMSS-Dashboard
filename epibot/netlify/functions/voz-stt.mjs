/**
 * voz-stt.mjs - Dictado en la nube del EpiBot, F3 (mesa de voz, 1-dic-2026).
 *
 * GET: estado ({ activa, proveedor }), para que el navegador decida si ofrece la voz en la nube.
 * POST: el audio crudo del dictado (Content-Type audio/*, cabecera X-Duracion-Ms), hasta 1 MB y 15 s. Devuelve
 * { texto, confianza }. El audio no se guarda ni se registra. Con cualquier fallo responde { respaldo: true } y el
 * navegador usa su propio dictado.
 */
import '../../js/release_catalog.js';
import {
  configuracion, nubeApagada, registraFalloNube, permitidoPorIp, ipDe, origenPermitido, costoStt, reservaGasto,
  almacenGasto, frasesDelCatalogo, transcribe, json, LIMITES,
} from '../lib/voz_nube.mjs';

export async function handler(req, { env = process.env, f = fetch, almacen = null } = {}) {
  const cfg = configuracion(env);
  if (req.method === 'GET') return json({ activa: cfg.activa && !nubeApagada(), proveedor: cfg.activa ? cfg.proveedor : null });
  if (req.method !== 'POST') return json({ error: 'método' }, 405);
  if (!origenPermitido(req)) return json({ error: 'origen' }, 403);
  if (!cfg.activa || nubeApagada()) return json({ respaldo: true }, 503);
  if (!permitidoPorIp(ipDe(req))) return json({ respaldo: true }, 429);
  const tipo = String(req.headers.get('content-type') || '').split(';')[0];
  if (!/^audio\//.test(tipo)) return json({ error: 'tipo' }, 415);
  const declarado = Number(req.headers.get('x-duracion-ms'));
  const ms = Number.isFinite(declarado) && declarado > 0 ? Math.min(declarado, LIMITES.msAudio) : LIMITES.msAudio;
  const audio = new Uint8Array(await req.arrayBuffer());
  if (!audio.length || audio.length > LIMITES.bytesAudio) return json({ error: 'tamaño' }, 413);
  if (!(await reservaGasto(almacen || (await almacenGasto()), costoStt(cfg.proveedor, ms), cfg.topeDiarioUsd))) {
    return json({ respaldo: true, motivo: 'tope' }, 503);
  }
  try {
    const r = await transcribe(cfg.proveedor, { audio, tipo, frases: frasesDelCatalogo() }, cfg, env, f);
    return json({ texto: r.texto, confianza: r.confianza });
  } catch (e) {
    const status = Number(e?.status) || 0;
    registraFalloNube(status);
    console.warn(`voz-stt: proveedor ${cfg.proveedor} respondió ${status || 'sin respuesta'}`);
    return json({ respaldo: true }, 502);
  }
}

export default (req) => handler(req);
