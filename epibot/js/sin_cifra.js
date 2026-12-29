/**
 * sin_cifra.js: semanas que el boletín imprime con guion y el acumulado sin avance (mesa remota, 29-dic-2026).
 *
 * La vista publicada conserva el cero, como lo imprime el boletín. El EpiBot no lo cuenta como dato: con ese cero, el VIH
 * «bajaba» 37 % frente a 2025 cuando con las semanas con cifra baja 9 %. Aquí se recorta la vista a la última semana con cifra
 * y se recalcula con la misma fórmula el desempeño fuera de muestra. El veredicto sellado no se toca.
 * La lista (padecimiento → cuántas semanas finales) sale de scripts/radar_sin_avance.mjs.
 */
import './aviso_semana.js';
import { semanaEpi } from './resumen_llano.js?v=14';

const r2 = (n) => Math.round(n * 100) / 100;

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

/** La vista hasta su última semana con cifra; la misma vista si no tiene aviso vigente. */
export function vistaConCifra(v, a = globalThis.EPI_AVISO_SEMANA) {
  const n = a?.ids?.[v?.disease_id];
  const [anio, semana] = v?.observation_cutoff || [];
  if (!n || anio !== a.anio || semana !== a.semana) return v;
  const series = {};
  let corte = null;
  for (const [k, x] of Object.entries(v.series)) {
    if (x.observado.slice(-n).some(([, y]) => y !== 0)) return v;
    const observado = x.observado.slice(0, -n);
    corte = observado.at(-1)[0];
    series[k] = { ...x, observado, oos: desempeno(observado, x.pronostico) };
  }
  return { ...v, series, observation_cutoff: semanaEpi(corte), observation_cutoff_ds: corte, sin_cifra: { anio, semana, semanas: n } };
}

/** Frase del EpiBot para una vista recortada; null en las demás. */
export function avisoSemana(v) {
  const s = v?.sin_cifra;
  if (!s) return null;
  const [, ultima] = v.observation_cutoff;
  return `En el boletín ${s.semana} este cuadro imprime guion y el mismo acumulado de ${s.anio} que el boletín anterior, igual que otros cuadros. ` +
    `Puede ser una actualización pendiente de la fuente y no necesariamente una baja de casos, así que estas cuentas llegan a la semana ${ultima}, la última con cifra.`;
}
