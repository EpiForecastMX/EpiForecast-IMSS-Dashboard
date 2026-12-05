/**
 * voz_correccion.js - Corrección del texto dictado antes de enviarlo (mesa de voz, F2, 1-dic-2026).
 *
 * El corrector ortográfico del EpiBot (corrector.js) ya arregla erratas de lo escrito. El dictado comete además errores
 * propios: parte una palabra rara en dos («lepto spirosis», «Aguas calientes») o escribe una palabra de crisis como suena
 * («zuicidarme»). Esta capa, aplicada sólo a lo dictado:
 *   1. Nunca toca una frase que ya es de crisis.
 *   2. Une palabras partidas si juntas forman un padecimiento, un estado o una palabra de crisis del catálogo.
 *   3. Corrige por sonido (clave fonética, destino único) sólo hacia palabras de crisis: llevar una frase hacia la
 *      respuesta de ayuda es seguro; llevar una frase de riesgo hacia un padecimiento, nunca.
 *   4. Si al final no hay padecimiento ni estado reconocibles pero una palabra se parece a varios padecimientos, propone
 *      fichas «¿Dijiste…?» en lugar de adivinar.
 * El resto (erratas de padecimientos y estados) lo sigue haciendo el corrector del EpiBot sobre la frase ya enviada.
 */
import { ALIAS_LEGACY, ALIAS_RELEASES, RELEASES, noModeladas, respuestaCrisis } from './release_config.js?v=63';
import { norm, detectEntities } from './entities.js?v=90';
import { claveFonetica, distancia, corrigeTexto, NUNCA_CORREGIR } from './corrector.js?v=1';

const ESTADOS = ['aguascalientes', 'baja california', 'baja california sur', 'campeche', 'coahuila', 'colima', 'chiapas',
  'chihuahua', 'ciudad de mexico', 'durango', 'guanajuato', 'guerrero', 'hidalgo', 'jalisco', 'estado de mexico', 'michoacan',
  'morelos', 'nayarit', 'nuevo leon', 'oaxaca', 'puebla', 'queretaro', 'quintana roo', 'san luis potosi', 'sinaloa', 'sonora',
  'tabasco', 'tamaulipas', 'tlaxcala', 'veracruz', 'yucatan', 'zacatecas', 'cdmx', 'edomex'];

/** Palabras de crisis: destino de la corrección por sonido y de la unión de palabras partidas. */
export const PALABRAS_CRISIS = ['suicidarme', 'suicidarse', 'suicidar', 'suicidio', 'suicida', 'quitarme', 'quitarse', 'quitar',
  'quiero', 'quiere', 'quisiera', 'vivir', 'viviendo', 'vivo', 'viva', 'morir', 'morirme', 'muerto', 'muerta', 'matar',
  'matarme', 'matarse', 'hacerme', 'lastimarme', 'cortarme', 'acabar', 'existir', 'desaparecer', 'encuentro', 'sentido',
  'aguanto', 'pensando', 'pastillas', 'aventar', 'ahorcarme', 'envenenarme'];

/** Señales de una frase de riesgo: con ellas no se corrige nada hacia un padecimiento. */
const RIESGO = /suicid|matar|morir|muert|vivir|la vida|dano|lastim|cortar|desaparec|existir|pastillas|ahorc|colgar|aventar|envenen/;

let vocabulario = null;
/** Palabras sueltas de padecimientos y estados (normalizadas, de seis letras o más) y su clave fonética. */
function vocab() {
  if (vocabulario) return vocabulario;
  const frases = [...Object.keys(ALIAS_LEGACY || {}), ...(ALIAS_RELEASES instanceof Map ? [...ALIAS_RELEASES.keys()] : Object.keys(ALIAS_RELEASES || {})),
    ...RELEASES.map((r) => norm(r.nombre || '')), ...(Array.isArray(noModeladas) ? noModeladas : []), ...ESTADOS];
  const pads = new Set();
  for (const f of frases) for (const w of norm(f).split(/[^a-z0-9ñ]+/)) if (w.length >= 6 && !/\d/.test(w)) pads.add(w);
  for (const e of ESTADOS) for (const w of e.split(' ')) pads.delete(w);
  const estados = new Set(ESTADOS.flatMap((e) => e.split(' ')).filter((w) => w.length >= 6));
  const crisis = new Set(PALABRAS_CRISIS);
  const todas = new Set([...pads, ...estados, ...crisis]);
  const claves = new Map();
  for (const w of todas) {
    const k = claveFonetica(w);
    claves.set(k, claves.has(k) && claves.get(k) !== w ? null : w); // null: dos destinos suenan igual
  }
  vocabulario = { pads, estados, crisis, todas, claves };
  return vocabulario;
}

/** El destino de una palabra unida: idéntica a una del vocabulario o con la misma clave fonética y destino único. */
function destinoDe(junta, permitidas) {
  if (junta.length < 6) return null;
  if (permitidas.has(junta)) return junta;
  const d = vocab().claves.get(claveFonetica(junta));
  return d && permitidas.has(d) ? d : null;
}

const esCrisis = (t) => !!respuestaCrisis(norm(t), []);

/**
 * @param {string} texto - lo que entregó el reconocimiento de voz
 * @returns {{ texto: string, cambios: Array<{ de: string, a: string }>, sugerencias: string[] }}
 */
export function corrigeDictado(texto) {
  const original = String(texto ?? '').trim();
  const salida = { texto: original, cambios: [], sugerencias: [] };
  if (!original || esCrisis(original)) return salida;
  const v = vocab();
  const riesgo = RIESGO.test(norm(original));
  const permitidas = riesgo ? v.crisis : v.todas;

  // 1b. Siglas y nombres de estado como salen del dictado.
  const deletreado = original.replace(/\b[cC] [dD] [mM] [xX]\b/g, 'CDMX').replace(/\b(el|en) de efe\b/gi, '$1 DF')
    .replace(/\bedo\.? mex\b/gi, 'Edomex').replace(/\bm[eé]jico\b/gi, 'México');
  if (deletreado !== original) salida.cambios.push({ de: original, a: deletreado });

  // 2. Palabras partidas: se prueban grupos de tres y de dos palabras contiguas.
  let toks = deletreado.split(/\s+/);
  for (const n of [3, 2]) {
    const nuevos = [];
    for (let i = 0; i < toks.length; i++) {
      const grupo = toks.slice(i, i + n);
      if (grupo.length === n && grupo.every((t) => /^[\p{L}]+$/u.test(t))) {
        const junta = norm(grupo.join(''));
        // Sólo trozos de dos letras o más que no son ya una palabra del vocabulario: «virica a» no es «virica».
        const trozos = grupo.every((t) => t.length >= 2 && !v.todas.has(norm(t)));
        const destino = trozos ? destinoDe(junta, permitidas) : null;
        if (destino) {
          salida.cambios.push({ de: grupo.join(' '), a: destino });
          nuevos.push(destino);
          i += n - 1;
          continue;
        }
      }
      nuevos.push(toks[i]);
    }
    toks = nuevos;
  }
  let corregido = toks.join(' ');

  // 3. Por sonido, sólo hacia palabras de crisis.
  const porSonido = corrigeTexto(norm(corregido), {
    objetivos: v.crisis, conocida: (w) => v.todas.has(w), curadas: false, soloFonetica: true,
  });
  if (porSonido.cambios.length && esCrisis(porSonido.texto)) {
    salida.cambios.push(...porSonido.cambios.map((a) => ({ de: '', a })));
    corregido = porSonido.texto;
  }
  salida.texto = corregido;

  // 4. Fichas «¿Dijiste…?»: ni padecimiento ni estado, y una palabra se parece a más de un padecimiento.
  if (!riesgo && !esCrisis(corregido)) salida.sugerencias = sugerencias(corregido);
  return salida;
}

/** Hasta tres frases alternativas, cambiando la palabra dudosa por los padecimientos más parecidos. */
function sugerencias(texto) {
  const ent = detectEntities(texto);
  if (ent.padecimiento || ent.estado) return [];
  const v = vocab();
  const toks = texto.split(/\s+/);
  for (let i = 0; i < toks.length; i++) {
    const w = norm(toks[i]);
    if (w.length < 6 || /\d/.test(w) || NUNCA_CORREGIR.has(w) || v.todas.has(w)) continue;
    const k = claveFonetica(w);
    const cerca = [...v.pads]
      .map((p) => ({ p, d: distancia(k, claveFonetica(p)) }))
      .filter((x) => x.d <= 2 && x.p[0] === w[0])
      .sort((a, b) => a.d - b.d || a.p.localeCompare(b.p));
    // Una ficha por padecimiento distinto; con uno solo no hay duda que preguntar (lo corrige el EpiBot al responder).
    const porPad = new Map();
    for (const { p } of cerca) {
      const frase = [...toks.slice(0, i), p, ...toks.slice(i + 1)].join(' ');
      const pad = detectEntities(frase).padecimiento;
      if (pad && !porPad.has(pad)) porPad.set(pad, frase);
    }
    if (porPad.size >= 2) return [...porPad.values()].slice(0, 3);
  }
  return [];
}
