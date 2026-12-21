/* noticias-archivo.js — archivo de noticias (novedades.html).
 *
 * El HTML del archivo es estático y completo (lo escribe EpiForecast-MX scripts/news_archivo.py
 * desde news.json); este script no lo vuelve a pintar. Sólo:
 *  1. abre el grupo plegado que contiene la nota enlazada (#nota-…) y la enfoca;
 *  2. muestra los filtros por categoría, oculta las notas y los grupos que no corresponden y anuncia
 *     el resultado a los lectores de pantalla (role="status");
 *  3. con «Datos semanales» abre el grupo de semanales anteriores y, al salir, lo deja como estaba.
 * Sin JavaScript el archivo se lee entero y los filtros no aparecen.
 */
(function (g) {
  'use strict';

  var ROTULOS = {
    semanal: ['actualización semanal', 'actualizaciones semanales'],
    cobertura: ['noticia de padecimientos', 'noticias de padecimientos'],
    correccion: ['corrección', 'correcciones'],
    investigacion: ['noticia de investigación', 'noticias de investigación'],
    plataforma: ['noticia de la plataforma', 'noticias de la plataforma'],
    congreso: ['noticia de congresos y premios', 'noticias de congresos y premios'],
    todas: ['noticia', 'noticias'],
  };

  /** Qué se ve con un filtro: pura, para probarla sin DOM. `notas` = [{tipo, grupo}]. */
  function visibles(notas, tipo) {
    var todas = !tipo || tipo === 'todas';
    var notasVis = notas.map(function (n) { return todas || n.tipo === tipo; });
    var grupos = {};
    notas.forEach(function (n, i) { grupos[n.grupo] = grupos[n.grupo] || notasVis[i]; });
    return { notas: notasVis, grupos: grupos };
  }

  /** «Se muestran 24 noticias de padecimientos», «Se muestra una corrección». */
  function mensaje(n, tipo) {
    var r = ROTULOS[tipo] || ROTULOS.todas;
    if (n === 1) return 'Se muestra una ' + r[0] + '.';
    return 'Se muestran ' + n + ' ' + r[1] + '.';
  }

  /** Fragmento de la URL como id: sin «#» y decodificado; uno mal codificado no rompe la página. */
  function idDelFragmento(hash) {
    var h = String(hash || '').replace(/^#/, '');
    try { return decodeURIComponent(h); } catch (e) { return h; }
  }

  function oculto(el, raiz) {
    for (var n = el; n && n !== raiz; n = n.parentElement) if (n.hidden) return true;
    return false;
  }

  function iniciar(doc, loc, hist) {
    var raiz = doc.getElementById('newsGrid');
    if (!raiz) return;
    var arts = Array.prototype.slice.call(raiz.querySelectorAll('article.arch-item'));
    var botones = Array.prototype.slice.call(raiz.querySelectorAll('.arch-filtro'));
    var semanas = raiz.querySelector('.arch-semanas');
    var grupoDe = function (a) { return a.closest('.arch-grupo, .arch-semanas'); };
    var activo = 'todas';
    var semanasAbiertoAntes = null;
    var estado = null;

    function aplica(tipo, anunciar) {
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
      botones.forEach(function (b) { b.setAttribute('aria-pressed', String(b.getAttribute('data-tipo') === tipo)); });
      if (semanas) {
        if (tipo === 'semanal' && activo !== 'semanal') { semanasAbiertoAntes = semanas.open; semanas.open = true; }
        if (tipo !== 'semanal' && activo === 'semanal' && semanasAbiertoAntes !== null) { semanas.open = semanasAbiertoAntes; semanasAbiertoAntes = null; }
      }
      activo = tipo;
      if (estado && anunciar) estado.textContent = mensaje(v.notas.filter(Boolean).length, tipo);
      // La nota de la URL quedó oculta: el enlace ya no la muestra, así que se quita el fragmento.
      var id = idDelFragmento(loc.hash);
      var t = id && doc.getElementById(id);
      if (t && raiz.contains(t) && oculto(t, raiz) && hist && hist.replaceState) {
        hist.replaceState(null, '', loc.pathname + loc.search);
      }
    }

    function abreAncla() {
      var id = idDelFragmento(loc.hash);
      if (g.EpiNotas && g.EpiNotas.anclaVigente) id = g.EpiNotas.anclaVigente(id);
      var t = id && doc.getElementById(id);
      if (!t || !raiz.contains(t)) return;
      if (oculto(t, raiz)) aplica('todas', true);
      for (var d = t.closest('details'); d; d = d.parentElement && d.parentElement.closest('details')) d.open = true;
      t.scrollIntoView();
      t.focus({ preventScroll: true });
    }

    var filtros = raiz.querySelector('.arch-filtros');
    if (filtros) {
      filtros.hidden = false;
      estado = doc.createElement('p');
      estado.className = 'arch-estado';
      estado.setAttribute('role', 'status');
      filtros.insertAdjacentElement('afterend', estado);
      botones.forEach(function (b) {
        b.addEventListener('click', function () { aplica(b.getAttribute('data-tipo'), true); });
      });
    }
    abreAncla();
    g.addEventListener('hashchange', abreAncla);
  }

  g.EpiArchivo = { visibles: visibles, mensaje: mensaje, idDelFragmento: idDelFragmento };
  if (g.document && g.location) {
    var arranca = function () { iniciar(g.document, g.location, g.history); };
    if (g.document.readyState === 'loading') g.document.addEventListener('DOMContentLoaded', arranca);
    else arranca();
  }
})(typeof window !== 'undefined' ? window : globalThis);
