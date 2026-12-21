import test from 'node:test';
import assert from 'node:assert/strict';
import { bannerEstatico, problemasDelBannerEstatico } from '../scripts/lib/cifras_contrato.mjs';

// La forma exacta con la que W33 salió mal a producción (2-sep-2026): el destacado
// estático era el CALASS (a mano) y el generador sólo cambió fecha y subtítulo.
const INCOHERENTE = `<html><body>
        <div class="news-banner-row" id="newsBannerRow">
          <a href="novedades.html" class="news-lead">
            <div class="news-lead-meta">
              <span class="news-date">2 de septiembre de 2026</span>
              <span class="news-tag news-tag--calass">Internacional</span>
            </div>
            <div class="news-lead-title">EpiForecast-MX se presentó en el CALASS 2026, en Montréal</div>
            <div class="news-lead-sub">Se integró el Boletín SINAVE en los cuatro padecimientos.</div>
          </a>
          <div class="news-mini-list">
            <a href="novedades.html" class="news-mini">
              <span class="news-tag news-tag--datos">Datos</span>
              <span class="news-mini-title">Ya contamos con la semana epidemiológica 31 de 2026</span>
              <span class="news-mini-date">18 de agosto de 2026</span>
            </a>
          </div>
        </div>
</body></html>`;

const ALINEADO = `<html><body>
        <div class="news-banner-row" id="newsBannerRow">
          <a href="novedades.html" class="news-lead">
            <div class="news-lead-meta">
              <span class="news-date">2 de septiembre de 2026</span>
              <span class="news-tag news-tag--datos">Datos</span>
            </div>
            <div class="news-lead-title">Ya contamos con la semana epidemiológica 33 de 2026</div>
            <div class="news-lead-sub">Se integró el Boletín SINAVE en los cuatro padecimientos.</div>
          </a>
          <div class="news-mini-list">
            <a href="novedades.html" class="news-mini">
              <span class="news-tag news-tag--calass">Internacional</span>
              <span class="news-mini-title">EpiForecast-MX se presentó en el CALASS 2026, en Montréal</span>
              <span class="news-mini-date">27 de agosto de 2026</span>
            </a>
            <a href="novedades.html" class="news-mini">
              <span class="news-tag news-tag--dengue">Nueva línea</span>
              <span class="news-mini-title">El Dengue ya está en producción</span>
              <span class="news-mini-date">4 de junio de 2026</span>
            </a>
          </div>
        </div>
</body></html>`;

const NEWS = {
  items: [
    { iso: '2026-09-02', date: '2 de septiembre de 2026', type: 'datos', tag: 'Datos', title: 'Ya contamos con la semana epidemiológica 33 de 2026' },
    { iso: '2026-08-27', date: '27 de agosto de 2026', type: 'calass', tag: 'Internacional', title: 'EpiForecast-MX se presentó en el CALASS 2026, en Montréal' },
    { iso: '2026-08-18', date: '18 de agosto de 2026', type: 'datos', tag: 'Datos', title: 'Ya contamos con la semana epidemiológica 31 de 2026' },
    { iso: '2026-06-04', date: '4 de junio de 2026', type: 'dengue', tag: 'Nueva línea', title: 'El Dengue ya está en producción' },
  ],
};

test('el banner estático alineado con news.json no da problemas', () => {
  assert.deepEqual(problemasDelBannerEstatico(ALINEADO, NEWS), []);
  const est = bannerEstatico(ALINEADO);
  assert.equal(est.lead.type, 'datos');
  assert.equal(est.minis.length, 2);
});

test('el banner incoherente de W33 (titular del CALASS, fecha de W33) se detecta', () => {
  const p = problemasDelBannerEstatico(INCOHERENTE, NEWS);
  assert.ok(p.some((s) => s.includes('lead.title')), p.join('\n'));
  assert.ok(p.some((s) => s.includes('lead.tag')), p.join('\n'));
  assert.ok(p.some((s) => s.includes('minis')), p.join('\n'));
  // la fecha sí coincidía: no debe reportarse
  assert.ok(!p.some((s) => s.includes('lead.date')), p.join('\n'));
});

test('sin bloque estático o sin items, el gate falla en vez de callar', () => {
  assert.equal(problemasDelBannerEstatico('<html></html>', NEWS).length, 1);
  assert.equal(problemasDelBannerEstatico(ALINEADO, { items: [] }).length, 1);
});

test('la portada lleva a lo sumo una nota de datos semanales (no tres semanas seguidas)', async () => {
  const { indicesPortada } = await import('../scripts/lib/cifras_contrato.mjs');
  const sem = (n) => ({ iso: '2026-12-01', type: 'datos', title: `Ya contamos con la semana epidemiológica ${n} de 2026` });
  const otra = (t) => ({ iso: '2026-12-01', type: 'radar', title: t });
  assert.deepEqual(indicesPortada([sem(48), sem(47), sem(46), otra('a'), sem(45), otra('b')]), [0, 3, 5]);
  assert.deepEqual(indicesPortada([otra('a'), sem(48), sem(47), otra('b')]), [0, 1, 3]);
  assert.deepEqual(indicesPortada([sem(48), sem(47)]), [0]);
  // la semanal vigente tiene su lugar aunque no vaya entre las tres primeras; sin fecha no entra
  assert.deepEqual(indicesPortada([otra('a'), otra('b'), otra('c'), sem(48)]), [0, 1, 3]);
  assert.deepEqual(indicesPortada([{ ...otra('x'), iso: '' }, sem(48)]), [1]);
  // El banner que repite tres semanas, aunque sean las tres primeras de news.json, se detecta.
  const p = problemasDelBannerEstatico(INCOHERENTE, { items: [sem(33), sem(31), otra('x')] });
  assert.ok(p.some((s) => s.includes('minis')), p.join('\n'));
});
