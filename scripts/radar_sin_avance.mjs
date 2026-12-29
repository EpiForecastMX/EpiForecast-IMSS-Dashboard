#!/usr/bin/env node
// Aviso del radar cuando un boletín imprime guion y el mismo acumulado en muchos cuadros a la vez.
// No cambia ninguna cifra: compara, por categoría, el último punto nacional y estatal de la curva con el anterior.
// Regla: la semana vigente imprime «-» en el nacional, el acumulado del año es idéntico al del boletín previo en el
// total y en cada entidad, y al menos 6 de las 8 semanas previas imprimieron casos. Con menos de diez categorías no
// hay aviso ni antecedente: unos pocos cuadros sin casos son ordinarios.
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { nombreVisible } from '../assets/boletin/nombres.mjs';

export const MINIMO = 10;
const INI = '<!-- radar:sin-avance:start -->';
const FIN = '<!-- radar:sin-avance:end -->';
const positivo = v => Number.isFinite(v) && v > 0;
const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);

export function sinAvance(puntos, i) {
  const u = puntos[i], a = puntos[i - 1];
  if (!u || !a || u.y !== a.y || u.w !== a.w + 1) return false;
  if (u.n[0] !== '-' || !positivo(u.n[1]) || u.n[1] !== a.n[1]) return false;
  if (!(u.e ?? []).every((f, k) => f?.[1] === a.e?.[k]?.[1])) return false;
  return puntos.slice(Math.max(0, i - 8), i).filter(p => positivo(p.n[0])).length >= 6;
}

export function analizar(series, anio, semana) {
  const cuenta = new Map(), ids = [];
  for (const [id, puntos] of Object.entries(series)) {
    puntos.forEach((p, i) => {
      if (!sinAvance(puntos, i)) return;
      if (p.y === anio && p.w === semana) ids.push(id);
      const k = `${p.y}-${String(p.w).padStart(2, '0')}`;
      cuenta.set(k, (cuenta.get(k) ?? 0) + 1);
    });
  }
  const actual = `${anio}-${String(semana).padStart(2, '0')}`;
  const previas = [...cuenta].filter(([k, n]) => n >= MINIMO && k < actual).map(([k]) => k).sort();
  return { ids: ids.length >= MINIMO ? ids : [], previas };
}

const lista = xs => xs.length < 2 ? xs.join('') : `${xs.slice(0, -1).join(', ')} y ${xs.at(-1)}`;

export function bloque(data, { ids, previas }) {
  if (!ids.length) return `${INI}\n${FIN}`;
  const ds = ids.map(id => data.diseases.find(d => d.id === id)).filter(Boolean).sort((a, b) => b.cumulative - a.cumulative);
  const porAnio = new Map();
  for (const k of previas) { const [y, w] = k.split('-').map(Number); porAnio.set(y, [...(porAnio.get(y) ?? []), w]); }
  const antes = [...porAnio].map(([y, ws]) => `${y} (${ws.length > 1 ? 'semanas' : 'semana'} ${lista(ws)})`);
  const botones = ds.map(d => `<li><button type="button" class="chip" data-open="${esc(d.id)}">${esc(nombreVisible(d.id, d.name).replace(/\s+/g, ' ').trim())}</button></li>`).join('');
  return `${INI}
<aside class="aviso-sin-avance" id="avisoSinAvance" data-ids="${ids.join(' ')}" aria-labelledby="avisoSinAvanceTitulo">
<h2 id="avisoSinAvanceTitulo">${ds.length} categorías sin cifra nueva en el boletín ${data.meta.week}</h2>
<p>El boletín imprime guion en la semana ${data.meta.week} y el mismo acumulado de ${data.meta.year} que el boletín anterior, en el total y en cada entidad. Su simbología define el guion como «${esc(data.meta.symbols?.simbolos?.['-'] ?? 'no se presentaron casos')}», y así se conserva y se grafica. Que tantos cuadros se detengan a la vez sugiere una actualización pendiente de la fuente; el boletín no lo explica. No conviene leerlo como una baja de casos, y la variación frente a ${data.meta.year - 1} de estas categorías compara un acumulado detenido con otro que sí avanzó.${antes.length ? ` Ya había ocurrido con diez o más categorías en ${lista(antes)}.` : ''}</p>
<details><summary>Ver las categorías</summary><ul class="chips">${botones}</ul></details>
</aside>
${FIN}`;
}

const F_INI = '      <!-- sin-avance:start -->';
const F_FIN = '<!-- sin-avance:end -->\n';
const ANCLA_FICHA = '\n      <div class="controls">';
const JS = 'epibot/js/aviso_semana.js';

/** Frase única para la ficha y el EpiBot. */
export const frase = (anio, semana) => `En el boletín ${semana} este cuadro imprime guion y el mismo acumulado de ${anio} que el boletín anterior, igual que otros cuadros. El cero de la semana ${semana} puede ser una actualización pendiente de la fuente: no conviene leerlo como una baja de casos.`;

export function fichaConAviso(html, texto) {
  const a = html.indexOf(F_INI);
  const limpio = a < 0 ? html : html.slice(0, a) + html.slice(html.indexOf(F_FIN) + F_FIN.length);
  if (!texto) return limpio;
  if (limpio.split(ANCLA_FICHA).length !== 2) throw new Error('la ficha no tiene un único bloque de controles');
  const k = limpio.indexOf(ANCLA_FICHA) + 1;
  return `${limpio.slice(0, k)}${F_INI}<p class="aviso-fuente" data-aviso="sin-avance" style="background:rgba(245,158,11,.08);border-left:3px solid #98621c;padding:12px 16px"><strong>Sin cifra nueva esta semana.</strong> ${esc(texto)}</p>${F_FIN}${limpio.slice(k)}`;
}

/** Contenido nuevo de cada archivo que lleva el aviso (o que debe dejar de llevarlo): ruta → texto. */
export function generar(raiz) {
  const texto = r => readFileSync(resolve(raiz, r), 'utf8');
  const leer = r => JSON.parse(texto(r));
  const data = leer(`${leer('assets/boletin/actual.json').carpeta}/data.json`);
  const indice = leer('assets/boletin/history/index.json');
  const series = {};
  for (const d of data.diseases) if (!d.aggregate && indice.series[d.id]) series[d.id] = leer(`assets/boletin/history/${d.id}.json`).points;
  const { year, week } = data.meta;
  const r = analizar(series, year, week);
  const salida = new Map();
  const html = texto('boletin.html');
  if (html.includes(INI)) salida.set('boletin.html', html.slice(0, html.indexOf(INI)) + bloque(data, r) + html.slice(html.indexOf(FIN) + FIN.length));
  const fichas = r.ids.map(id => data.diseases.find(d => d.id === id)?.platform_id).filter(Boolean).sort();
  const aviso = fichas.length ? frase(year, week) : null;
  for (const f of readdirSync(raiz).filter(x => x.endsWith('.html') && x !== 'boletin.html')) {
    const id = f.slice(0, -5), actual = texto(f);
    if (fichas.includes(id) || actual.includes(F_INI)) salida.set(f, fichaConAviso(actual, fichas.includes(id) ? aviso : null));
  }
  if (existsSync(resolve(raiz, 'epibot/js'))) {
    salida.set(JS, `// Generado por scripts/radar_sin_avance.mjs con la foto vigente del radar; no editar a mano.\n(function (g) {\n  g.EPI_AVISO_SEMANA = Object.freeze(${JSON.stringify({ anio: year, semana: week, ids: fichas, texto: aviso }, null, 2).replace(/\n/g, '\n  ')});\n})(globalThis);\n`);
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
