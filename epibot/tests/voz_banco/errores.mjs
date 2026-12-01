/**
 * Modelo sintético de errores de dictado (mesa de voz, F2). Es un sustituto de texto, no audio: imita los errores que el
 * reconocimiento de voz comete con términos médicos y nombres propios (palabras partidas, acentos perdidos, letras que suenan
 * igual, siglas deletreadas). La línea base con audio real sigue pendiente de los aparatos y de la capa B del banco.
 *
 * Cada variante es determinista: (id de la frase, variante) da siempre el mismo texto.
 */
import { createHash } from 'node:crypto';

const VACIAS = new Set(['cuantos', 'cuántos', 'cuantas', 'cuántas', 'casos', 'como', 'cómo', 'cuando', 'cuándo', 'hay', 'del',
  'de', 'la', 'el', 'en', 'los', 'las', 'mujeres', 'hombres', 'pico', 'codigo', 'código', 'semana', 'quiero', 'estoy',
  'pensando', 'hubo', 'para', 'siempre', 'todos', 'días', 'dias', 'últimos', 'ultimos', 'años', 'este']);

function azar(semilla) {
  let h = parseInt(createHash('sha256').update(semilla).digest('hex').slice(0, 12), 16);
  return () => { h = (h * 1103515245 + 12345) % 2147483648; return h / 2147483648; };
}

const sinAcentos = (t) => t.normalize('NFD').replace(/[̀-ͯ]/g, '').normalize('NFC');

/** Sale como lo entrega Chrome: sin signos de interrogación ni punto final y con la primera letra en minúscula. */
export const comoDictado = (t) => t.replace(/[¿?¡!.]/g, '').replace(/^\p{Lu}/u, (c) => c.toLowerCase()).trim();

/** Sustituciones de letras que suenan igual en México (una por palabra). */
const SONIDOS = [[/v/, 'b'], [/b/, 'v'], [/ce/, 'se'], [/ci/, 'si'], [/z/, 's'], [/s(?=[aeiou])/, 'z'], [/ll/, 'y'],
  [/y(?=[aeiou])/, 'll'], [/^h/, ''], [/qu/, 'k'], [/x/, 'j'], [/gue/, 'ge']];

function fonetica(t, r) {
  const palabras = t.split(' ');
  const candidatas = palabras.map((w, i) => i).filter((i) => palabras[i].length >= 5 && !VACIAS.has(palabras[i].toLowerCase()));
  if (!candidatas.length) return t;
  const i = candidatas[Math.floor(r() * candidatas.length)];
  // La x suena a j sólo en nombres propios (México, Oaxaca); en «existir» suena ks y el dictado no la cambia.
  const propio = /^\p{Lu}/u.test(palabras[i]) || /^m[eé]xico$/i.test(palabras[i]);
  const opciones = SONIDOS.filter(([re, sub]) => re.test(palabras[i].toLowerCase()) && (sub !== 'j' || propio));
  if (!opciones.length) return t;
  const [re, sub] = opciones[Math.floor(r() * opciones.length)];
  palabras[i] = palabras[i].toLowerCase().replace(re, sub);
  return palabras.join(' ');
}

/** Parte la palabra larga en dos, en una frontera vocal-consonante cerca de la mitad («lepto spirosis»). */
function partida(t, r) {
  const palabras = t.split(' ');
  const candidatas = palabras.map((w, i) => i).filter((i) => palabras[i].length >= 8 && !VACIAS.has(palabras[i].toLowerCase()));
  if (!candidatas.length) return t;
  const i = candidatas[Math.floor(r() * candidatas.length)];
  const w = palabras[i];
  const cortes = [];
  for (let k = 3; k <= w.length - 3; k++) if (/[aeiouáéíóú]/i.test(w[k - 1]) && !/[aeiouáéíóú]/i.test(w[k])) cortes.push(k);
  if (!cortes.length) return t;
  const k = cortes.sort((a, b) => Math.abs(a - w.length / 2) - Math.abs(b - w.length / 2))[Math.floor(r() * Math.min(2, cortes.length))];
  palabras[i] = `${w.slice(0, k)} ${w.slice(k)}`;
  return palabras.join(' ');
}

/** Siglas y nombres de estado como suelen salir del dictado. */
function siglas(t) {
  return t.replace(/\bla CDMX\b/g, 'la c d m x').replace(/\bel Edomex\b/g, 'el edo mex').replace(/\bel DF\b/g, 'el de efe')
    .replace(/\bCiudad de México\b/g, 'ciudad de méxico').replace(/\bEstado de México\b/g, 'estado de méxico');
}

export const VARIANTES = ['dictado', 'sin_acentos', 'fonetica', 'partida', 'siglas'];

/** Las variantes de una frase del banco: [{ variante, texto }], sin repetir textos. */
export function variantes(frase) {
  const base = comoDictado(frase.texto);
  const vistas = new Set();
  const salida = [];
  for (const v of VARIANTES) {
    const r = azar(`${frase.id}|${v}`);
    const texto = v === 'dictado' ? base : v === 'sin_acentos' ? sinAcentos(base) : v === 'fonetica' ? fonetica(base, r)
      : v === 'partida' ? partida(base, r) : siglas(base);
    if (!vistas.has(texto)) { vistas.add(texto); salida.push({ variante: v, texto }); }
  }
  return salida;
}
