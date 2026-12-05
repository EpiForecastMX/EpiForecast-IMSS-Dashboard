/**
 * visitas.mjs - Contador de visitas del sitio (mesa del 4-dic-2026).
 *
 * GET: {total, desde} (sólo lectura; la CDN lo guarda 5 min).
 * POST sin cuerpo, sólo con Origin de epiforecast.mx: suma una visita y devuelve {total, desde}.
 * Lo llama assets/site/site-nav.js una vez por sesión del navegador. Interruptor: VISITAS_APAGADO=1.
 * No lee ni guarda IP, cookies ni la página visitada.
 */
import { hoyCdmx, incrementa, lee, origenValido, respuesta } from '../lib/visitas.mjs';

async function almacenVisitas() {
  const { getStore } = await import('@netlify/blobs');
  return getStore({ name: 'visitas', consistency: 'strong' });
}

export async function handler(req, { env = process.env, almacen = null } = {}) {
  if (env.VISITAS_APAGADO === '1') return respuesta(null, 204);
  if (req.method !== 'GET' && req.method !== 'POST') {
    const r = respuesta({ error: 'método' }, 405);
    r.headers.set('Allow', 'GET, POST');
    return r;
  }
  if (req.method === 'POST' && !origenValido(req)) return respuesta({ error: 'origen' }, 403);
  let store;
  try {
    store = almacen || (await almacenVisitas());
  } catch (_) {
    return respuesta({ error: 'almacén' }, 503);
  }
  try {
    if (req.method === 'GET') return respuesta(await lee(store), 200, { cacheable: true });
    const r = await incrementa(store, hoyCdmx());
    return r ? respuesta(r) : respuesta({ error: 'ocupado' }, 503);
  } catch (e) {
    console.warn(`visitas: ${e?.name || 'error'}`);
    return respuesta({ error: 'almacén' }, 503);
  }
}

export default (req) => handler(req);
