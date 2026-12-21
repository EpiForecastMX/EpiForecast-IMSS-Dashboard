/* noticias-archivo.js — archivo de noticias (novedades.html).
 *
 * El HTML del archivo es estático y completo (lo escribe EpiForecast-MX scripts/news_archivo.py
 * desde news.json); este script no lo vuelve a pintar. Sólo:
 *  1. abre el grupo plegado que contiene la nota enlazada (#nota-…) y la enfoca;
 *  2. muestra los filtros por categoría y oculta las notas y los grupos que no corresponden.
 * Sin JavaScript el archivo se lee entero y los filtros no aparecen.
 */
(function (g) {
  'use strict';

  /** Qué se ve con un filtro: pura, para probarla sin DOM. `notas` = [{tipo, grupo}]. */
  function visibles(notas, tipo) {
    var todas = !tipo || tipo === 'todas';
    var notasVis = notas.map(function (n) { return todas || n.tipo === tipo; });
    var grupos = {};
    notas.forEach(function (n, i) { grupos[n.grupo] = grupos[n.grupo] || notasVis[i]; });
    return { notas: notasVis, grupos: grupos };
  }

  function iniciar(doc, loc) {
    var raiz = doc.getElementById('newsGrid');
    if (!raiz) return;
    var arts = Array.prototype.slice.call(raiz.querySelectorAll('article.arch-item'));
    var grupoDe = function (a) { return a.closest('.arch-grupo, .arch-semanas'); };
    var botones = Array.prototype.slice.call(raiz.querySelectorAll('.arch-filtro'));

    function aplica(tipo) {
      var gruposEl = [];
      var datos = arts.map(function (a) {
        var gr = grupoDe(a);
        var k = gruposEl.indexOf(gr);
        if (k < 0) { gruposEl.push(gr); k = gruposEl.length - 1; }
        return { tipo: a.getAttribute('data-tipo'), grupo: k };
      });
      var v = visibles(datos, tipo);
      arts.forEach(function (a, i) { a.hidden = !v.notas[i]; });
      gruposEl.forEach(function (gr, k) { if (gr) gr.hidden = !v.grupos[k]; });
      botones.forEach(function (b) { b.setAttribute('aria-pressed', String(b.getAttribute('data-tipo') === (tipo || 'todas'))); });
    }

    function abreAncla() {
      var id = String(loc.hash || '').replace(/^#/, '');
      if (g.EpiNotas && g.EpiNotas.anclaVigente) id = g.EpiNotas.anclaVigente(id);
      var t = id && doc.getElementById(id);
      if (!t || !raiz.contains(t)) return;
      if (t.hidden) aplica('todas');
      for (var d = t.closest('details'); d; d = d.parentElement && d.parentElement.closest('details')) d.open = true;
      t.scrollIntoView();
      t.focus({ preventScroll: true });
    }

    var filtros = raiz.querySelector('.arch-filtros');
    if (filtros) {
      filtros.hidden = false;
      botones.forEach(function (b) {
        b.addEventListener('click', function () { aplica(b.getAttribute('data-tipo')); });
      });
    }
    abreAncla();
    g.addEventListener('hashchange', abreAncla);
  }

  g.EpiArchivo = { visibles: visibles };
  if (g.document && g.location) {
    if (g.document.readyState === 'loading') g.document.addEventListener('DOMContentLoaded', function () { iniciar(g.document, g.location); });
    else iniciar(g.document, g.location);
  }
})(typeof window !== 'undefined' ? window : globalThis);
