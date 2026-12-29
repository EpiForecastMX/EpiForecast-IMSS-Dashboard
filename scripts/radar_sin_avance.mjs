#!/usr/bin/env node
// Aviso del radar cuando un boletín imprime guion y el mismo acumulado en muchos cuadros a la vez.
// No cambia ninguna cifra: compara, por categoría, el último punto nacional y estatal de la curva con el anterior.
// Regla: la semana imprime «-» en el nacional, el acumulado del año es idéntico al del boletín previo en el total y en cada
// una de las 32 entidades, todas con guion, y al menos 6 de las 8 semanas previas imprimieron casos. Un episodio empieza con
// diez categorías o más (unos pocos cuadros sin casos son ordinarios) y cada una sigue marcada hasta que imprima una cifra.
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { nombreVisible } from '../assets/boletin/nombres.mjs';
import { desempeno, listaSemanas, sinSemanas } from '../epibot/js/sin_cifra.js';

export const MINIMO = 10;
// Primera semana que se guarda para el EpiBot y las fichas. Los episodios de 2021 a 2025 ya estaban en las series con su cero
// antes de este tratamiento y sólo se citan como antecedente.
export const DESDE = '2026-50';
const ENTIDADES = 32;
const INI = '<!-- radar:sin-avance:start -->';
const FIN = '<!-- radar:sin-avance:end -->';
const positivo = v => Number.isFinite(v) && v > 0;
const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);

/** La semana i imprime guion y el mismo acumulado que la anterior en el total y en las 32 entidades. */
function detenida(puntos, i) {
  const u = puntos[i], a = puntos[i - 1];
  if (!u || !a || u.y !== a.y || u.w !== a.w + 1) return false;
  if (u.n[0] !== '-' || !positivo(u.n[1]) || u.n[1] !== a.n[1]) return false;
  return u.e?.length === ENTIDADES && a.e?.length === ENTIDADES && u.e.every((f, k) => f?.[0] === '-' && f[1] === a.e[k]?.[1]);
}

export function sinAvance(puntos, i) {
  return detenida(puntos, i) && puntos.slice(Math.max(0, i - 8), i).filter(p => positivo(p.n[0])).length >= 6;
}

const clave = p => `${p.y}-${String(p.w).padStart(2, '0')}`;

/** Tras un cambio de año, el cuadro sigue sin una sola cifra: guion en la semana y en el acumulado, total y entidades. */
function sigueVacia(puntos, i) {
  const u = puntos[i], a = puntos[i - 1];
  return !!u && !!a && (u.y !== a.y || a.n[1] === '-') && [u.n, ...(u.e ?? [])].every(f => f?.[0] === '-' && f[1] === '-') && u.e?.length === ENTIDADES;
}

/**
 * Categorías detenidas en el boletín vigente, cuántas semanas seguidas lleva cada una, los episodios con antecedente y las
 * semanas sin cifra por fecha. Un episodio empieza cuando diez o más categorías se detienen en el mismo boletín (`s`, para que
 * un cuadro que reporta la semana anterior cuente con los demás). Desde ahí cada una sigue marcada hasta que imprima una
 * cifra, aunque queden pocas o cambie el año; la semana ya marcada no se borra cuando la cifra vuelve.
 */
export function analizar(series, desde = DESDE) {
  const marcas = Object.entries(series).map(([id, puntos]) => ({ id, puntos, m: puntos.map(() => false) }));
  const porBoletin = new Map();
  for (const x of marcas) x.puntos.forEach((p, i) => { if (!porBoletin.has(p.s)) porBoletin.set(p.s, []); porBoletin.get(p.s).push([x, i]); });
  const boletines = [...porBoletin.keys()].sort((a, b) => a - b), masivos = [];
  for (const s of boletines) {
    const siguen = [], nuevas = [];
    for (const [x, i] of porBoletin.get(s)) {
      if (i > 0 && x.m[i - 1] && (detenida(x.puntos, i) || sigueVacia(x.puntos, i))) siguen.push([x, i]);
      else if (sinAvance(x.puntos, i)) nuevas.push([x, i]);
    }
    const masivo = siguen.length + nuevas.length >= MINIMO;
    for (const [x, i] of masivo ? [...siguen, ...nuevas] : siguen) x.m[i] = true;
    // La semana del boletín es la más avanzada que reporta alguno de sus cuadros.
    if (masivo) masivos.push([s, porBoletin.get(s).map(([x, i]) => clave(x.puntos[i])).sort().at(-1)]);
  }
  const ultimo = boletines.at(-1), semanas = {}, guardadas = {};
  for (const { id, puntos, m } of marcas) {
    const g = puntos.filter((p, i) => m[i] && clave(p) >= desde).map(clave);
    if (g.length) guardadas[id] = g;
    if (m.at(-1) && puntos.at(-1).s === ultimo) semanas[id] = m.length - 1 - m.lastIndexOf(false);
  }
  const ids = Object.keys(semanas);
  // Las semanas anteriores del mismo episodio no son un antecedente.
  const inicio = ids.length ? boletines.at(-Math.max(...Object.values(semanas))) : Infinity;
  return { ids, semanas, previas: masivos.filter(([s]) => s < inicio).map(([, k]) => k), guardadas };
}

const lista = xs => xs.length < 2 ? xs.join('') : `${xs.slice(0, -1).join(', ')} y ${xs.at(-1)}`;

export function bloque(data, { ids, previas, semanas = {} }) {
  if (!ids.length) return `${INI}\n${FIN}`;
  const ds = ids.map(id => data.diseases.find(d => d.id === id)).filter(Boolean).sort((a, b) => b.cumulative - a.cumulative);
  const porAnio = new Map();
  for (const k of previas) { const [y, w] = k.split('-').map(Number); porAnio.set(y, [...(porAnio.get(y) ?? []), w]); }
  const antes = [...porAnio].map(([y, ws]) => `${y} (${ws.length > 1 ? 'semanas' : 'semana'} ${lista(ws)})`);
  const una = ds.length === 1, largo = Math.max(1, ...Object.values(semanas));
  const rezago = ds.some(d => d.observed_week && d.observed_week !== data.meta.week);
  const botones = ds.map(d => `<li><button type="button" class="chip" data-open="${esc(d.id)}">${esc(nombreVisible(d.id, d.name).replace(/\s+/g, ' ').trim())}</button></li>`).join('');
  return `${INI}
<aside class="aviso-sin-avance" id="avisoSinAvance" data-ids="${ids.join(' ')}" aria-labelledby="avisoSinAvanceTitulo">
<h2 id="avisoSinAvanceTitulo">${una ? '1 categoría que suele registrar casos no trae' : `${ds.length} categorías que suelen registrar casos no traen`} cifra nueva en el boletín ${data.meta.week}</h2>
<p>El boletín imprime guion en la semana ${rezago ? 'más reciente de cada cuadro' : data.meta.week} y el mismo acumulado de ${data.meta.year} que el boletín anterior, en el total y en cada entidad.${largo > 1 ? ` Algunas llevan así ${largo} boletines seguidos.` : ''} Su simbología define el guion como «${esc(data.meta.symbols?.simbolos?.['-'] ?? 'no se presentaron casos')}», y así se conserva y se grafica. Que tantos cuadros se detengan a la vez sugiere una actualización pendiente de la fuente; el boletín no lo explica. No conviene leerlo como una baja de casos, y la variación frente a ${data.meta.year - 1} puede comparar un acumulado detenido con otro que sí avanzó.${antes.length ? ` Ya había ocurrido con diez o más categorías en ${lista(antes)}.` : ''}</p>
<details><summary>Ver las categorías</summary><ul class="chips">${botones}</ul></details>
</aside>
${FIN}`;
}

const F_INI = '      <!-- sin-avance:start -->';
const F_FIN = '<!-- sin-avance:end -->\n';
const ANCLA_FICHA = '\n      <div class="controls">';
const JS = 'epibot/js/aviso_semana.js';

const pct1 = n => n.toLocaleString('es-MX', { minimumFractionDigits: 1, maximumFractionDigits: 1 });
/** Cuánto pesan esos ceros en el error nacional que muestra la ficha; vacío si no hay semanas medidas sin ellos. */
export function efecto(vista, claves) {
  const x = vista?.series?.['nacional|mx|general'];
  if (!x || !claves?.length) return '';
  const con = desempeno(x.observado, x.pronostico), sin = desempeno(sinSemanas(x.observado, claves), x.pronostico);
  if (!sin.semanas || sin.semanas === con.semanas) return '';
  const una = claves.length === 1;
  return ` Las comparaciones y las medidas de error de esta página sí ${una ? 'lo' : 'los'} cuentan: el sMAPE nacional es ${pct1(con.smape)} % con ${una ? 'esa semana' : 'esas semanas'} y ${pct1(sin.smape)} % sin ${una ? 'ella' : 'ellas'}.${con.smape < sin.smape ? ' Baja al contarla porque el pronóstico también era cero, no porque acierte más.'.replace('contarla', una ? 'contarla' : 'contarlas') : ''}`;
}

/** Frase de la ficha: el cuadro sigue detenido en el boletín vigente, o ya volvió a imprimir cifras. */
export function frase(anio, semana, claves, vigente) {
  const una = claves.length === 1, s = listaSemanas(claves, anio);
  const cola = `${una ? `El cero de la ${s}` : `Los ceros de las ${s}`} ${una ? 'puede' : 'pueden'} ser una actualización pendiente de la fuente: no conviene leer${una ? 'lo' : 'los'} como una baja de casos.`;
  return vigente
    ? `En el boletín ${semana} este cuadro imprime guion y el mismo acumulado de ${anio} que el boletín anterior, igual que otros cuadros. ${cola}`
    : `En ${una ? 'la' : 'las'} ${s} este cuadro imprimió guion y no avanzó el acumulado, igual que otros cuadros. ${cola}`;
}

export function fichaConAviso(html, texto, titulo = 'Sin cifra nueva esta semana.') {
  const a = html.indexOf(F_INI);
  const limpio = a < 0 ? html : html.slice(0, a) + html.slice(html.indexOf(F_FIN) + F_FIN.length);
  if (!texto) return limpio;
  if (limpio.split(ANCLA_FICHA).length !== 2) throw new Error('la ficha no tiene un único bloque de controles');
  const k = limpio.indexOf(ANCLA_FICHA) + 1;
  return `${limpio.slice(0, k)}${F_INI}<p class="aviso-fuente" data-aviso="sin-avance" style="background:rgba(245,158,11,.08);border-left:3px solid #98621c;padding:12px 16px"><strong>${esc(titulo)}</strong> ${esc(texto)}</p>${F_FIN}${limpio.slice(k)}`;
}

/** Categorías detenidas en la foto vigente y las semanas con antecedente. */
export function vigente(raiz) {
  const leer = r => JSON.parse(readFileSync(resolve(raiz, r), 'utf8'));
  const data = leer(`${leer('assets/boletin/actual.json').carpeta}/data.json`);
  const ruta = 'assets/boletin/history/index.json';
  const indice = existsSync(resolve(raiz, ruta)) ? leer(ruta) : {};
  const series = {};
  for (const d of data.diseases) if (!d.aggregate && indice.series?.[d.id]) series[d.id] = leer(`assets/boletin/history/${d.id}.json`).points;
  return { data, r: analizar(series) };
}

/** Contenido nuevo de cada archivo que lleva el aviso (o que debe dejar de llevarlo): ruta → texto. */
export function generar(raiz) {
  const texto = r => readFileSync(resolve(raiz, r), 'utf8');
  const { data, r } = vigente(raiz);
  const { year, week } = data.meta;
  const salida = new Map();
  const html = texto('boletin.html');
  if (html.includes(INI)) salida.set('boletin.html', html.slice(0, html.indexOf(INI)) + bloque(data, r) + html.slice(html.indexOf(FIN) + FIN.length));
  const fichas = Object.fromEntries(Object.entries(r.guardadas).map(([id, g]) => [data.diseases.find(d => d.id === id)?.platform_id, { g, vigente: !!r.semanas[id] }])
    .filter(([id]) => id).sort(([a], [b]) => a.localeCompare(b)));
  const aviso = id => {
    const x = fichas[id];
    if (!x) return null;
    const v = `publication/${id}/vista.json`;
    // La frase vigente sólo puede hablar del acumulado de este año; tras el cambio de año se usa la otra.
    const mismoAnio = x.g.at(-1).startsWith(`${year}-`);
    return frase(year, week, x.g, x.vigente && mismoAnio) + (existsSync(resolve(raiz, v)) ? efecto(JSON.parse(texto(v)), x.g) : '');
  };
  for (const f of readdirSync(raiz).filter(x => x.endsWith('.html') && x !== 'boletin.html')) {
    const id = f.slice(0, -5), actual = texto(f);
    if (fichas[id] || actual.includes(F_INI)) salida.set(f, fichaConAviso(actual, aviso(id), fichas[id]?.vigente === false ? 'Semanas sin cifra.' : undefined));
  }
  if (existsSync(resolve(raiz, 'epibot/js'))) {
    const ids = Object.fromEntries(Object.entries(fichas).map(([id, x]) => [id, x.g]));
    salida.set(JS, `// Generado por scripts/radar_sin_avance.mjs con el histórico del radar; no editar a mano.\n// Semanas, por fecha, en que el boletín imprimió guion con el acumulado detenido. No se borran cuando la cifra vuelve.\n(function (g) {\n  g.EPI_SIN_CIFRA = Object.freeze(${JSON.stringify(ids, null, 2).replace(/\[\s+([^\]]*?)\s+\]/g, (_, x) => `[${x.replace(/\s+/g, ' ')}]`).replace(/\n/g, '\n  ')});\n})(globalThis);\n`);
  }
  return salida;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const k = process.argv.indexOf('--root');
  const raiz = k > 0 ? process.argv[k + 1] : resolve(dirname(fileURLToPath(import.meta.url)), '..');
  const check = process.argv.includes('--check');
  const viejos = [...generar(raiz)].filter(([f, t]) => !existsSync(resolve(raiz, f)) || readFileSync(resolve(raiz, f), 'utf8') !== t);
  if (!check) for (const [f, t] of viejos) writeFileSync(resolve(raiz, f), t);
  else if (viejos.length) { console.error(`aviso de cuadros sin avance desactualizado: ${viejos.map(([f]) => f).join(', ')}`); process.exit(1); }
  else console.log('Aviso de cuadros sin avance al día.');
}
