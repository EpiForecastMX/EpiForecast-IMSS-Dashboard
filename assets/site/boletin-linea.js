/* boletin-linea.js — línea del boletín integrado en la portada (fase B, mesa del 1-dic-2026).
 * Lee assets/boletin/actual.json y el data.json de su carpeta (foto del radar) y escribe en #boletinLinea:
 * «Boletín 46 de 2026 · disponible desde el 1 de diciembre de 2026 · en casi todos los padecimientos,
 * datos hasta la semana 45 (8 al 14 de noviembre)». Sin JavaScript o si algo falla, la línea queda oculta y
 * sólo se ve la cabecera estática «Boletín N · AAAA» que escribe build_news_weekly.py.
 */
(function (root) {
  'use strict';
  var MESES = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre',
    'octubre', 'noviembre', 'diciembre'];
  var DIA = 864e5;

  /** Domingo que inicia la semana epidemiológica 1 (calendario MMWR, como semanaMenos de home-preview.js). */
  function inicioAnio(y) { var j4 = Date.UTC(y, 0, 4); return j4 - new Date(j4).getUTCDay() * DIA; }

  /** Semana MMWR anterior a (y, w), cruzando de año si hace falta. */
  function semanaAnterior(y, w) {
    if (w > 1) return [y, w - 1];
    return [y - 1, Math.round((inicioAnio(y) - inicioAnio(y - 1)) / (7 * DIA))];
  }

  /** «8 al 14 de noviembre», «29 de noviembre al 5 de diciembre» o «28 de diciembre de 2025 al 3 de enero de 2026». */
  function rangoSemana(y, w) {
    var ini = new Date(inicioAnio(y) + (w - 1) * 7 * DIA), fin = new Date(ini.getTime() + 6 * DIA);
    var d = function (f) { return f.getUTCDate(); }, m = function (f) { return MESES[f.getUTCMonth()]; };
    if (ini.getUTCFullYear() !== fin.getUTCFullYear()) {
      return d(ini) + ' de ' + m(ini) + ' de ' + ini.getUTCFullYear() + ' al ' + d(fin) + ' de ' + m(fin) + ' de ' + fin.getUTCFullYear();
    }
    if (ini.getUTCMonth() !== fin.getUTCMonth()) return d(ini) + ' de ' + m(ini) + ' al ' + d(fin) + ' de ' + m(fin);
    return d(ini) + ' al ' + d(fin) + ' de ' + m(fin);
  }

  /** Texto de la línea a partir de meta del radar; null si faltan campos (no se inventa nada). */
  function textoLinea(meta) {
    if (!meta || !Number.isInteger(meta.week) || !Number.isInteger(meta.year) || meta.week < 1) return null;
    var ant = semanaAnterior(meta.year, meta.week);
    var partes = ['Boletín ' + meta.week + ' de ' + meta.year];
    if (meta.publication) {
      partes.push((meta.publication_date_basis === 'first_verified_availability' ? 'disponible desde el ' : 'publicado el ') +
        meta.publication);
    }
    partes.push('en casi todos los padecimientos, datos hasta la semana ' + ant[1] +
      (ant[0] !== meta.year ? ' de ' + ant[0] : '') + ' (' + rangoSemana(ant[0], ant[1]) + ')');
    return partes.join(' · ');
  }

  var api = { inicioAnio: inicioAnio, semanaAnterior: semanaAnterior, rangoSemana: rangoSemana, textoLinea: textoLinea };
  root.EpiBoletin = api;

  var doc = root.document, nodo = doc && doc.getElementById && doc.getElementById('boletinLinea');
  if (!nodo || typeof root.fetch !== 'function') return;
  var json = function (u) { return root.fetch(u, { cache: 'no-store' }).then(function (r) { if (!r.ok) throw new Error(u); return r.json(); }); };
  json('assets/boletin/actual.json')
    .then(function (a) {
      if (!a || !/^assets\/boletin\/\d{4}-w\d{2}$/.test(a.carpeta || '')) throw new Error('actual.json');
      return json(a.carpeta + '/data.json');
    })
    .then(function (d) {
      var t = textoLinea(d && d.meta);
      if (!t) return;
      nodo.textContent = t;
      nodo.hidden = false;
    })
    .catch(function () { /* la cabecera estática basta */ });
})(typeof window !== 'undefined' ? window : globalThis);
