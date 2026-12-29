/**
 * sin_cifra.js: semanas que el boletín imprime con guion y el acumulado sin avance (mesa remota, 29-dic-2026).
 *
 * La vista publicada conserva el cero, como lo imprime el boletín. El EpiBot no lo cuenta como dato: con ese cero, el VIH
 * «bajaba» 37 % frente a 2025 cuando con las semanas con cifra baja 9 %. Aquí se quitan esas semanas de la serie observada y se
 * recalcula con la misma fórmula el desempeño fuera de muestra. El veredicto sellado no se toca.
 * La lista (padecimiento → semanas, por fecha) sale de scripts/radar_sin_avance.mjs y no se borra cuando la cifra vuelve.
 */
import './aviso_semana.js';
import { semanaEpi } from './resumen_llano.js?v=15';

const r2 = (n) => Math.round(n * 100) / 100;
/** «2026-50» para la semana epidemiológica que contiene `ds`. */
const claveDe = (ds) => { const [a, w] = semanaEpi(ds); return `${a}-${String(w).padStart(2, '0')}`; };

/** La serie [[ds, y], …] sin las semanas indicadas. */
export const sinSemanas = (serie, claves) => { const c = new Set(claves); return serie.filter(([ds]) => !c.has(claveDe(ds))); };

/** «semana 50», «semanas 50 y 51 de 2026» o «semanas 51 y 52 de 2026, y 1 de 2027»; un único año se omite si es `anio`. */
export function listaSemanas(claves, anio) {
  const porAnio = new Map();
  for (const k of claves) { const [a, w] = k.split('-').map(Number); porAnio.set(a, [...(porAnio.get(a) || []), w]); }
  const lista = (ws) => (ws.length < 2 ? `${ws[0]}` : `${ws.slice(0, -1).join(', ')} y ${ws.at(-1)}`);
  const partes = [...porAnio].map(([a, ws]) => `${lista(ws)}${porAnio.size === 1 && a === anio ? '' : ` de ${a}`}`);
  return `${claves.length === 1 ? 'semana' : 'semanas'} ${partes.length < 2 ? partes[0] : `${partes.slice(0, -1).join(', ')}, y ${partes.at(-1)}`}`;
}

/** Desempeño de las semanas pronosticadas y observadas; mismas definiciones que la vista. */
export function desempeno(observado, pronostico) {
  const obs = new Map(observado);
  const pares = pronostico.filter(([ds]) => obs.has(ds)).map(([ds, p]) => [obs.get(ds), p]);
  if (!pares.length) return { semanas: 0, smape: null, mae: null, sesgo_pct: null, observado_total: null, pronostico_total: null };
  const o = pares.reduce((a, [y]) => a + y, 0), p = pares.reduce((a, [, y]) => a + y, 0);
  return {
    semanas: pares.length,
    smape: r2(pares.reduce((a, [y, z]) => a + (y + z ? 200 * Math.abs(y - z) / (y + z) : 0), 0) / pares.length),
    mae: r2(pares.reduce((a, [y, z]) => a + Math.abs(y - z), 0) / pares.length),
    sesgo_pct: o ? r2((p - o) / o * 100) : null,
    observado_total: o, pronostico_total: r2(p),
  };
}

/** La vista sin las semanas guardadas; la misma vista si no tiene ninguna. */
export function vistaConCifra(v, guardadas = globalThis.EPI_SIN_CIFRA) {
  const todas = Object.values(v?.series || {});
  // Si la fuente corrige después una de esas semanas y la serie trae casos, vuelve a contar.
  const claves = (guardadas?.[v?.disease_id] || []).filter((k) => {
    const ys = todas.flatMap((x) => x.observado.filter(([ds]) => claveDe(ds) === k).map(([, y]) => y));
    return ys.length && ys.every((y) => y === 0);
  });
  if (!claves.length) return v;
  const series = {};
  let corte = null;
  for (const [k, x] of Object.entries(v.series)) {
    const observado = sinSemanas(x.observado, claves);
    if (!observado.length) return v;
    corte = observado.at(-1)[0];
    series[k] = { ...x, observado, oos: desempeno(observado, x.pronostico), sin_cifra: claves };
  }
  return { ...v, series, observation_cutoff: semanaEpi(corte), observation_cutoff_ds: corte,
    sin_cifra: { claves, boletin: v.observation_cutoff, vigente: claves.at(-1) === claveDe(v.observation_cutoff_ds) } };
}

/** Aviso del EpiBot para una vista recortada: {titulo, texto, reciente}; null en las demás. */
export function avisoSemana(v) {
  const s = v?.sin_cifra;
  if (!s) return null;
  const [anio, ultima] = v.observation_cutoff, una = s.claves.length === 1;
  if (s.vigente) {
    const otroAnio = s.boletin[0] !== anio;
    return { titulo: 'Sin cifra nueva esta semana.', reciente: true,
      texto: `${una ? 'En la' : 'En las'} ${listaSemanas(s.claves, s.boletin[0])} este cuadro imprime guion${otroAnio ? '' : ` y el mismo acumulado de ${anio}`}, igual que otros cuadros. ` +
        `Puede ser una actualización pendiente de la fuente y no necesariamente una baja de casos, así que estas cuentas llegan a la semana ${ultima}${otroAnio ? ` de ${anio}` : ''}, la última con cifra.` };
  }
  const x = Object.values(v.series)[0];
  // A la vista mientras el hueco caiga entre las últimas ocho semanas con cifra; después basta con la ficha plegada.
  const reciente = claveDe(x.observado.at(-8)?.[0] ?? x.observado[0][0]) < s.claves.at(-1);
  return { titulo: una ? 'Una semana sin cifra.' : 'Semanas sin cifra.', reciente,
    texto: `En ${una ? 'la' : 'las'} ${listaSemanas(s.claves, anio)} este cuadro imprimió guion y no avanzó el acumulado, igual que otros cuadros. ` +
      `Puede ser una actualización pendiente de la fuente, así que estas cuentas no ${una ? 'la' : 'las'} incluyen como cero.` };
}
