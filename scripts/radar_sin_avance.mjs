#!/usr/bin/env node
// Aviso del radar cuando un boletín imprime guion y el mismo acumulado en muchos cuadros a la vez.
// No cambia ninguna cifra: compara, por categoría, el último punto nacional y estatal de la curva con el anterior.
// Regla: la semana vigente imprime «-» en el nacional, el acumulado del año es idéntico al del boletín previo en el
// total y en cada entidad, y al menos 6 de las 8 semanas previas imprimieron casos. Con menos de diez categorías no
// hay aviso ni antecedente: unos pocos cuadros sin casos son ordinarios.
import { readFileSync, writeFileSync } from 'node:fs';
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
<p>El boletín imprime guion en la semana ${data.meta.week} y el mismo acumulado de ${data.meta.year} que el boletín anterior, en el total y en cada entidad. Su simbología define el guion como «${esc(data.meta.symbols?.simbolos?.['-'] ?? 'no se presentaron casos')}», y así se conserva y se grafica. Que tantos cuadros se detengan a la vez sugiere una actualización pendiente de la fuente; el boletín no lo explica. No conviene leerlo como una baja de casos.${antes.length ? ` Ya había ocurrido con diez o más categorías en ${lista(antes)}.` : ''}</p>
<details><summary>Ver las categorías</summary><ul class="chips">${botones}</ul></details>
</aside>
${FIN}`;
}

export function generar(raiz) {
  const leer = r => JSON.parse(readFileSync(resolve(raiz, r), 'utf8'));
  const data = leer(`${leer('assets/boletin/actual.json').carpeta}/data.json`);
  const indice = leer('assets/boletin/history/index.json');
  const series = {};
  for (const d of data.diseases) if (!d.aggregate && indice.series[d.id]) series[d.id] = leer(`assets/boletin/history/${d.id}.json`).points;
  return bloque(data, analizar(series, data.meta.year, data.meta.week));
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const k = process.argv.indexOf('--root');
  const raiz = k > 0 ? process.argv[k + 1] : resolve(dirname(fileURLToPath(import.meta.url)), '..');
  const ruta = resolve(raiz, 'boletin.html');
  const html = readFileSync(ruta, 'utf8');
  if (html.includes(INI)) {
    const nuevo = html.slice(0, html.indexOf(INI)) + generar(raiz) + html.slice(html.indexOf(FIN) + FIN.length);
    if (process.argv.includes('--check')) {
      if (nuevo !== html) { console.error('boletin.html: el aviso de cuadros sin avance no está al día'); process.exit(1); }
      console.log('Aviso de cuadros sin avance al día.');
    } else writeFileSync(ruta, nuevo);
  }
}
