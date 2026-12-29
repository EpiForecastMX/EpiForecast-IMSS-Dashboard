// Opción «Pronóstico» del radar del boletín (orden del autor, alta_b44, 20-nov-2026: «que aquí … haya una opción
// además de ver cómo va la serie que pueda darme el forecast»). Con 2d2c3ffe fallan: no existían la opción, el
// módulo pronostico.mjs, el generador del exploratorio ni pronostico_exploratorio.json.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import vm from 'node:vm';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const leer = (rel) => readFileSync(resolve(root, rel), 'utf8');
const json = (rel) => JSON.parse(leer(rel));
const imp = (rel) => import(pathToFileURL(resolve(root, rel)).href);
const actual = json('assets/boletin/actual.json');
const data = json(`${actual.carpeta}/data.json`);
const indice = json('assets/boletin/history/index.json');
const cats = data.diseases.filter((e) => !e.aggregate);
const LEGACY = new Set(['depresion', 'parkinson', 'alzheimer', 'dengue']);
const ROTULO = 'Pronóstico exploratorio, no validado';
const ROTULO_NIVEL = 'Pronóstico exploratorio, no validado: nivel reciente sin estacionalidad';
const ROTULO_NOTAS = 'Pronóstico exploratorio, no validado: nacional, derivado del acumulado publicado en las notas del boletín (no del cuadro estatal)';

function estadoFicha() {
  const ctx = {};
  vm.createContext(ctx);
  vm.runInContext(leer('assets/site/estado-ficha.js'), ctx);
  return ctx.EpiEstadoFicha;
}

test('la opción «Pronóstico» existe para cada categoría no agregada de la foto vigente, y no para el agregado', async () => {
  const { fuentePronostico } = await imp('assets/boletin/pronostico.mjs');
  assert.equal(cats.length, data.meta.categories, 'categorías no agregadas = meta.categories');
  for (const e of cats) assert.ok(fuentePronostico(e), e.id);
  for (const e of data.diseases.filter((x) => x.aggregate)) assert.equal(fuentePronostico(e), null, e.id);
  const html = leer('boletin.html');
  assert.match(html, /<button type="button" id="tabPronostico" role="tab"[^>]*>Pronóstico<\/button>/);
  assert.match(html, /<button type="button" id="tabSerie" role="tab"[^>]*>Serie observada<\/button>/);
  assert.match(html, /id="forecastPanel" role="tabpanel"/);
  assert.match(html, /<script type="module" src="\/assets\/boletin\/pronostico_vista\.mjs\?v=\d+"><\/script>/);
  const radar = leer('assets/boletin/radar.js');
  assert.match(radar, /fuentePronostico\(d\)\?`<button class="button secondary" data-forecast="\$\{d\.id\}">Ver pronóstico<\/button>`/,
    'la ficha ofrece «Ver pronóstico» junto a «Ver curva histórica»');
  assert.match(leer('assets/boletin/curves.js'), /new CustomEvent\('radar:curva',\{detail:\{id\}\}\)/, 'la curva avisa la categoría elegida');
  // Cada categoría de la foto se puede elegir en el selector de la curva (histórico con su serie).
  for (const e of cats) assert.ok(indice.series[e.id], `sin serie histórica: ${e.id}`);
});

test('publicados del runner: la gráfica lee la serie nacional de su vista tal cual, con etiqueta fiel', async () => {
  const { desdeVista, tipoVista, etiquetaVista, fuentePronostico, SIN_ALTERNATIVA } = await imp('assets/boletin/pronostico.mjs');
  const E = estadoFicha();
  assert.equal(SIN_ALTERNATIVA, E.SIN_ALTERNATIVA);
  const ids = new Set();
  for (const e of cats) {
    const f = fuentePronostico(e);
    if (f.tipo !== 'publicado' || f.legacy) continue;
    ids.add(f.id);
    const v = json(`publication/${f.id}/vista.json`);
    const m = desdeVista(v, f.id);
    const nac = v.series['nacional|mx|general'];
    assert.ok(nac, `${f.id}: serie nacional general`);
    assert.deepEqual(m.pronostico, nac.pronostico.map(([ds, y]) => ({ ds, y })), f.id);
    assert.equal(m.pronostico.length, v.horizon_weeks, f.id);
    assert.equal(m.total_publicado, nac.pronostico_52_total, f.id);
    assert.equal(m.total, Math.round(m.pronostico.reduce((t, p) => t + p.y, 0) * 10) / 10, f.id);
    assert.equal(m.origen, `${v.origin[0]}-W${String(v.origin[1]).padStart(2, '0')}`, f.id);
    assert.equal(m.pagina, `${f.id}.html`);
    assert.ok(existsSync(resolve(root, m.pagina)), m.pagina);
    assert.equal(tipoVista(v), E.tipo(v), `${f.id}: misma semántica que estado-ficha.js`);
    assert.equal(m.etiqueta, etiquetaVista(v));
    assert.equal(m.etiqueta, E.etiqueta(v));
    if (e.status === 'Control publicado') {
      assert.match(m.rotulo, /^Control estacional, no validado/, f.id);
      assert.doesNotMatch(m.rotulo, /validación prospectiva (en curso|superada)/, f.id);
    } else {
      assert.equal(e.status, 'Publicada');
      assert.match(m.rotulo, /^Aceptado en su prueba única; validación prospectiva (superada|en curso|NO superada)/, f.id);
      if (v.verdict === 'FAIL') assert.doesNotMatch(m.rotulo, /en curso|(?<!NO )superada \(/, f.id);
      assert.ok(m.rotulo.includes(`(${v.weeks_available}/${v.weeks_required} semanas)`), f.id);
    }
    if (v.caida_al_control) assert.match(m.rotulo, /portafolio rechazado en su prueba única/, f.id);
    if (v.portafolio_igual_al_control === true) assert.match(m.rotulo, /sin alternativa con un año de historia/, f.id);
  }
  assert.equal(ids.size, data.meta.platform_published - LEGACY.size);
});

// Orden del autor (9-dic-2026, «Publicar con FAIL»): una vista FAIL 4/4 se rotula fiel, nunca en curso ni control.
test('una vista FAIL 4/4 recibe tipo «fail» y rótulo de validación NO superada, igual que la ficha', async () => {
  const { tipoVista, rotuloPublicado } = await imp('assets/boletin/pronostico.mjs');
  const E = estadoFicha();
  const v = { verdict: 'FAIL', weeks_available: 4, weeks_required: 4,
    publication_label: 'Validación prospectiva NO superada (4/4 semanas) · pronóstico puntual sin intervalos' };
  assert.equal(tipoVista(v), 'fail');
  assert.equal(E.tipo(v), 'fail');
  assert.equal(E.CORTO.fail, 'Validación prospectiva NO superada');
  const r = rotuloPublicado(v);
  assert.match(r, /validación prospectiva NO superada frente al control estacional \(4\/4 semanas\)/);
  assert.match(r, /no validado/);
  assert.doesNotMatch(r, /en curso|Control estacional, no validado/);
  // Sin las semanas completas, o como control, no hay tipo: la ficha queda neutra.
  assert.equal(tipoVista({ ...v, weeks_available: 3 }), null);
  assert.equal(E.tipo({ ...v, caida_al_control: {} }), null);
});

test('legacy: la gráfica lee los datos publicados de la portada (hero_series.json), 52 semanas con su motor', async () => {
  const { desdeLegacy } = await imp('assets/boletin/pronostico.mjs');
  const hero = json('hero_series.json');
  for (const id of LEGACY) {
    assert.ok(cats.some((e) => e.platform_id === id), id);
    const s = hero.series.find((x) => x.key === id);
    const m = desdeLegacy(hero, id);
    assert.deepEqual(m.pronostico, s.d.flatMap((ds, i) => (s.y[i] == null ? [] : [{ ds, y: s.y[i] }])), id);
    assert.equal(m.pronostico.length, 52, id);
    assert.ok(m.rotulo.includes(`motor nacional ${s.motor}`) && m.rotulo.includes(`corte ${s.corte}`), id);
    assert.ok(existsSync(resolve(root, m.pagina)), m.pagina);
  }
});

// Tramo consistente más reciente de una serie de notas, recalculado sin el generador: boletines consecutivos del
// mismo año cuyo acumulado no baja. La vía de notas sólo aplica si deja al menos una semana derivada (dos boletines).
function tramoIndependiente(puntos) {
  const ps = [...puntos].sort((a, b) => a.anio - b.anio || a.semana - b.semana);
  let i = ps.length - 1;
  while (i > 0 && ps[i - 1].anio === ps[i].anio && ps[i - 1].semana === ps[i].semana - 1 && ps[i].acumulado >= ps[i - 1].acumulado) i--;
  return ps.slice(i);
}
const viaNotasEsperada = () => new Set(Object.values(json('assets/boletin/history/notas_acumulados.json').series)
  .filter((s) => tramoIndependiente(s.puntos).length >= 2).map((s) => s.categoria));

// Cálculo independiente del método declarado (no reutiliza el generador).
function independiente(e) {
  const v = new Map();
  for (const p of json(indice.series[e.id].path.slice(1)).points) {
    const x = p.n?.[0];
    const g = e.guion && e.guion.semantica === 'no_publicado' && (e.guion.desde == null || p.y >= e.guion.desde);
    v.set(`${p.y}-${p.w}`, typeof x === 'number' ? x : x === '-' && !g ? 0 : null);
  }
  return v;
}

test('exploratorio: archivo al día, método declarado, 52 semanas consecutivas y cada cifra recalculada', async () => {
  const { generar } = await imp('scripts/radar_pronostico_exploratorio.mjs');
  const ruta = `${actual.carpeta}/pronostico_exploratorio.json`;
  assert.ok(existsSync(resolve(root, ruta)), ruta);
  const { texto } = generar(root);
  assert.equal(leer(ruta), texto, 'pronostico_exploratorio.json desactualizado: node scripts/radar_pronostico_exploratorio.mjs');
  const doc = JSON.parse(texto);
  assert.equal(doc.rotulo, ROTULO);
  assert.equal(doc.metodo.nombre, 'media_estacional_misma_semana');
  assert.equal(doc.metodo.horizonte_semanas, 52);
  assert.equal(doc.metodo.max_anios, 3);
  assert.equal(doc.metodo.intervalos, false);
  assert.equal(doc.metodo.prueba_de_desempeno, false);
  assert.match(doc.advertencia, /sin prueba de desempeño|No tiene prueba de desempeño/);
  assert.equal(doc.fuente.foto, `${data.meta.year}-W${String(data.meta.week).padStart(2, '0')}`);
  const sinRelease = cats.filter((e) => !e.platform_id);
  assert.deepEqual(Object.keys(doc.categorias).sort(), sinRelease.map((e) => e.id).sort());
  assert.ok(sinRelease.some((e) => e.status === 'Rechazada' && /covid/i.test(e.name)), 'Covid-19 rechazada está incluida');
  const E = estadoFicha();
  const viaNotas = viaNotasEsperada();
  const sinBaseEstacional = [];
  for (const e of sinRelease) {
    const c = doc.categorias[e.id];
    assert.ok(c.motivo_sin_modelo.length > 30, e.id);
    if (e.status === 'No modelable') assert.ok(c.motivo_sin_modelo.endsWith(`: ${e.reason.charAt(0).toLowerCase()}${e.reason.slice(1)}`), e.id);
    if (e.status === 'Rechazada') assert.match(c.motivo_sin_modelo, /^Rechazada/, e.id);
    const v = independiente(e);
    const puntos = json(indice.series[e.id].path.slice(1)).points;
    const conCifra = puntos.filter((p) => v.get(`${p.y}-${p.w}`) != null);
    if (c.metodo === 'solo_observado') {
      // Plan canónico del EpiBot 3.3: sólo los casos impresos, por decisión y no por falta de cifras.
      assert.ok(['p12b2', 'p23b2', 'p46b1'].includes(e.id), `${e.id}: sólo observado fuera de la lista`);
      assert.equal(c.pronostico, null);
      assert.equal(c.rotulo, 'Casos impresos en el boletín, sin modelo');
      assert.match(c.sin_pronostico, /^El radar muestra sólo los casos impresos en el boletín, sin modelo/);
      continue;
    }
    if (!c.pronostico) {
      // Sólo sin pronóstico si nunca hubo una cifra semanal en toda la historia del radar.
      assert.equal(conCifra.length, 0, `${e.id}: tiene cifras y quedó sin pronóstico`);
      assert.match(c.sin_pronostico, /^Nunca se imprimió una cifra semanal de esta categoría en ninguna foto del radar/, e.id);
      continue;
    }
    assert.equal(c.pronostico.length, 52, e.id);
    const ultimo = puntos.at(-1);
    assert.deepEqual(c.origen, [ultimo.y, ultimo.w], `${e.id}: origen = último periodo impreso`);
    c.pronostico.forEach((s, k) => assert.deepEqual([s.y, s.w], [...E.semanaMas(c.origen[0], c.origen[1], k + 1)], `${e.id} semana ${k + 1}`));
    assert.equal(c.metodo === 'nivel_reciente_acumulado_de_notas', viaNotas.has(e.id), `${e.id}: vía de notas según su tramo`);
    if (c.metodo === 'nivel_reciente_acumulado_de_notas') {
      // Sólo cuando el cuadro nunca publicó una cifra semanal reciente; se verifica aparte con las notas.
      assert.equal(v.get(`${ultimo.y}-${ultimo.w}`), null, `${e.id}: el cuadro sí tiene cifra en el último periodo`);
      assert.equal(c.rotulo, ROTULO_NOTAS);
      continue;
    }
    // ¿Tenía base la referencia estacional? (origen con cifra y las 52 semanas con al menos un año base)
    const estacionalPosible = v.get(`${c.origen[0]}-${c.origen[1]}`) != null &&
      c.pronostico.every((s) => [1, 2, 3].some((d) => v.get(`${s.y - d}-${s.w}`) != null));
    if (!estacionalPosible) sinBaseEstacional.push(e.id);
    if (c.metodo === 'nivel_reciente_sin_estacionalidad') {
      assert.equal(estacionalPosible, false, `${e.id}: respaldo sólo si la estacional no tiene base`);
      assert.equal(c.rotulo, ROTULO_NIVEL);
      assert.ok(c.motivo_respaldo.length > 40, e.id);
      const usadas = conCifra.slice(-8);
      assert.equal(c.n_semanas_base, usadas.length, e.id);
      assert.deepEqual(c.semanas_base.map((b) => [b.y, b.w, b.valor]), usadas.map((p) => [p.y, p.w, v.get(`${p.y}-${p.w}`)]), e.id);
      const nivel = Math.round((usadas.reduce((t, p) => t + v.get(`${p.y}-${p.w}`), 0) / usadas.length) * 10) / 10;
      assert.equal(c.nivel, nivel, e.id);
      for (const s of c.pronostico) assert.equal(s.valor, nivel, `${e.id}: plano`);
      const yw = (p) => `${p.y}-W${String(p.w).padStart(2, '0')}`;
      assert.equal(c.periodo_base, `${yw(usadas[0])} a ${yw(usadas.at(-1))}`, e.id);
      if (usadas.some((p) => p.n?.[0] === '-')) assert.match(c.nota_base, /(guiones impresos|un guion impreso) que la simbología/, e.id);
      continue;
    }
    assert.equal(c.metodo, 'media_estacional_misma_semana', e.id);
    assert.equal(c.rotulo, ROTULO);
    assert.equal(estacionalPosible, true, e.id);
    c.pronostico.forEach((s) => {
      const base = [1, 2, 3].map((d) => [s.y - d, v.get(`${s.y - d}-${s.w}`)]).filter(([, x]) => x != null);
      assert.ok(base.length >= 1, `${e.id} ${s.y}-W${s.w}: sin base no hay cifra`);
      assert.deepEqual(s.anios, base.map(([a]) => a), `${e.id} ${s.y}-W${s.w}`);
      const media = base.reduce((t, [, x]) => t + x, 0) / base.length;
      assert.equal(s.valor, Math.round(media * 10) / 10, `${e.id} ${s.y}-W${s.w}`);
    });
  }
  // Respaldo de nivel reciente para todas las que no tenían base estacional; sarampión nunca imprimió una cifra
  // semanal (guion de cifra no publicada desde que existe su cuadro, 2025): no recibe un cero inventado.
  assert.equal(doc.respaldo.nombre, 'nivel_reciente_sin_estacionalidad');
  assert.equal(doc.respaldo.rotulo, ROTULO_NIVEL);
  assert.equal(doc.respaldo.max_semanas, 8);
  // Plan canónico 3.3: sólo influenza, COVID-19 y febril exantemática quedan sin referencia, por decisión.
  assert.deepEqual(Object.entries(doc.categorias).filter(([, c]) => !c.pronostico).map(([k]) => k).sort(), ['p12b2', 'p23b2', 'p46b1']);
  // Qué categorías van por cada vía sale de la regla (scripts/README_radar_boletin.md), recalculada arriba: notas si su
  // tramo deja semanas derivadas; respaldo de nivel reciente si, fuera de esa vía, la estacional no tiene base.
  const nivelDoc = Object.entries(doc.categorias).filter(([, c]) => c.metodo === 'nivel_reciente_sin_estacionalidad').map(([k]) => k).sort();
  assert.deepEqual(nivelDoc, [...sinBaseEstacional].sort());
  assert.deepEqual(Object.entries(doc.categorias).filter(([, c]) => c.metodo === 'nivel_reciente_acumulado_de_notas').map(([k]) => k).sort(),
    [...viaNotas].sort());
  // Foto 2026-w50, comprobado con las curvas y las notas:
  //  - Asfixia (p80b1) y ahogamiento (p80b2) tienen cuadro desde 2025-W47 (boletín 48 de 2025). Con origen 2026-W45
  //    la semana 2026-W46 no tenía año base; desde el origen 2026-W46 las 52 semanas siguientes lo tienen y usan la
  //    referencia estacional.
  //  - Quemaduras solares (p80b3) empieza en 2026-W01: 2026-W50..W52 siguen sin año base (tres semanas).
  //  - P. falciparum (p33b1) recupera la vía de notas: el boletín 47 rectificó dos casos importados (de 6 a 5) y cortó
  //    el tramo; del 48 al 50, que repiten el acumulado de 5, el tramo nuevo deja tres semanas derivadas.
  assert.deepEqual(nivelDoc, ['p80b3']);
  for (const k of ['p80b1', 'p80b2']) assert.deepEqual([doc.categorias[k].metodo, ...doc.categorias[k].origen], ['media_estacional_misma_semana', 2026, 49], k);
  assert.match(doc.categorias.p80b3.motivo_respaldo, /^3 de las 52 semanas siguientes al origen no tienen la misma semana impresa/);
  assert.deepEqual([...viaNotas].sort(), ['p10b2', 'p33b1']);
  assert.equal(doc.conteo.con_pronostico, doc.conteo.estacional + doc.conteo.nivel_reciente + doc.conteo.notas);
  assert.equal(doc.conteo.sin_pronostico, doc.conteo.solo_observado);
  assert.equal(doc.conteo.solo_observado, 3);
  assert.equal(doc.solo_observado.rotulo, 'Casos impresos en el boletín, sin modelo');
});

test('exploratorio: el rótulo obligatorio aparece en la gráfica, la ficha, la cobertura y la página', async () => {
  const { ROTULO_EXPLORATORIO, ADVERTENCIA_EXPLORATORIO, desdeExploratorio } = await imp('assets/boletin/pronostico.mjs');
  assert.equal(ROTULO_EXPLORATORIO, ROTULO);
  assert.match(ADVERTENCIA_EXPLORATORIO, /sin prueba de desempeño|No tiene prueba de desempeño/);
  assert.match(ADVERTENCIA_EXPLORATORIO, /intervalos/);
  const vista = leer('assets/boletin/pronostico_vista.mjs');
  assert.match(vista, /class="forecast-watermark" aria-label="\$\{esc\(m\.rotulo\)\}">\$\{esc\(l1\)\}\$\{l2 \? `<tspan[^`]*>\$\{esc\(l2\)\}<\/tspan>` : ''\}/, 'rótulo completo dentro de la gráfica');
  assert.match(vista, /<b>\$\{esc\(m\.rotulo\)\}\.<\/b> \$\{esc\(m\.motivo\)\} \$\{esc\(m\.advertencia\)\}\$\{base\}/, 'rótulo, motivo, advertencia y semanas base');
  const radar = leer('assets/boletin/radar.js');
  assert.match(radar, /<b>\$\{esc\(ROTULO_EXPLORATORIO\)\}\.<\/b> «Ver pronóstico» muestra una referencia estacional nacional simple/);
  assert.match(leer('boletin.html'), /«Pronóstico exploratorio, no validado»/);
  const doc = json(`${actual.carpeta}/pronostico_exploratorio.json`);
  const id = Object.keys(doc.categorias).find((k) => doc.categorias[k].pronostico);
  const m = desdeExploratorio(doc, id);
  assert.equal(m.rotulo, ROTULO);
  assert.equal(m.pronostico.length, 52);
  assert.ok(m.motivo && m.advertencia && m.enlace.href);
  const { ROTULO_NIVEL_RECIENTE, ADVERTENCIA_NIVEL_RECIENTE } = await imp('assets/boletin/pronostico.mjs');
  assert.equal(ROTULO_NIVEL_RECIENTE, ROTULO_NIVEL);
  assert.match(ADVERTENCIA_NIVEL_RECIENTE, /No tiene estacionalidad, prueba de desempeño ni intervalos/);
  const nivelIds = Object.keys(doc.categorias).filter((k) => doc.categorias[k].metodo === 'nivel_reciente_sin_estacionalidad');
  assert.ok(nivelIds.length >= 1, 'al menos una categoría con el respaldo de nivel reciente');
  for (const k of nivelIds) {
    const n = desdeExploratorio(doc, k);
    assert.equal(n.rotulo, ROTULO_NIVEL, k);
    assert.equal(n.advertencia, ADVERTENCIA_NIVEL_RECIENTE, k);
    assert.ok(n.base && n.base.n >= 1 && n.base.periodo && n.motivo_respaldo, k);
    assert.equal(n.pronostico.length, 52, k);
  }
  assert.match(radar, /<b>\$\{esc\(ROTULO_NIVEL_RECIENTE\)\}\.<\/b> «Ver pronóstico» muestra un valor plano de 52 semanas/);
  assert.match(leer('boletin.html'), /«Pronóstico exploratorio, no validado: nivel reciente sin estacionalidad»/);
});

test('cobertura: 100 % con opción «Pronóstico», desglosada en publicado, exploratorio, sólo observado y sin historia', async () => {
  const { coberturaPronostico, textoCoberturaPronostico, summarizeCoverage } = await imp('assets/boletin/coverage.mjs');
  const doc = json(`${actual.carpeta}/pronostico_exploratorio.json`);
  const c = coberturaPronostico(data.diseases, doc);
  assert.equal(c.total, cats.length);
  assert.equal(c.con_opcion, c.total);
  assert.equal(c.sin_opcion, 0);
  assert.equal(c.pct, 100);
  assert.equal(c.publicado, summarizeCoverage(data.diseases).covered);
  assert.equal(c.exploratorio, doc.conteo.estacional);
  assert.equal(c.nivel_reciente, doc.conteo.nivel_reciente);
  assert.equal(c.notas, doc.conteo.notas);
  assert.equal(c.solo_observado, doc.conteo.solo_observado);
  assert.equal(c.solo_observado, 3, 'influenza, COVID-19 y febril exantemática');
  assert.equal(c.sin_historia, doc.conteo.sin_pronostico - doc.conteo.solo_observado);
  assert.equal(c.publicado + c.exploratorio + c.nivel_reciente + c.notas + c.solo_observado + c.sin_historia, c.total);
  assert.equal(c.con_pronostico, c.total - c.solo_observado, 'todas con pronóstico salvo las de sólo casos impresos');
  assert.equal(c.sin_historia, 0);
  const t = textoCoberturaPronostico(c);
  assert.ok(t.includes(`${c.solo_observado} sólo con los casos impresos en el boletín, sin modelo`), t);
  assert.ok(t.startsWith(`${c.total} de ${c.total} categorías (100 %) tienen la opción «Pronóstico»`), t);
  assert.ok(t.includes(`${c.publicado} con pronóstico publicado`), t);
  assert.ok(t.includes(`${c.exploratorio} con pronóstico exploratorio estacional, no validado`), t);
  assert.ok(t.includes(`${c.nivel_reciente} con pronóstico exploratorio de nivel reciente sin estacionalidad, no validado`), t);
  assert.ok(t.includes(`${c.notas} con pronóstico exploratorio nacional derivado del acumulado publicado en las notas del boletín, no validado`), t);
  assert.ok(!t.includes('sin ningún pronóstico'), t);
  assert.match(leer('assets/boletin/radar.js'), /c\.publicado\/c\.total\*1000\)\/10:0\)\.toLocaleString\('es-MX'\)\)\} %<\/strong> de las categorías con pronóstico publicado; el resto, con pronóstico exploratorio, no validado, o sólo con los casos impresos/);
  assert.match(leer('assets/boletin/radar.js'), /renderForecastCoverage\(\)/);
  assert.match(leer('boletin.html'), /<div id="forecastCoverage" class="forecast-coverage"/);
  // Sin el exploratorio, la cobertura lo dice: las categorías sin release no cuentan como cubiertas.
  const sin = coberturaPronostico(data.diseases, null);
  assert.equal(sin.sin_opcion, cats.length - c.publicado);
});

test('el generador semanal regenera el exploratorio al activar cada foto', () => {
  const py = leer('scripts/boletin_semana_activa.py');
  assert.match(py, /scripts\/radar_pronostico_exploratorio\.mjs'\), '--root', str\(raiz\)\]/);
  assert.match(leer('assets/boletin/textos.mjs'), /pronostico: rutaFoto\(actual, 'pronostico_exploratorio\.json'\)/);
});

test('EpiBot: menciona la referencia exploratoria de una no modelable sin dar sus cifras', async () => {
  const { respuestaNoModelableRag } = await imp('epibot/netlify/lib/radar_no_modelable.mjs');
  const doc = json(`${actual.carpeta}/pronostico_exploratorio.json`);
  const e = data.diseases.find((x) => x.id === 'p58b2');
  const r = respuestaNoModelableRag(`${e.name} ${e.code}`, data, { exploratorio: doc });
  assert.ok(r && r.includes(`«${ROTULO}»`), r);
  assert.match(r, /no tiene modelo validado, pronóstico publicado ni control estacional/);
  const total = Math.round(doc.categorias[e.id].pronostico.reduce((t, s) => t + s.valor, 0)).toLocaleString('es-MX');
  assert.ok(!r.includes(total), 'sin cifras del exploratorio');
  // Plan canónico 3.3: influenza no ofrece referencia exploratoria; dice que el radar muestra sólo los casos impresos.
  const flu = respuestaNoModelableRag('influenza J09-J11', data, { exploratorio: doc });
  assert.ok(flu.includes('muestra sólo los casos impresos en el boletín, sin modelo ni referencia exploratoria'), flu);
  assert.ok(!flu.includes(`«${ROTULO}»`), flu);
  const bot = leer('epibot/js/radar_boletin.js');
  assert.match(bot, /'\[Categorías sin modelo validado\]\(\.\.\/no_modelables\.html\)\. ' \+ referencia\(e, radar\)/);
});

test('notas del boletín: acumulados nacionales con evidencia, tramo consistente y casos semanales por diferencia', async () => {
  const notas = json('assets/boletin/history/notas_acumulados.json');
  const { leerBoletin, agregar } = await imp('scripts/radar_notas_acumulados.mjs');
  const { tramoNotas } = await imp('scripts/radar_pronostico_exploratorio.mjs');
  assert.equal(notas.schema, 'radar_notas_acumulados.v1');
  assert.deepEqual(Object.values(notas.series).map((s) => s.categoria).sort(), ['p10b2', 'p33b1']);
  for (const s of Object.values(notas.series)) {
    assert.ok(s.puntos.length >= 20, s.nombre);
    for (const p of s.puntos) {
      assert.match(p.boletin, /^\d{4}_sem\d{2}$/);
      assert.equal(p.archivo, `${p.boletin}.txt`);
      assert.ok(Number.isInteger(p.pagina) && p.pagina > 0, p.boletin);
      assert.ok(Number.isInteger(p.acumulado) && p.acumulado >= 0, p.boletin);
      assert.ok(p.frase.length > 30, p.boletin);
    }
  }
  // La foto vigente trae su boletin.txt: reagregarlo reproduce el mismo documento (idempotente).
  const txt = leer(`${actual.carpeta}/boletin.txt`);
  assert.deepEqual(agregar(notas, txt, '2026_sem50'), notas);
  // Boletín 50, p. 33: «… nueve casos importados … en cinco la especie Plasmodium falciparum …» (del 47 al 49, igual; el 46 decía seis).
  const f50 = leerBoletin(txt, '2026_sem50').falciparum;
  assert.equal(f50.acumulado, 5);
  assert.match(f50.frase, /en cinco la especie Plasmodium falciparum/);
  // Tramo: corta en el cambio de año, en un boletín faltante y si el acumulado baja (falla cerrado).
  const P = (anio, semana, acumulado) => ({ boletin: `${anio}_sem${String(semana).padStart(2, '0')}`, anio, semana, acumulado, se_impresa: semana });
  assert.deepEqual(tramoNotas([P(2025, 52, 7), P(2026, 1, 1), P(2026, 2, 3)]).semanales, [{ y: 2026, w: 2, valor: 2 }]);
  assert.match(tramoNotas([P(2026, 1, 1), P(2026, 3, 3), P(2026, 4, 5)]).corte, /falta el boletín entre 2026_sem01 y 2026_sem03/);
  assert.deepEqual(tramoNotas([P(2026, 1, 1), P(2026, 3, 3), P(2026, 4, 5)]).semanales, [{ y: 2026, w: 4, valor: 2 }]);
  const baja = tramoNotas([P(2026, 1, 4), P(2026, 2, 6), P(2026, 3, 5), P(2026, 4, 7)]);
  assert.match(baja.corte, /el acumulado baja de 6 \(2026_sem02\) a 5 \(2026_sem03\)/);
  assert.deepEqual(baja.semanales, [{ y: 2026, w: 4, valor: 2 }]);
  // Recalculo independiente de los dos pronósticos derivados de las notas.
  const doc = json(`${actual.carpeta}/pronostico_exploratorio.json`);
  for (const s of Object.values(notas.series)) {
    const c = doc.categorias[s.categoria];
    const tramo = tramoIndependiente(s.puntos);
    if (tramo.length < 2) {
      // Un tramo de un solo boletín no deja semanas derivadas: la categoría no usa la vía de notas.
      assert.notEqual(c.metodo, 'nivel_reciente_acumulado_de_notas', s.nombre);
      assert.equal(c.fuente_notas, undefined, s.nombre);
      continue;
    }
    const sem = tramo.slice(1).map((b, k) => b.acumulado - tramo[k].acumulado).slice(-8);
    const nivel = Math.round((sem.reduce((a, b) => a + b, 0) / sem.length) * 10) / 10;
    assert.equal(c.metodo, 'nivel_reciente_acumulado_de_notas', s.nombre);
    assert.equal(c.rotulo, ROTULO_NOTAS);
    assert.equal(c.nivel, nivel, s.nombre);
    assert.deepEqual(c.semanas_base.map((b) => b.valor), sem, s.nombre);
    assert.equal(c.fuente_notas.tramo.length, tramo.length, s.nombre);
    assert.ok(c.pronostico.every((x) => x.valor === nivel) && c.pronostico.length === 52, s.nombre);
  }
  // Sarampión: el tramo termina en 2025-W53 (las notas no imprimen el acumulado en 2026) y se declara.
  assert.match(doc.categorias.p10b2.nota_base, /por última vez en el boletín 2025_sem53/);
  assert.match(doc.categorias.p10b2.nota_base, /2025_sem36 la frase dice semana 35/);
  // P. falciparum: hasta el boletín 46 usaba el tramo 2026-W25..W46. El boletín 47 rectifica a negativos dos casos
  // importados (p. 33) y el acumulado baja de 6 a 5: el tramo se corta ahí. Con los boletines 48 a 50 (acumulado 5) el
  // tramo nuevo W47..W50 deja tres semanas derivadas, de 0 casos, y el nivel plano es 0. Es la regla vigente; queda
  // señalado al autor porque las notas sí imprimen casos en 2026.
  const falc = notas.series.falciparum.puntos;
  assert.match(tramoNotas(falc).corte, /el acumulado baja de 6 \(2026_sem46\) a 5 \(2026_sem47\)/);
  assert.deepEqual(tramoNotas(falc).semanales, [{ y: 2026, w: 48, valor: 0 }, { y: 2026, w: 49, valor: 0 }, { y: 2026, w: 50, valor: 0 }]);
  assert.deepEqual([doc.categorias.p33b1.metodo, doc.categorias.p33b1.periodo_base, doc.categorias.p33b1.nivel],
    ['nivel_reciente_acumulado_de_notas', '2026-W48 a 2026-W50', 0]);
  // La activación semanal agrega el boletín de la foto antes de generar el exploratorio.
  assert.match(leer('scripts/boletin_semana_activa.py'), /radar_notas_acumulados\.mjs'\), '--root', str\(raiz\),\s*'--agrega', str\(txt\)/);
  const { ROTULO_NOTAS: R } = await imp('assets/boletin/pronostico.mjs');
  assert.equal(R, ROTULO_NOTAS);
  assert.match(leer('assets/boletin/radar.js'), /<b>\$\{esc\(ROTULO_NOTAS\)\}\.<\/b> «Ver pronóstico» muestra un valor plano de 52 semanas/);
});

// --- Auditoría Codex (AUDITORIA_RADAR_PRON.md): con 3d8ca2f8 fallan las cuatro. ---

/** DOM mínimo para correr pronostico_vista.mjs en node, con fetch servido desde el disco. */
async function bootVista(search, falla = () => false) {
  const byId = new Map(), docListeners = {};
  const el = (id) => {
    if (byId.has(id)) return byId.get(id);
    const attrs = {}, listeners = {};
    let inner = '', text = '';
    const e = {
      id, hidden: false, value: '', options: [], focused: false,
      classList: { toggle() {}, add() {}, remove() {} },
      get innerHTML() { return inner; }, set innerHTML(v) { inner = String(v); text = inner.replace(/<[^>]+>/g, ''); },
      get textContent() { return text; }, set textContent(v) { text = String(v); inner = text; },
      setAttribute(k, v) { attrs[k] = String(v); }, getAttribute(k) { return attrs[k] ?? null; },
      addEventListener(t, f) { (listeners[t] ??= []).push(f); },
      dispatch(t, ev = {}) { for (const f of listeners[t] ?? []) f({ preventDefault() {}, ...ev }); },
      focus() { e.focused = true; }, close() {}, scrollIntoView() {}, dispatchEvent() {},
    };
    byId.set(id, e);
    return e;
  };
  const saved = { document: globalThis.document, window: globalThis.window, location: globalThis.location, history: globalThis.history, fetch: globalThis.fetch, matchMedia: globalThis.matchMedia, err: console.error };
  globalThis.window = { addEventListener() {} };
  globalThis.document = { getElementById: el, addEventListener(t, f) { (docListeners[t] ??= []).push(f); } };
  globalThis.location = new URL(`http://x/boletin.html${search}`);
  globalThis.history = { replaceState() {} };
  globalThis.matchMedia = () => ({ matches: true });
  globalThis.fetch = async (url) => {
    const rel = String(url).replace(/^\//, '').replace(/\?.*$/, '');
    if (falla(rel)) return { ok: false, json: async () => null };
    return { ok: true, json: async () => JSON.parse(leer(rel)) };
  };
  console.error = () => {};
  const espera = () => new Promise((r) => setTimeout(r, 60));
  await import(`${pathToFileURL(resolve(root, 'assets/boletin/pronostico_vista.mjs')).href}?t=${Math.random()}`);
  await espera();
  const restaura = () => Object.assign(globalThis, { document: saved.document, window: saved.window, location: saved.location, history: saved.history, fetch: saved.fetch, matchMedia: saved.matchMedia }) && (console.error = saved.err);
  return { el, espera, restaura, curva: async (id) => { for (const f of docListeners['radar:curva'] ?? []) f({ detail: { id } }); await espera(); } };
}

test('Codex 1: al cambiar de categoría se limpia el panel y, si la carga falla, sólo queda el error', async () => {
  let fallar = false;
  const v = await bootVista('?padecimiento=p60b2&vista=pronostico', (rel) => fallar && rel.includes('publication/hipertension_i10/'));
  try {
    assert.match(v.el('forecastTitle').textContent, /Anorexia/);
    assert.ok(v.el('forecastChart').innerHTML.includes('<svg'));
    assert.equal(v.el('forecastBody').hidden, false);
    fallar = true;
    await v.curva('p49b1');
    assert.equal(v.el('forecastBody').hidden, true, 'resultado anterior oculto');
    assert.doesNotMatch(v.el('forecastTitle').textContent, /Anorexia/);
    assert.equal(v.el('forecastChart').innerHTML, '');
    assert.equal(v.el('forecastStats').innerHTML, '');
    assert.equal(v.el('forecastStatus').hidden, false);
    assert.match(v.el('forecastStatus').textContent, /No se pudo cargar \/publication\/hipertension_i10\/vista\.json/);
  } finally { v.restaura(); }
  assert.match(leer('boletin.html'), /<div class="curve-panel forecast-panel" id="forecastBody" hidden>/);
});

test('Codex 4: pestañas con flechas, Inicio y Fin, y tabindex según el patrón ARIA', async () => {
  const html = leer('boletin.html');
  assert.match(html, /id="tabSerie" role="tab" aria-selected="true" aria-controls="seriePanel" tabindex="0"/);
  assert.match(html, /id="tabPronostico" role="tab" aria-selected="false" aria-controls="forecastPanel" tabindex="-1"/);
  const v = await bootVista('?padecimiento=p70b1');
  try {
    const s = v.el('tabSerie'), p = v.el('tabPronostico');
    assert.equal(s.getAttribute('tabindex'), '0');
    assert.equal(p.getAttribute('tabindex'), '-1');
    s.dispatch('keydown', { key: 'ArrowRight' });
    await v.espera();
    assert.equal(p.getAttribute('aria-selected'), 'true');
    assert.equal(p.getAttribute('tabindex'), '0');
    assert.equal(s.getAttribute('tabindex'), '-1');
    assert.equal(p.focused, true);
    assert.equal(v.el('forecastPanel').hidden, false);
    p.dispatch('keydown', { key: 'Home' });
    assert.equal(s.getAttribute('aria-selected'), 'true');
    assert.equal(s.focused, true);
    s.dispatch('keydown', { key: 'End' });
    assert.equal(p.getAttribute('aria-selected'), 'true');
    p.dispatch('keydown', { key: 'ArrowLeft' });
    assert.equal(s.getAttribute('aria-selected'), 'true');
    await v.espera();
  } finally { v.restaura(); }
});

test('Codex 3: la suma mostrada coincide con los puntos y el total publicado distinto se explica', async () => {
  const { desdeLegacy } = await imp('assets/boletin/pronostico.mjs');
  const hero = json('hero_series.json');
  for (const id of LEGACY) {
    const m = desdeLegacy(hero, id);
    assert.equal(m.total, m.pronostico.reduce((t, p) => t + p.y, 0), id);
    assert.equal(m.total_publicado, hero.series.find((x) => x.key === id).casos, id);
  }
  const v = await bootVista('?padecimiento=p70b1&vista=pronostico');
  try {
    const m = desdeLegacy(hero, 'depresion');
    assert.match(v.el('forecastStats').innerHTML, new RegExp(`Suma de las semanas mostradas</span><strong>${m.total.toLocaleString('es-MX')}<`));
    if (m.total !== m.total_publicado) {
      assert.ok(v.el('forecastCaption').textContent.includes(`La fuente publica un total de ${m.total_publicado.toLocaleString('es-MX')} para estas 52 semanas; la suma de las cifras semanales mostradas es ${m.total.toLocaleString('es-MX')} porque cada semana se publica redondeada.`));
    }
  } finally { v.restaura(); }
});

test('Codex 2: EpiBot y RAG nombran el método real de cada categoría, leído del JSON, sin cifras', async () => {
  const doc = json(`${actual.carpeta}/pronostico_exploratorio.json`);
  const { respuestaNoModelableRag } = await imp('epibot/netlify/lib/radar_no_modelable.mjs');
  const { compactaRadar, respuestaRadar } = await imp('epibot/js/radar_boletin.js');
  const radar = compactaRadar(actual, data, doc);
  // El texto esperado sale del método que declara el JSON de la foto, no de una lista fija por categoría.
  const POR_METODO = {
    nivel_reciente_acumulado_de_notas: [/media de los casos semanales recientes que salen del acumulado nacional publicado en las notas del boletín \(no del cuadro estatal\), sin estacionalidad/, ROTULO_NOTAS],
    nivel_reciente_sin_estacionalidad: [/un valor plano igual a la media de las últimas semanas con cifra impresa, sin estacionalidad/, ROTULO_NIVEL],
    media_estacional_misma_semana: [/la media de la misma semana epidemiológica en los años anteriores impresos/, ROTULO],
  };
  const casos = [['sarampión B05', 'p10b2'], ['asfixia W75-W84', 'p80b1'], ['quemaduras solares L55', 'p80b3'], ['rubéola B06', 'p10b3']]
    .map(([q, id]) => [q, id, ...POR_METODO[doc.categorias[id].metodo]]);
  // Los tres métodos con pronóstico quedan cubiertos por las consultas.
  assert.deepEqual([...new Set(casos.map(([, id]) => doc.categorias[id].metodo))].sort(), Object.keys(POR_METODO).sort());
  for (const [q, id, metodo, rotulo] of casos) {
    const c = doc.categorias[id];
    const r = respuestaNoModelableRag(q, data, { exploratorio: doc });
    assert.ok(r, q);
    assert.match(r, metodo, q);
    assert.ok(r.includes(`«${rotulo}»`), q);
    if (c.metodo !== 'media_estacional_misma_semana') assert.doesNotMatch(r, /media estacional|misma semana/, q);
    if (c.nivel != null) assert.ok(!r.includes(String(c.nivel)) && !r.includes(c.nivel.toLocaleString('es-MX')), `${q}: sin cifras`);
    const e = radar.diseases.find((x) => x.id === id);
    const kb = respuestaRadar([e], radar, null);
    assert.match(kb, metodo, `KB ${q}`);
    if (c.metodo !== 'media_estacional_misma_semana') assert.doesNotMatch(kb, /media estacional|misma semana/, `KB ${q}`);
  }
  assert.match(leer('epibot/netlify/functions/rag.mjs'), /respuestaNoModelableRag\(qEfectiva, leerRadar\(\), \{ exploratorio: leerExploratorioRadar\(\) \}\)/);
  assert.match(leer('netlify.toml'), /"assets\/boletin\/\*\/pronostico_exploratorio\.json"/);
  assert.match(leer('epibot/js/radar_boletin.js'), /pronostico_exploratorio\.json`\)/);
});

test('Reauditoría: F50 → hipertensión con fallo de la carga histórica cambia el pronóstico sin depender de la curva', async () => {
  // La serie histórica de hipertensión falla; el pronóstico se carga igual desde el selector.
  const v = await bootVista('?padecimiento=p60b2&vista=pronostico', (rel) => rel.startsWith('assets/boletin/history/p49b1'));
  try {
    assert.match(v.el('forecastTitle').textContent, /Anorexia/);
    const sel = v.el('curveDisease');
    sel.value = 'p49b1';
    sel.dispatch('change', { target: sel });
    await v.espera();
    assert.match(v.el('forecastTitle').textContent, /^Hipertensión arterial/);
    assert.doesNotMatch(v.el('forecastLabel').innerHTML + v.el('forecastCaption').textContent, /Anorexia|anorexia_f50/);
    assert.equal(v.el('forecastBody').hidden, false);
    assert.ok(v.el('forecastChart').innerHTML.includes('<svg'));
  } finally { v.restaura(); }
  // curves.js avisa del cambio antes de pedir la serie (si la carga falla, el panel ya cambió).
  const curves = leer('assets/boletin/curves.js');
  const i = curves.indexOf("new CustomEvent('radar:curva'"), j = curves.indexOf('fetch(index.series[id].path)');
  assert.ok(i > 0 && j > 0 && i < j, 'radar:curva antes de cargar la serie');
});

/** curves.js y pronostico_vista.mjs reales sobre un DOM mínimo, con fetch del disco y fallos a elección. */
async function bootRadarCompleto(search, falla) {
  const byId = new Map(), docL = {}, winL = {};
  const el = (id) => {
    if (byId.has(id)) return byId.get(id);
    const attrs = {}, L = {};
    let inner = '', text = '';
    const e = {
      id, hidden: false, value: '', disabled: false, focused: false,
      get options() { return [...inner.matchAll(/<option value="([^"]*)"/g)].map((m) => ({ value: m[1] })); },
      classList: { toggle() {}, add() {}, remove() {} },
      get innerHTML() { return inner; }, set innerHTML(v) { inner = String(v); text = inner.replace(/<[^>]+>/g, ''); },
      get textContent() { return text; }, set textContent(v) { text = String(v); inner = text; },
      setAttribute(k, v) { attrs[k] = String(v); }, getAttribute(k) { return attrs[k] ?? null; },
      addEventListener(t, f) { (L[t] ??= []).push(f); },
      dispatchEvent(ev) { for (const f of L[ev.type] ?? []) f({ type: ev.type, target: e, preventDefault() {} }); },
      dispatch(t, ev = {}) { for (const f of L[t] ?? []) f({ type: t, target: e, preventDefault() {}, ...ev }); },
      querySelector: () => ({ disabled: false, classList: { add() {}, remove() {} } }), querySelectorAll: () => [],
      focus() { e.focused = true; }, close() {}, scrollIntoView() {},
    };
    byId.set(id, e);
    return e;
  };
  const saved = {};
  for (const k of ['document', 'window', 'location', 'history', 'fetch', 'matchMedia']) saved[k] = globalThis[k];
  const savedErr = console.error;
  let loc = new URL(`http://x/boletin.html${search}`);
  globalThis.location = loc;
  globalThis.history = { replaceState(_, __, u) { loc = new URL(String(u)); globalThis.location = loc; } };
  globalThis.document = { getElementById: el, addEventListener(t, f) { (docL[t] ??= []).push(f); },
    dispatchEvent(ev) { for (const f of docL[ev.type] ?? []) f(ev); return true; } };
  globalThis.window = { addEventListener(t, f) { (winL[t] ??= []).push(f); } };
  globalThis.matchMedia = () => ({ matches: true });
  globalThis.fetch = async (url) => {
    const rel = String(url).replace(/^\//, '').replace(/\?.*$/, '');
    if (falla(rel)) return { ok: false, json: async () => null };
    return { ok: true, json: async () => JSON.parse(leer(rel)) };
  };
  console.error = () => {};
  const espera = (ms = 120) => new Promise((r) => setTimeout(r, ms));
  await import(`${pathToFileURL(resolve(root, 'assets/boletin/pronostico_vista.mjs')).href}?t=${Math.random()}`);
  const celdas = pathToFileURL(resolve(root, 'assets/boletin/celdas.mjs')).href;
  const ambitos = pathToFileURL(resolve(root, 'assets/boletin/ambitos.mjs')).href;
  new Function(leer('assets/boletin/curves.js').replace("import('/assets/boletin/celdas.mjs?v=1')", `import('${celdas}')`)
    .replace("import('/assets/boletin/ambitos.mjs?v=1')", `import('${ambitos}')`)
    .replace("import('/assets/boletin/nombres.mjs?v=1')", `import('${pathToFileURL(resolve(root, 'assets/boletin/nombres.mjs')).href}')`))();
  await espera(400);
  return {
    el, espera,
    url: () => new URLSearchParams(globalThis.location.search).get('padecimiento'),
    click: async (attr, id) => { const t = { closest: (sel) => (sel === `[data-${attr}]` ? { dataset: { [attr]: id } } : null) }; for (const f of docL.click ?? []) f({ target: t }); await espera(400); },
    popstate: async (search2) => { loc = new URL(`http://x/boletin.html${search2}`); globalThis.location = loc; for (const f of winL.popstate ?? []) f({}); await espera(400); },
    restaura: () => { Object.assign(globalThis, saved); console.error = savedErr; },
  };
}

test('Reauditoría 2: selector, URL, curva (o su error) y pronóstico muestran el mismo padecimiento por cada ruta, con fallo de carga', async () => {
  const nombre = (id) => indice.categories.find((c) => c.id === id).name;
  const coherente = (v, id, ruta) => {
    assert.equal(v.el('curveDisease').value, id, `${ruta}: selector`);
    assert.equal(v.url(), id, `${ruta}: URL`);
    assert.ok(v.el('curveTitle').textContent.startsWith(nombre(id)), `${ruta}: título de la curva`);
    assert.equal(v.el('curveChart').innerHTML, '', `${ruta}: nada de la curva anterior`);
    assert.match(v.el('curveStatus').textContent, /No se pudo cargar la serie/, `${ruta}: error visible`);
    assert.equal(v.el('curveStatus').hidden, false, `${ruta}: error visible`);
    assert.match(v.el('forecastTitle').textContent, /^Hipertensión arterial/, `${ruta}: pronóstico`);
  };
  const fallaHta = (rel) => rel.startsWith('assets/boletin/history/p49b1');
  const rutas = [
    ['selector', async (v) => { const s = v.el('curveDisease'); s.value = 'p49b1'; s.dispatch('change'); await v.espera(400); }],
    ['Ver curva histórica', (v) => v.click('curve', 'p49b1')],
    ['Ver pronóstico', (v) => v.click('forecast', 'p49b1')],
    ['atrás/adelante', (v) => v.popstate('?padecimiento=p49b1&vista=pronostico')],
  ];
  for (const [ruta, accion] of rutas) {
    const v = await bootRadarCompleto('?padecimiento=p60b2&vista=pronostico', fallaHta);
    try {
      assert.equal(v.el('curveDisease').value, 'p60b2', `${ruta}: arranque`);
      assert.match(v.el('forecastTitle').textContent, /Anorexia/, `${ruta}: arranque`);
      await accion(v);
      coherente(v, 'p49b1', ruta);
    } finally { v.restaura(); }
  }
  // URL inicial con la carga histórica fallando.
  const v = await bootRadarCompleto('?padecimiento=p49b1&vista=pronostico', fallaHta);
  try { coherente(v, 'p49b1', 'URL inicial'); } finally { v.restaura(); }
});
