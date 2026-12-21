/* nota-ancla.js — ancla estable de una noticia de news.json dentro de novedades.html.
 *
 * id = "nota-" + iso + "-" + título sin tildes, en minúsculas, con guiones, recortado a 48.
 * El backend escribe el mismo enlace en el respaldo estático de la portada
 * (EpiForecast-MX scripts/build_news_weekly.py:nota_ancla); los vectores de prueba son los mismos
 * en ambos repositorios (tests/home.test.mjs y tests/unit/test_build_news_weekly_destino.py).
 * Si dos notas comparten iso y título, la segunda lleva "-2" (orden de news.json).
 *
 * Desde el 20-dic-2026 cada nota guarda su ancla en `id`, fijada al publicarse: corregir el título
 * ya no rompe los enlaces. La fórmula sólo se usa para una nota que aún no trae `id`.
 */
(function (g) {
  'use strict';
  function slug(s) {
    var t = String(s == null ? '' : s).normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase()
      .replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
    return t.slice(0, 48).replace(/-+$/, '');
  }
  var ID_VALIDO = /^nota-[a-z0-9-]+$/;
  function notaAncla(it) {
    if (it && ID_VALIDO.test(String(it.id || ''))) return it.id;
    var iso = /^\d{4}-\d{2}-\d{2}$/.test(String(it && it.iso)) ? it.iso : 'sin-fecha';
    return 'nota-' + iso + '-' + (slug(it && it.title) || 'sin-titulo');
  }
  /** Anclas de toda la lista, con sufijo para repetidas. */
  function anclas(items) {
    var vistos = {};
    return (items || []).map(function (it) {
      var a = notaAncla(it);
      if (it && ID_VALIDO.test(String(it.id || ''))) return a;
      vistos[a] = (vistos[a] || 0) + 1;
      return vistos[a] > 1 ? a + '-' + vistos[a] : a;
    });
  }
  /** ¿Es la nota de un boletín semanal? (`datos` es el tipo anterior a la taxonomía del 20-dic-2026). */
  function esSemanal(it) {
    var t = (it && it.type) || 'semanal';
    return t === 'semanal' || t === 'datos';
  }
  /** Índices de las tres notas de la portada, en el orden de news.json: la nota semanal vigente
   *  tiene su lugar reservado; las demás, de la más reciente a la más antigua, prefiriendo una
   *  categoría que aún no esté; las notas sin fecha nunca entran. Espejo de indices_portada() de
   *  build_news_weekly.py (mismos vectores en ambos repositorios). */
  function portada(items) {
    var lista = items || [];
    var fechadas = [];
    lista.forEach(function (it, i) { if (/^\d{4}-\d{2}-\d{2}$/.test(String(it && it.iso))) fechadas.push(i); });
    var elegidos = [];
    var semanal = fechadas.filter(function (i) { return esSemanal(lista[i]); })[0];
    if (semanal !== undefined) elegidos.push(semanal);
    var otras = fechadas.filter(function (i) { return !esSemanal(lista[i]); });
    var tipos = {};
    otras.forEach(function (i) {
      if (elegidos.length < 3 && !tipos[lista[i].type]) { elegidos.push(i); tipos[lista[i].type] = true; }
    });
    otras.forEach(function (i) { if (elegidos.length < 3 && elegidos.indexOf(i) < 0) elegidos.push(i); });
    return elegidos.sort(function (x, y) { return x - y; });
  }
  /** Anclas antiguas de notas cuyo título cambió: el enlace guardado sigue llevando a la nota. */
  var ALIAS = {
    'nota-2026-11-19-treinta-y-dos-categorias-del-boletin-sin-pronost':
      'nota-2026-11-19-treinta-y-dos-categorias-del-boletin-sin-modelo'
  };
  function anclaVigente(hash) {
    var id = String(hash || '').replace(/^#/, '');
    return Object.prototype.hasOwnProperty.call(ALIAS, id) ? ALIAS[id] : id;
  }
  if (g.document && g.location && g.history) {
    var actual = String(g.location.hash || '').replace(/^#/, '');
    var vigente = anclaVigente(actual);
    if (vigente && vigente !== actual) g.history.replaceState(null, '', '#' + vigente);
  }
  g.EpiNotas = { slug: slug, notaAncla: notaAncla, anclas: anclas, portada: portada, esSemanal: esSemanal, anclaVigente: anclaVigente, ALIAS: ALIAS };
})(typeof window !== 'undefined' ? window : globalThis);
