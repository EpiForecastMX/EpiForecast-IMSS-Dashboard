/* Contador de visitas (mesa del 4-dic-2026; función epibot/netlify/functions/visitas.mjs).
 *
 * Va antes y aparte de la cabecera: también corre en el EpiBot, que no tiene pie. Una visita = la primera página
 * de una sesión del navegador, sólo en epiforecast.mx, con JavaScript y sin agentes automatizados. La marca de
 * sesión se escribe ANTES del envío: si la respuesta se pierde, no se reenvía (mejor contar de menos que de más).
 * Sin almacenamiento de sesión no se envía nada. El total sólo se pinta donde haya [data-visitas]: la frase
 * completa en créditos y, con data-visitas="cifra", sólo el número y la etiqueta en la portada. Sin cookies ni referrer: credentials 'omit' y referrerPolicy 'no-referrer'.
 */
(function () {
  try {
    if (typeof window === 'undefined' || typeof window.fetch !== 'function' || !window.location) return;
    var host = window.location.hostname;
    if (host !== 'epiforecast.mx' && host !== 'www.epiforecast.mx') return;
    var nav = window.navigator || {};
    if (nav.webdriver || /bot|crawl|spider|slurp|headless|lighthouse|prerender/i.test(nav.userAgent || '')) return;
    var RUTA = '/.netlify/functions/visitas';
    var MESES = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre',
      'noviembre', 'diciembre'];
    var nodos = document.querySelectorAll ? document.querySelectorAll('[data-visitas]') : [];
    var ss = null;
    try { ss = window.sessionStorage; ss.setItem('epf_prueba', '1'); ss.removeItem('epf_prueba'); } catch (e) { ss = null; }
    var miles = function (n) { return String(n).replace(/\B(?=(\d{3})+(?!\d))/g, ','); };
    var pinta = function (d) {
      if (!d || typeof d.total !== 'number' || d.total < 1 || !nodos.length) return;
      var m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(d.desde || '');
      var desde = m ? ' desde el ' + Number(m[3]) + ' de ' + MESES[Number(m[2]) - 1] + ' de ' + m[1] : '';
      var texto = 'Aproximadamente ' + miles(d.total) + (d.total === 1 ? ' visita' : ' visitas') + desde + '.';
      for (var i = 0; i < nodos.length; i += 1) {
        var n = nodos[i];
        // Variante «cifra» (portada): sólo el número y la etiqueta, en sus propios elementos.
        if (n.getAttribute && n.getAttribute('data-visitas') === 'cifra' && n.querySelector) {
          var num = n.querySelector('[data-visitas-num]');
          var et = n.querySelector('[data-visitas-etiqueta]');
          if (!num) continue;
          num.textContent = miles(d.total);
          if (et) et.textContent = d.total === 1 ? 'visita' : 'visitas';
        } else n.textContent = texto;
        n.hidden = false;
      }
    };
    var pide = function (metodo) {
      return window.fetch(RUTA, { method: metodo, credentials: 'omit', referrerPolicy: 'no-referrer', cache: 'default',
        keepalive: metodo === 'POST' }).then(function (r) { return r.ok ? r.json() : null; });
    };
    var leer = function () { if (nodos.length) pide('GET').then(pinta, function () {}); };
    if (ss && !ss.getItem('epf_visita')) {
      ss.setItem('epf_visita', '1');
      pide('POST').then(function (d) { if (d) pinta(d); else leer(); }, leer);
    } else leer();
  } catch (e) { /* el contador nunca rompe la página */ }
})();

/* site-nav.js — comportamiento de la cabecera común (assets/site/shell.config.json).
 *
 * Mejora progresiva: sin este script la navegación sigue completa (lista móvil visible y grupos
 * por :hover/:focus-within). Con él:
 *   - la fila de escritorio se colapsa al menú ANTES de desbordar (se mide, no se adivina: cubre
 *     zoom al 200 % y fuentes grandes), con el mismo orden de enlaces;
 *   - el menú móvil y los grupos (Congresos, Más) son disclosures con aria-expanded, Escape cierra
 *     y devuelve el foco al botón que los abrió, y un clic fuera los cierra.
 * Sin estilos ni manejadores en línea: compatible con la CSP del dashboard (script-src 'self').
 */
(function () {
  var header = document.querySelector('.site-header');
  if (!header) return;
  var nav = header.querySelector('.site-nav');
  var menu = header.querySelector('.nav-menu');
  var toggle = header.querySelector('.site-nav__toggle');
  var mobile = document.getElementById('navMobile');
  if (!nav || !menu || !toggle || !mobile) return;

  header.setAttribute('data-enhanced', '');
  mobile.hidden = true;

  var inner = header.querySelector('.site-header__inner');
  // Alto de la barra común mientras está fija (0 en la variante no fija): las barras pegajosas propias
  // de cada página (p. ej. las secciones del archivo Tableau) se colocan debajo con
  // top: var(--site-header-h). Se publica en :root al cargar y en cada cambio de tamaño.
  var root = document.documentElement;
  function publishHeight() {
    var fija = window.getComputedStyle && window.getComputedStyle(header).position === 'sticky';
    var alto = fija && inner ? Math.ceil(inner.getBoundingClientRect().height) : 0;
    root.style.setProperty('--site-header-h', alto + 'px');
  }
  function setMobile(open, focusBack) {
    // Altura disponible bajo la barra (cambia con el zoom): el menú desplaza su propio contenido.
    if (open && inner) header.style.setProperty('--site-header-h', Math.ceil(inner.getBoundingClientRect().height) + 'px');
    mobile.hidden = !open;
    toggle.setAttribute('aria-expanded', String(open));
    toggle.querySelector('.site-nav__toggle-text').textContent = open ? 'Cerrar' : 'Menú';
    if (!open && focusBack) toggle.focus();
  }
  toggle.addEventListener('click', function () { setMobile(mobile.hidden); });
  mobile.addEventListener('click', function (e) { if (e.target.closest('a')) setMobile(false); });

  var groups = Array.prototype.slice.call(header.querySelectorAll('.nav-group'));
  function setGroup(g, open) {
    var b = g.querySelector('.nav-group__toggle');
    b.setAttribute('aria-expanded', String(open));
    g.classList.toggle('is-open', open);
  }
  groups.forEach(function (g) {
    var b = g.querySelector('.nav-group__toggle');
    // Un enlace del grupo (p. ej. un ancla de la misma página) cierra el desplegable.
    g.addEventListener('click', function (e) { if (e.target.closest('a')) setGroup(g, false); });
    b.addEventListener('click', function () {
      var open = b.getAttribute('aria-expanded') !== 'true';
      groups.forEach(function (o) { if (o !== g) setGroup(o, false); });
      setGroup(g, open);
    });
    g.addEventListener('focusout', function (e) {
      if (!g.contains(e.relatedTarget)) setGroup(g, false);
    });
  });
  document.addEventListener('click', function (e) {
    groups.forEach(function (g) { if (!g.contains(e.target)) setGroup(g, false); });
  });
  document.addEventListener('keydown', function (e) {
    if (e.key !== 'Escape') return;
    var openGroup = groups.filter(function (g) { return g.classList.contains('is-open'); })[0];
    if (openGroup) { setGroup(openGroup, false); openGroup.querySelector('.nav-group__toggle').focus(); return; }
    if (!mobile.hidden) setMobile(false, true);
  });

  // Colapso medido: se intenta la fila completa; si no cabe en su espacio, se colapsa.
  // La fila no envuelve (nowrap): si el menú es más ancho que su contenedor, desbordaría.
  // Se re-mide cuando cambia el ANCHO del header o el TAMAÑO DEL TEXTO (zoom sólo de texto, fuentes
  // del usuario): la firma combina ambos. El propio colapso cambia la altura del header y vuelve a
  // disparar el observador, pero con la misma firma no se re-mide: no hay bucle expandir/colapsar.
  var brand = header.querySelector('.site-brand');
  var probe = menu.querySelector('a, button');
  var lastKey = '';
  function key() {
    var fs = probe && window.getComputedStyle ? window.getComputedStyle(probe).fontSize : '';
    var bfs = brand && window.getComputedStyle ? window.getComputedStyle(brand).fontSize : '';
    return header.clientWidth + '|' + fs + '|' + bfs;
  }
  function fit(force) {
    publishHeight();
    var k = key();
    if (!force && k === lastKey) return;
    lastKey = k;
    header.removeAttribute('data-collapsed');
    // Desborde por cualquier lado: más ancho que su contenedor o montado sobre la marca.
    var overlap = brand && menu.getBoundingClientRect().left < brand.getBoundingClientRect().right;
    var collapse = menu.scrollWidth > nav.clientWidth + 1 || overlap;
    if (collapse) header.setAttribute('data-collapsed', '');
    else if (!mobile.hidden) setMobile(false);
  }
  fit(true);
  if (typeof window.ResizeObserver === 'function') {
    var ro = new window.ResizeObserver(function () { fit(false); });
    ro.observe(header);
    ro.observe(menu); // el ancho intrínseco del menú cambia con el texto aunque el header no
  } else window.addEventListener('resize', function () { fit(false); });
  window.addEventListener('pageshow', function () { fit(true); });
  if (document.fonts && document.fonts.ready) document.fonts.ready.then(function () { fit(true); });
})();
