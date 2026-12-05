/**
 * visitas.mjs — lógica del contador de visitas del sitio (mesa del 4-dic-2026).
 *
 * El almacén (Netlify Blobs «visitas») guarda una sola clave con {total, desde}: ningún dato de la persona (sin IP,
 * sin cookies, sin ruta visitada). El incremento usa escritura condicional por ETag: si otra petición escribió antes,
 * `setJSON` responde `modified: false` y se relee y reintenta; así no se pierden incrementos concurrentes.
 */

export const CLAVE = 'total';
export const ORIGENES = new Set(['https://epiforecast.mx', 'https://www.epiforecast.mx']);
export const INTENTOS = 6;

const espera = (ms) => new Promise((r) => setTimeout(r, ms));
const normaliza = (v) => ({ total: Math.max(0, Math.trunc(Number(v?.total) || 0)), desde: typeof v?.desde === 'string' ? v.desde : null });

/** Fecha AAAA-MM-DD en Ciudad de México (la del sitio), para registrar el día de activación. */
export function hoyCdmx(ahora = new Date()) {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Mexico_City', year: 'numeric', month: '2-digit', day: '2-digit' }).format(ahora);
}

/** Suma una visita con escritura condicional. Devuelve {total, desde} o null si se agotan los intentos. */
export async function incrementa(almacen, hoy, { intentos = INTENTOS, pausa = espera, azar = Math.random } = {}) {
  for (let i = 0; i < intentos; i += 1) {
    const actual = await almacen.getWithMetadata(CLAVE, { type: 'json', consistency: 'strong' });
    let nuevo, r;
    if (!actual) {
      nuevo = { total: 1, desde: hoy };
      r = await almacen.setJSON(CLAVE, nuevo, { onlyIfNew: true });
    } else {
      const v = normaliza(actual.data);
      nuevo = { total: v.total + 1, desde: v.desde || hoy };
      r = await almacen.setJSON(CLAVE, nuevo, { onlyIfMatch: actual.etag });
    }
    if (r && r.modified) return nuevo;
    await pausa(10 + Math.floor(azar() * 40 * (i + 1)));
  }
  return null;
}

/** Lectura del total (sólo lectura). */
export async function lee(almacen) {
  return normaliza(await almacen.get(CLAVE, { type: 'json', consistency: 'strong' }));
}

/** El POST sólo se acepta desde el sitio de producción (Origin exacto; nunca `null` ni ausente). */
export function origenValido(req) {
  return ORIGENES.has(String(req.headers.get('origin') || ''));
}

export function respuesta(cuerpo, status = 200, { cacheable = false } = {}) {
  const headers = {
    'Content-Type': 'application/json; charset=utf-8',
    'X-Content-Type-Options': 'nosniff',
    'Cache-Control': cacheable ? 'public, max-age=60' : 'no-store',
  };
  // La CDN de Netlify guarda la lectura 5 minutos: muchas páginas vistas cuestan una sola invocación.
  if (cacheable) headers['Netlify-CDN-Cache-Control'] = 'public, s-maxage=300, stale-while-revalidate=600';
  return new Response(cuerpo == null ? null : JSON.stringify(cuerpo), { status, headers });
}
