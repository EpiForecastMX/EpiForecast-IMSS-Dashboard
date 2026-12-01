/**
 * voz_texto.js - Lo que la síntesis de voz debe decir, sin depender del navegador (mesa de voz, F1, 1-dic-2026).
 *
 * `paraVoz` convierte el texto hablado en algo que cualquier voz en español lee igual que se escribe: sin separador de
 * miles (una voz es-ES leía «1,780» como «uno coma setecientos ochenta»), con «punto» en los decimales, «por ciento»,
 * signos dichos, fechas, semanas, ordinales y rangos de códigos. `desdeVoz` hace el camino inverso y sólo sirve para
 * comprobar que ninguna cifra cambia al pasar a voz (prueba de ida y vuelta). `oraciones` parte el texto en frases
 * cortas para leerlas en cola: Chrome corta una lectura larga a los ~15 s.
 *
 * Sin lookbehind (Safari < 16.4 no lo entiende y rompería todo el módulo de voz).
 */

const MESES = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre',
  'noviembre', 'diciembre'];
const ORDINALES = ['', 'primero', 'segundo', 'tercero', 'cuarto', 'quinto', 'sexto', 'séptimo', 'octavo', 'noveno',
  'décimo'];

/** Línea de la Vida, completa. */
export const LINEA_VIDA = /800\s*911\s*2000/;
/**
 * El 911 de emergencias como número completo: no el que va dentro de la Línea de la Vida (800 911 2000) ni el final de
 * una cifra («4,911 casos»).
 */
export function tiene911(texto) {
  const numeros = String(texto).replace(/800\s*911\s*2000/g, ' ').match(/\d(?:[\d,.]*\d)?/g) || [];
  return numeros.includes('911');
}

const ABREV = { ene: 'enero', feb: 'febrero', mar: 'marzo', abr: 'abril', may: 'mayo', jun: 'junio', jul: 'julio',
  ago: 'agosto', sep: 'septiembre', sept: 'septiembre', oct: 'octubre', nov: 'noviembre', dic: 'diciembre' };
const RE_ABREV = 'ene|feb|mar|abr|may|jun|jul|ago|sept|sep|oct|nov|dic';

/** Texto hablado listo para la síntesis: cifras, fechas y símbolos dichos como se leen en México. */
export function paraVoz(texto) {
  let t = String(texto ?? '');
  // Fechas y semanas del boletín.
  t = t.replace(/\b(\d{4})-(\d{2})-(\d{2})\b/g, (m, a, me, d) => {
    const i = Number(me);
    return i >= 1 && i <= 12 && Number(d) >= 1 && Number(d) <= 31 ? `${Number(d)} de ${MESES[i - 1]} de ${a}` : m;
  });
  t = t.replace(/\b(\d{4})-W(\d{1,2})\b/g, (m, a, s) => `semana ${Number(s)} de ${a}`);
  t = t.replace(/\bW(\d{1,2})\b/g, (m, s) => `semana ${Number(s)}`);
  t = t.replace(/\bSem\.? (?=\d)/g, 'semana ');
  // Meses abreviados tras un día: «29 ago 2026» se dice «29 de agosto de 2026».
  t = t.replace(new RegExp(`(\\d) (${RE_ABREV})\\.?(?= (\\d{4})\\b)`, 'g'), (m, d, a) => `${d} de ${ABREV[a]} de`);
  t = t.replace(new RegExp(`(\\d) (${RE_ABREV})\\.?(?![\\wáéíóú])`, 'g'), (m, d, a) => `${d} de ${ABREV[a]}`);
  // Ordinales: «2.º de 32», «1.ª semana».
  t = t.replace(/\b(\d{1,2})\.?([ºª])/g, (m, n, g) => {
    const o = ORDINALES[Number(n)];
    if (!o) return m;
    return g === 'ª' ? o.replace(/o$/, 'a') : o;
  });
  // Rangos de códigos CIE (A51-A53, J12-J18) y de años (2018-2026); antes de los decimales y los signos.
  t = t.replace(/\b([A-Z]\d{2}(?:\.\d{1,2})?)\s*[-–]\s*([A-Z]\d{2}(?:\.\d{1,2})?)\b/g, '$1 a $2');
  t = t.replace(/\b(\d{4})\s*[-–]\s*(\d{4})\b/g, '$1 a $2');
  t = t.replace(/(\d)\s*–\s*(\d)/g, '$1 a $2');
  // Miles sin separador y decimales con «punto».
  t = t.replace(/\b\d{1,3}(?:,\d{3})+\b/g, (m) => m.replace(/,/g, ''));
  t = t.replace(/(^|[\s(«"])\+(?=\d)/g, '$1más ');
  t = t.replace(/(^|[\s(«"])[-−](?=\d)/g, '$1menos ');
  t = t.replace(/(\d)\.(\d)/g, '$1 punto $2');
  // Símbolos.
  t = t.replace(/\s*%/g, ' por ciento');
  t = t.replace(/\s*×\s*/g, ' por ');
  t = t.replace(/\s*→\s*/g, ' a ');
  t = t.replace(/\s*≥\s*/g, ' al menos ');
  t = t.replace(/\s*≤\s*/g, ' como máximo ');
  t = t.replace(/\s*±\s*/g, ' más o menos ');
  t = t.replace(/\bvs\.?(?=\s)/g, 'frente a');
  return t.replace(/\s{2,}/g, ' ').trim();
}

/** Camino inverso de `paraVoz` en signos y decimales, sólo para las pruebas (fechas y semanas las iguala `cifras`). */
export function desdeVoz(texto) {
  return String(texto ?? '')
    .replace(/(\d) punto (\d)/g, '$1.$2')
    .replace(/(^|[^l] |[(«"])menos (?=\d)/g, '$1-')
    .replace(/\bmás (?=\d)/g, '+');
}

const MES = MESES.join('|');
/**
 * Las cifras de un texto, normalizadas para compararlas: sin separador de miles, con signo y decimales; una fecha o una
 * semana cuenta como una sola cifra, se escriba «2026-09-20» o «20 de septiembre de 2026», «2026-W38» o «semana 38 de
 * 2026». No cuenta los dígitos pegados a letras (códigos CIE como A51) ni los ordinales («2.º»).
 */
export function cifras(texto) {
  const dos = (n) => String(Number(n)).padStart(2, '0');
  const t = String(texto ?? '')
    .replace(new RegExp(`(\\d) (${RE_ABREV})\\.?(?= \\d{4}\\b)`, 'g'), (m, d, a) => `${d} de ${ABREV[a]} de`)
    .replace(new RegExp(`\\b(\\d{1,2}) de (${MES}) de (\\d{4})\\b`, 'g'), (m, d, mes, a) => ` F${a}${dos(MESES.indexOf(mes) + 1)}${dos(d)} `)
    .replace(/\b(\d{4})-(\d{2})-(\d{2})\b/g, (m, a, me, d) => ` F${a}${me}${d} `)
    .replace(/\bsemana (\d{1,2}) de (\d{4})\b/g, (m, s, a) => ` S${a}${dos(s)} `)
    .replace(/\b(\d{4})-W(\d{1,2})\b/g, (m, a, s) => ` S${a}${dos(s)} `)
    .replace(/\b(?:semana|Sem\.?) (\d{1,2})\b/g, (m, s) => ` S${dos(s)} `)
    .replace(/\bW(\d{1,2})\b/g, (m, s) => ` S${dos(s)} `)
    .replace(/\b\d{1,2}\.?[ºª]/g, ' ');
  const salida = [];
  const re = /(^|[^A-Za-z\d.,])([+\-−]?)([FS]\d+|\d[\d,]*(?:\.\d+)?)/g;
  let m;
  while ((m = re.exec(t))) {
    const signo = m[2] === '−' ? '-' : m[2] === '+' ? '' : m[2];
    salida.push(`${signo}${m[3].replace(/,(?=\d{3}\b)/g, '').replace(/[.,]$/, '')}`);
  }
  return salida;
}

/**
 * Parte el texto en oraciones de a lo más `max` caracteres; una oración más larga se parte en una pausa (punto y coma,
 * dos puntos o coma) o, si no hay, en un espacio.
 */
export function oraciones(texto, max = 160) {
  const t = String(texto ?? '').replace(/\s+/g, ' ').trim();
  if (!t) return [];
  const crudas = t.match(/[^.?!…]+(?:[.?!…]+["»)]*|$)/g) || [t];
  const salida = [];
  for (let o of crudas.map((x) => x.trim()).filter(Boolean)) {
    while (o.length > max) {
      const cabe = o.slice(0, max);
      let corte = Math.max(cabe.lastIndexOf('; '), cabe.lastIndexOf(': '), cabe.lastIndexOf(', '));
      if (corte < max / 3) corte = cabe.lastIndexOf(' ');
      if (corte <= 0) corte = max - 1;
      salida.push(o.slice(0, corte + 1).trim());
      o = o.slice(corte + 1).trim();
    }
    if (o) salida.push(o);
  }
  // Una frase de una o dos palabras («Sí.») se une a la siguiente si cabe: menos pausas artificiales.
  const unidas = [];
  for (const o of salida) {
    const prev = unidas[unidas.length - 1];
    if (prev && prev.length < 25 && prev.length + o.length + 1 <= max) unidas[unidas.length - 1] = `${prev} ${o}`;
    else unidas.push(o);
  }
  return unidas;
}
