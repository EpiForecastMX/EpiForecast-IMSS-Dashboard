/* estado-ficha.js — estado de publicación de una ficha desde SU vista (publication/<id>/vista.json).
 *
 * La misma semántica que el catálogo del Dashboard y la Galería (assets/dashboard/unified.mjs
 * statusFromView y Reports/galeria_core.mjs STATUS_SHORT): PASS → superada; CONTROL_ONLY → control;
 * FAIL con sus semanas completas → NO superada (orden del autor, 9-dic-2026, «Publicar con FAIL»);
 * INCOMPLETE → control si la etiqueta publicada dice «control estacional» (portafolio rechazado,
 * caída al control) y, si no, validación en curso. No cambia criterios, veredicto ni datos: sólo los
 * lee y los refleja en la tarjeta de estado como texto explícito y como atributos
 *   data-verdict="<veredicto literal>" data-publication-kind="pass|pending|control|fail"
 * que disease.css colorea (verde, azul neutro, ocre, rojo sobrio). Un veredicto desconocido no recibe
 * color: la tarjeta queda neutra con la etiqueta literal. Las pruebas (tests/fichas.test.mjs)
 * comparan este resultado con statusFromView sobre todas las vistas publicadas.
 */
(function (g) {
  'use strict';
  var CORTO = {
    pass: 'Validación prospectiva superada',
    pending: 'Validación prospectiva en curso',
    control: 'Control estacional publicado',
    fail: 'Validación prospectiva NO superada',
  };
  var CONTROL_RE = /control estacional/i;
  /* Portafolio igual al control (rolling_cv_historia_corta_2024_v1, un año de historia): el único candidato fue el
   * control estacional, así que se presenta como control publicado, nunca como validación en curso, aunque la
   * etiqueta sellada del shard diga «Validación prospectiva en curso». Misma frase que unified.mjs. */
  var SIN_ALTERNATIVA = 'Control estacional publicado: con un año de historia no hubo alternativa que elegir, no validado y sin validación prospectiva propia · pronóstico puntual sin intervalos';

  /* Mesa de la plataforma (25-nov-2026): el texto público no usa la jerga interna del rótulo sellado («gate»,
   * «release»). Sólo cambia cómo se muestra; el rótulo del shard no se toca. */
  function llano(t) {
    return String(t || '').replace(/el gate de aceptación/g, 'la prueba de aceptación de 2025')
      .replace(/gate de aceptación/g, 'prueba de aceptación de 2025').replace(/este release/g, 'este pronóstico publicado');
  }

  function etiqueta(v) {
    if (v && v.portafolio_igual_al_control === true) return SIN_ALTERNATIVA;
    return v && typeof v.publication_label === 'string' ? llano(v.publication_label) : '';
  }

  function tipo(v) {
    var verdict = v && v.verdict;
    var label = etiqueta(v);
    if (verdict === 'PASS') return 'pass';
    if (verdict === 'CONTROL_ONLY') return 'control';
    // Un FAIL sólo con las semanas completas y nunca como control (misma regla que unified.mjs statusFromView).
    if (verdict === 'FAIL') {
      var completas = typeof v.weeks_required === 'number' && v.weeks_required % 1 === 0 && v.weeks_required > 0 && v.weeks_available === v.weeks_required;
      return completas && !v.caida_al_control && v.portafolio_igual_al_control !== true ? 'fail' : null;
    }
    if (verdict === 'INCOMPLETE') return CONTROL_RE.test(label) ? 'control' : 'pending';
    return null;
  }

  /** El detalle no repite el rótulo corto (como entryFacts de la Galería). */
  function detalle(corto, label) {
    return corto && label.indexOf(corto) === 0 ? label.slice(corto.length).replace(/^[\s·:,-]+/, '') : label;
  }

  /* Mesa de expertos sobre iconografía (24-nov-2026): el icono del estado sale del sprite común. El control estacional
   * lleva el ciclo de repetición, nunca el reloj (que se leía como «validación en curso») ni la palomita. La validación
   * NO superada lleva el círculo tachado (orden del autor, 9-dic-2026). */
  var ICONO = { pass: 'i-estado-validado', pending: 'i-estado-en-validacion', control: 'i-estado-control', fail: 'i-estado-rechazado' };
  function icono(card, kind, d) {
    var svg = card.querySelector && card.querySelector('.status-badge svg');
    if (!svg || !ICONO[kind] || !d.createElementNS) return;
    var ns = 'http://www.w3.org/2000/svg';
    var use = d.createElementNS(ns, 'use');
    use.setAttribute('href', 'assets/site/icons.svg#' + ICONO[kind]);
    while (svg.firstChild) svg.removeChild(svg.firstChild);
    svg.setAttribute('aria-hidden', 'true');
    svg.setAttribute('data-icono', ICONO[kind]);
    svg.appendChild(use);
  }

  /* Decisión del autor (25-nov-2026): semanas observadas cuyo boletín ya era público al emitir el pronóstico. Las declara
   * la ficha en data-no-prospectivas="2026-W42" (mismo dato que no_prospectivas en epibot/js/release_catalog.js, tomado de
   * bulletin_provenance.json del backend). Cuentan como observadas, nunca como prospectivas. */
  var NP = [];
  function noProspectivas() { return NP.slice(); }

  function aplica(card, v, doc) {
    var d = doc || g.document;
    var attr = card && card.getAttribute ? card.getAttribute('data-no-prospectivas') : '';
    NP = String(attr || '').split(',').map(function (x) { return x.trim(); }).filter(function (x) { return /^\d{4}-W\d{2}$/.test(x); });
    var kind = tipo(v);
    var label = etiqueta(v);
    card.setAttribute('data-verdict', String((v && v.verdict) || ''));
    if (kind) card.setAttribute('data-publication-kind', kind);
    else card.removeAttribute('data-publication-kind');
    var corto = kind ? CORTO[kind] : '';
    var k = d.getElementById('pubKind');
    var l = d.getElementById('pubLabel');
    var det = k && corto ? detalle(corto, label) : label;
    // Con detalle, el rótulo corto lleva dos puntos: «Control estacional publicado: portafolio rechazado…».
    if (k) { k.textContent = corto && det && det.charAt(0) !== '(' ? corto + ':' : corto; k.hidden = !corto; }
    if (l) l.textContent = det;
    icono(card, kind, d);
    return kind;
  }

  /* Semana epidemiológica (domingo–sábado, regla del 4 de enero; misma que epibot/js/calendario_boletin.js y
   * epi_calendar.py) desplazada k semanas. Para rótulos de la ficha que hoy hacen `semana + 1` a mano: la semana
   * del boletín que publica un corte (k = rezago impreso del cuadro, 0 o 1) y la primera semana fuera de muestra
   * (k = 1). Cruza 52/53 → 1 con el calendario; una semana fuera de rango es error, no se corrige en silencio. */
  var DIA = 86400000;
  function inicioAnio(y) { var j4 = Date.UTC(y, 0, 4); return j4 - new Date(j4).getUTCDay() * DIA; }
  function semanasDelAnio(y) { return Math.round((inicioAnio(y + 1) - inicioAnio(y)) / (7 * DIA)); }
  function semanaMas(year, week, k) {
    var y = Number(year), w = Number(week), d = k === undefined ? 1 : Number(k);
    if (!(y % 1 === 0 && w % 1 === 0 && d % 1 === 0) || w < 1 || w > semanasDelAnio(y)) {
      throw new RangeError('Semana epidemiológica no válida: ' + year + '-W' + week + ' (+' + k + ')');
    }
    var t = inicioAnio(y) + (w - 1 + d) * 7 * DIA, a = new Date(t).getUTCFullYear() + 1;
    while (inicioAnio(a) > t) a--;
    return [a, Math.floor((t - inicioAnio(a)) / (7 * DIA)) + 1];
  }

  /* Fecha de la serie para una semana «AAAA-Www», alineada con el corte de la vista (sus fechas no son el domingo MMWR). */
  function dsDeSemana(v, etiqueta) {
    var m = /^(\d{4})-W(\d{2})$/.exec(etiqueta);
    if (!m || !v || !v.observation_cutoff_ds || !v.observation_cutoff) return null;
    var ini = function (y, w) { return inicioAnio(y) + (w - 1) * 7 * DIA; };
    var base = Date.parse(v.observation_cutoff_ds + 'T00:00:00Z');
    var t = base + ini(Number(m[1]), Number(m[2])) - ini(v.observation_cutoff[0], v.observation_cutoff[1]);
    return new Date(t).toISOString().slice(0, 10);
  }

  /** Error de las semanas prospectivas de una serie (excluye las ya públicas al emitir), con la misma fórmula del sMAPE. */
  function soloProspectivas(s, v) {
    var fuera = {};
    NP.forEach(function (e) { var ds = dsDeSemana(v, e); if (ds) fuera[ds] = true; });
    var obs = {};
    (s.observado || []).forEach(function (p) { if (p[1] != null) obs[p[0]] = p[1]; });
    var n = 0, suma = 0, o = 0, f = 0;
    (s.pronostico || []).forEach(function (p) {
      if (fuera[p[0]] || !(p[0] in obs) || p[1] == null) return;
      var a = obs[p[0]], b = p[1];
      n++; o += a; f += b;
      suma += (a === 0 && b === 0) ? 0 : 2 * Math.abs(b - a) / (Math.abs(a) + Math.abs(b));
    });
    return { semanas: n, observado_total: o, pronostico_total: f, smape: n ? (suma / n) * 100 : null };
  }

  /* Mesa de expertos (24-nov-2026): en un control estacional «64 Modelos finales» sugería un modelado validado. Se dice el
   * método real; la cifra de series publicadas y el error medido se conservan. */
  function cifras(d, v) {
    rotulos(d, v);
    if (tipo(v) !== 'control') return;
    var val = d.getElementById('stModels');
    if (!val) return;
    val.textContent = 'Control';
    var lab = val.parentNode && val.parentNode.querySelector ? val.parentNode.querySelector('.l') : null;
    if (lab) lab.textContent = 'Método: repite los casos de 52 semanas antes';
  }

  /* Mesa de la plataforma (25-nov-2026, ocho asientos; acta en planes/mesa_plataforma_2026-11-25/).
   * Un control estacional nunca se dibuja ni se nombra como pronóstico: línea gris discontinua «Control, no validado» y el
   * observado en verde, como en las gráficas del EpiBot (obesidad_charts.js). Un aceptado conserva sus colores. */
  var GRIS_CONTROL = '#6b6f73';
  function trazo(v) {
    if (tipo(v) === 'control') return { etiqueta: 'Control, no validado', color: GRIS_CONTROL, obs: '#17644d', control: true };
    return { etiqueta: 'Pronóstico congelado', color: '#17644d', obs: '#667d8f', control: false };
  }

  /** Motor de un producto agregado (región o nacional): en un control no hay portafolio. */
  function agregado(v) {
    return tipo(v) === 'control' ? 'Suma de las series estatales del control (repite los casos de 52 semanas antes)' : null;
  }

  /* El sMAPE con 0 casos observados y 0 pronosticados no es «0 % de error»: no hay nada que medir. */
  function sinCasos(o) {
    return !!o && o.semanas > 0 && o.observado_total === 0 && o.pronostico_total === 0;
  }

  /** Error de una serie para mostrar: «sin casos» si 0 frente a 0; si no, el sMAPE con su formato. */
  function errorOos(o, fmt) {
    if (!o || !o.semanas) return '—';
    return sinCasos(o) ? 'sin casos' : fmt(o.smape);
  }

  /* Decisión del autor (25-nov-2026, «muestra los dos»): el sMAPE se muestra siempre junto a los casos observados y
   * esperados de las semanas que mide; con menos de 4 semanas o menos de 20 casos lleva además el aviso de que varía mucho. */
  var NF0 = typeof Intl !== 'undefined' ? new Intl.NumberFormat('es-MX', { maximumFractionDigits: 0 }) : { format: String };
  function pocos(o) {
    return !!o && o.semanas > 0 && (o.semanas < 4 || (o.observado_total || 0) + (o.pronostico_total || 0) < 20);
  }
  function rotuloOos(o, base, s, v) {
    if (!o || !o.semanas) return base + ' (sin semanas aún)';
    var t = base + ' · ' + o.semanas + (o.semanas === 1 ? ' semana: ' : ' semanas: ') + NF0.format(o.observado_total) +
      ' observados frente a ' + NF0.format(o.pronostico_total) + ' esperados';
    if (pocos(o)) t += ' (pocas semanas o pocos casos: varía mucho)';
    if (!NP.length) return t;
    t += '. ' + NP.join(', ') + (NP.length === 1 ? ' ya era pública al emitir, no es prospectiva' : ' ya eran públicas al emitir, no son prospectivas');
    if (!s) return t;
    var p = soloProspectivas(s, v);
    if (!p.semanas) return t + '; aún no hay semanas prospectivas';
    var nf1 = typeof Intl !== 'undefined' ? new Intl.NumberFormat('es-MX', { minimumFractionDigits: 1, maximumFractionDigits: 1 }) : { format: String };
    return t + '; sólo las prospectivas (' + p.semanas + '): sMAPE ' + nf1.format(p.smape) + ' %';
  }

  function texto(d, sel, t) {
    var el = d.querySelector ? d.querySelector(sel) : null;
    if (el) el.textContent = t;
    return el;
  }

  /* Rótulos que dependen del estado y del número de semanas observadas (mesa de la plataforma). */
  function rotulos(d, v) {
    var nac = v && v.series && v.series['nacional|mx|general'];
    var n = nac && nac.oos ? nac.oos.semanas : 0;
    var st = d.getElementById && d.getElementById('stOos');
    var lab = st && st.parentNode && st.parentNode.querySelector ? st.parentNode.querySelector('.l') : null;
    if (lab && n) lab.textContent = rotuloOos(nac.oos, 'sMAPE nacional fuera de muestra', nac, v);
    var stw = d.getElementById && d.getElementById('stWeeks');
    var labW = stw && stw.parentNode && stw.parentNode.querySelector ? stw.parentNode.querySelector('.l') : null;
    if (labW && NP.length && n) {
      var pr = Math.max(0, n - NP.length);
      labW.textContent = 'Semanas ya observadas (' + pr + (pr === 1 ? ' prospectiva)' : ' prospectivas)');
    }
    if (st && sinCasos(nac && nac.oos)) st.textContent = 'Sin casos';
    if (tipo(v) !== 'control' || !d.querySelector) return;
    texto(d, '#explorador h2', 'Control estacional frente a lo observado');
    texto(d, '#explorador > .wrap > p', 'Elige una geografía y un sexo. La línea verde es lo observado en el boletín; la gris discontinua, el control estacional, que repite los casos de 52 semanas antes y no está validado. La franja sombreada marca las semanas del control que ya se observaron.');
    var sw = d.querySelector('.legend .sw-fc');
    if (sw && sw.parentNode) {
      sw.style.borderTopColor = GRIS_CONTROL;
      sw.parentNode.lastChild.textContent = 'Control, no validado';
    }
    var sb = d.querySelector('.legend .sw-band');
    if (sb && sb.parentNode) sb.parentNode.lastChild.textContent = 'Semanas ya observadas del control';
    var so = d.querySelector('.legend .sw-obs');
    if (so) so.style.background = '#17644d';
    var h4 = d.querySelector('#metodologia .step:nth-child(2) h4');
    if (h4 && /^\d+ modelos, uno por serie base$/.test(h4.textContent)) h4.textContent = 'Una serie base por entidad y sexo';
  }

  /* Selector de sexo (role="radiogroup"): flechas, Inicio y Fin mueven y eligen; sólo el elegido entra en el orden de tabulación. */
  function radiogrupo(grupo) {
    if (!grupo || grupo.__epiRadio) return;
    grupo.__epiRadio = true;
    var botones = function () { return Array.prototype.slice.call(grupo.querySelectorAll('[role="radio"]')); };
    var marca = function () { botones().forEach(function (b) { b.tabIndex = b.getAttribute('aria-checked') === 'true' ? 0 : -1; }); };
    marca();
    grupo.addEventListener('click', function () { setTimeout(marca, 0); });
    grupo.addEventListener('keydown', function (e) {
      var bs = botones(), i = bs.indexOf(e.target);
      if (i < 0) return;
      var j = { ArrowRight: i + 1, ArrowDown: i + 1, ArrowLeft: i - 1, ArrowUp: i - 1, Home: 0, End: bs.length - 1 }[e.key];
      if (j === undefined) return;
      e.preventDefault();
      var b = bs[(j + bs.length) % bs.length];
      b.focus(); b.click();
    });
  }

  /* Filas de la tabla de entidades: se eligen también con el teclado (Intro o espacio). */
  function filaTeclado(tr, nombre) {
    tr.tabIndex = 0;
    tr.setAttribute('aria-label', 'Ver ' + nombre + ' en el explorador');
    tr.addEventListener('keydown', function (e) {
      if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); tr.click(); }
    });
  }

  /** Resumen de la gráfica para lectores de pantalla (el lienzo no se lee). */
  function resumenGrafica(s, v, nf) {
    var t = trazo(v), o = s.oos || {};
    var ult = s.observado.filter(function (p) { return p[1] != null; }).slice(-1)[0];
    var partes = [s.nombre + ', ' + s.sexo_nombre + '.'];
    if (ult) partes.push('Último observado: ' + nf.format(ult[1]) + ' casos en la semana del ' + ult[0] + '.');
    partes.push((t.control ? 'Control estacional, no validado: ' : 'Pronóstico congelado: ') + nf.format(s.pronostico_52_total) + ' casos en 52 semanas.');
    if (o.semanas) partes.push('En ' + o.semanas + (o.semanas === 1 ? ' semana ya observada' : ' semanas ya observadas') + ' se reportaron ' + nf.format(o.observado_total) + ' casos.');
    return partes.join(' ');
  }

  if (g.document && g.document.addEventListener) {
    g.document.addEventListener('DOMContentLoaded', function () { radiogrupo(g.document.getElementById('segSexo')); });
  }

  g.EpiEstadoFicha = { CORTO: CORTO, SIN_ALTERNATIVA: SIN_ALTERNATIVA, GRIS_CONTROL: GRIS_CONTROL, llano: llano, etiqueta: etiqueta, tipo: tipo, detalle: detalle, aplica: aplica, cifras: cifras, rotulos: rotulos, trazo: trazo, agregado: agregado, sinCasos: sinCasos, errorOos: errorOos, pocos: pocos, rotuloOos: rotuloOos, noProspectivas: noProspectivas, soloProspectivas: soloProspectivas, dsDeSemana: dsDeSemana, radiogrupo: radiogrupo, filaTeclado: filaTeclado, resumenGrafica: resumenGrafica, semanaMas: semanaMas, semanasDelAnio: semanasDelAnio };
})(typeof window !== 'undefined' ? window : globalThis);
