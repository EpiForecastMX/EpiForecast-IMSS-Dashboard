// Créditos (mesa del 4-dic-2026): fuente única assets/site/creditos.json, página estampada por scripts/creditos.mjs,
// fotos sin logos y el IMSS sólo como afiliación personal. Incluye el escáner de encuadre institucional del sitio.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, statSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { validaCreditos, bloqueCreditos, estampa, main } from '../scripts/creditos.mjs';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const lee = (p) => readFileSync(resolve(root, p), 'utf8');
const datos = JSON.parse(lee('assets/site/creditos.json'));
const pagina = lee('creditos.html');
const personas = datos.grupos.flatMap((g) => g.personas);

test('la página está al día con creditos.json (--check)', () => {
  assert.equal(main(['--root', root, '--check']), 0);
});

test('orden de los créditos: desarrollo primero y Ruth al final', () => {
  assert.deepEqual(datos.grupos.map((g) => g.id), ['desarrollo', 'liderazgo_tecnico', 'consultoria', 'direccion']);
  assert.deepEqual(personas.map((p) => p.id), ['javier_rebull', 'juan_carlos_perez_nava', 'luis_gerardo_sanchez',
    'grettel_barcelo_alonso', 'lina_diaz_castro', 'magali_cuadra_hernandez', 'ruth_perez_hernandez']);
  const pos = personas.map((p) => pagina.indexOf(`id="${p.id}"`));
  assert.ok(pos.every((x, i) => x > 0 && (i === 0 || x > pos[i - 1])), 'la página respeta el orden del JSON');
});

test('el IMSS sólo aparece como afiliación de Juan Carlos; nadie es «patrocinadora»', () => {
  const conImss = personas.filter((p) => JSON.stringify(p.afiliacion).includes('IMSS')).map((p) => p.id);
  assert.deepEqual(conImss, ['juan_carlos_perez_nava']);
  assert.doesNotMatch(JSON.stringify(datos.grupos), /patrocinador/i);
  assert.match(datos.deslinde.es, /proyecto académico independiente/);
  assert.match(datos.deslinde.es, /no implican patrocinio ni aval institucional/);
});

test('cada persona tiene foto propia 320×320 en WebP y JPEG, sin logos ni estilos en línea', () => {
  for (const p of personas) {
    for (const ext of ['webp', 'jpg']) {
      const f = resolve(root, `assets/site/creditos/${p.foto}.${ext}`);
      assert.ok(existsSync(f), f);
      assert.ok(statSync(f).size < 60_000, `${f} pesa de más`);
    }
    const jpg = readFileSync(resolve(root, `assets/site/creditos/${p.foto}.jpg`));
    let i = 2, dims = null;
    while (i < jpg.length && !dims) {
      const marca = jpg[i + 1], largo = jpg.readUInt16BE(i + 2);
      if (marca >= 0xc0 && marca <= 0xc2) dims = [jpg.readUInt16BE(i + 7), jpg.readUInt16BE(i + 5)];
      if (marca === 0xe1) assert.fail(`${p.foto}.jpg conserva EXIF`);
      i += 2 + largo;
    }
    assert.deepEqual(dims, [320, 320], `${p.foto}.jpg`);
  }
  const bloque = pagina.slice(pagina.indexOf('<!-- creditos:start'), pagina.indexOf('<!-- creditos:end -->'));
  assert.doesNotMatch(bloque, /style=|\son[a-z]+=|logo/i);
  assert.equal((bloque.match(/<img /g) || []).length, personas.length);
});

test('el contrato rechaza URL sin https, ORCID mal formado, grados libres e ids repetidos', () => {
  const copia = () => JSON.parse(JSON.stringify(datos));
  const casos = [
    (c) => { c.grupos[0].personas[0].enlaces[0].url = 'http://rebull.org'; },
    (c) => { c.grupos[0].personas[0].enlaces[0].url = 'https://x.org/"><script>'; },
    (c) => { c.grupos[0].personas[0].enlaces.find((e) => e.tipo === 'orcid').url = 'https://orcid.org/123'; },
    (c) => { c.grupos[0].personas[0].grado = 'Dr.'; },
    (c) => { c.grupos[1].personas[0].id = 'javier_rebull'; c.grupos[1].personas[0].foto = 'javier_rebull'; },
    (c) => { c.schema = 'otro'; },
  ];
  for (const muta of casos) { const c = copia(); muta(c); assert.throws(() => validaCreditos(c)); }
  assert.throws(() => estampa('<p>sin marcadores</p>', bloqueCreditos(datos)));
});

test('créditos enlazado en el pie y en el menú, y en el sitemap', () => {
  const cfg = JSON.parse(lee('assets/site/shell.config.json'));
  assert.ok(JSON.stringify(cfg).includes('creditos.html'));
  assert.match(lee('index.html'), /href="creditos\.html"/);
  assert.match(lee('sitemap.xml'), /epiforecast\.mx\/creditos\.html/);
});

// Escáner de encuadre institucional (lista negra, no «toda mención»): el IMSS puede aparecer como afiliación personal,
// en publicaciones ya hechas, como dato del dominio u orientación al ciudadano, pero no como patrocinador o socio.
const ENCUADRE = new RegExp([
  'IMSS\\s*(?:&times;|×|x)\\s*Tec', 'IMSS\\s+2026', 'Stakeholders?\\s+IMSS', 'para el IMSS',
  'en colaboraci(?:ó|&oacute;)n con el (?:Instituto Mexicano|IMSS)', 'Branding IMSS', 'Multi-Modelo, IMSS',
  'IntegradorIMSS2026Team01', 'plataforma[^.<]{0,40}del IMSS',
].join('|'), 'i');
// Registros de lo publicado (artículos, ponencias, noticias, sellos): no se reescriben.
const REGISTROS = /^(?:micai[^/]*\.html|calass\.html|novedades\.html|wcp2026\.html|news\.json|micai_updates\.json|Reports\/micai2026\/|Reports\/wcp2026\/|Avance\d|docs\/|planes\/|README\.md|CLAUDE\.md|AGENTS\.md|GEMINI\.md|tests\/|epibot\/tests\/|epibot\/eval\/|epibot\/rag_index\.json|epibot\/knowledge\.json)/;

test('ninguna página servida presenta al IMSS como patrocinador o socio', () => {
  const archivos = execFileSync('git', ['ls-files', '*.html', '*.js', '*.mjs'], { cwd: root, encoding: 'utf8' })
    .split('\n').filter((f) => f && !REGISTROS.test(f) && !f.includes('node_modules'));
  const hallados = [];
  for (const f of archivos) {
    const p = resolve(root, f);
    if (!existsSync(p) || statSync(p).size > 3_000_000) continue;
    const m = readFileSync(p, 'utf8').match(ENCUADRE);
    if (m) hallados.push(`${f}: ${m[0]}`);
  }
  assert.deepEqual(hallados, []);
});

test('el patrón del escáner detecta los lemas retirados y deja pasar la afiliación', () => {
  for (const lema of ['EpiForecast-MX &middot; IMSS &times; Tec de Monterrey', 'EpiForecast-MX | IMSS 2026',
    'Stakeholder IMSS', 'desarrollada en colaboraci&oacute;n con el Instituto Mexicano del Seguro Social',
    'plataforma de inteligencia epidemiológica del IMSS']) assert.match(lema, ENCUADRE, lema);
  assert.doesNotMatch('Juan Carlos Pérez Nava · IMSS', ENCUADRE);
  assert.doesNotMatch('acude a tu Unidad de Medicina Familiar del IMSS', ENCUADRE);
});

test('el registro del INDAUTOR aparece en créditos, portada y pie, con el número del JSON', () => {
  const num = datos.registro.numero;
  assert.match(num, /^\d{2}-\d{4}-\d{12}-\d{2}$/);
  assert.ok(pagina.includes('id="registro"') && pagina.includes(num), 'sección #registro en creditos.html');
  assert.ok(pagina.includes(`<dd>${datos.registro.obra}</dd>`) && /predictiva para salud pública/.test(datos.registro.obra), 'título de la obra');
  assert.ok(lee('index.html').includes(`<a href="creditos.html#registro">${num}</a>`), 'portada');
  assert.ok(JSON.parse(lee('assets/site/shell.config.json')).footer.legal.includes(`INDAUTOR ${num}`), 'pie');
  assert.throws(() => validaCreditos({ ...datos, registro: { ...datos.registro, numero: '03-2026-1' } }), /registro\.numero/);
});

test('la portada muestra las fotos de los tres desarrolladores, con los datos de creditos.json', () => {
  const home = lee('index.html');
  const dev = JSON.parse(lee('assets/site/creditos.json')).grupos.find((g) => g.id === 'desarrollo').personas;
  assert.equal(dev.length, 3);
  for (const p of dev) {
    assert.ok(existsSync(resolve(root, 'assets/site/creditos', `${p.foto}.jpg`)), p.foto);
    assert.ok(home.includes(`src="assets/site/creditos/${p.foto}.jpg" alt="${p.nombre}"`), `foto de ${p.nombre}`);
    assert.ok(home.includes(`<div class="team-role">${p.rol.es}</div>`), `rol de ${p.nombre}`);
  }
});
