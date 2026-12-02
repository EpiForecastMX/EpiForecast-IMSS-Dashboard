/**
 * Un release nuevo entra por release_catalog.js: esta prueba añade uno sintético a una copia y
 * comprueba que marcador, alias, detector del RAG, galería, filtro y Figura 1 lo recogen solos.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import vm from 'node:vm';

const raiz = new URL('../../', import.meta.url);
const leer = (rel) => readFileSync(new URL(rel, raiz), 'utf8');

const SINTETICO = `{
  id: 'sintetico_x', pad: 'Sintetitis', nombre: 'Sintetitis', nombreCorto: 'Sintetitis',
  etiqueta: 'Sintetitis (Z99)', dataKey: 'sintetico_x', marca: 'SINTETICO_X',
  pagina: 'sintetico_x.html', consulta: 'sintetitis', cie: 'Z99', color: '#123456',
  alias: ['sintetitis', 'z99'], prefijos: ['sintet'],
},`;

const CATALOGO = leer('epibot/js/release_catalog.js');
assert.match(CATALOGO, /\n {2}\]\);\n/, 'el cierre de la lista cambió: actualiza esta prueba');
const conSintetico = CATALOGO.replace('\n  ]);\n', `\n${SINTETICO}\n  ]);\n`);

const dir = mkdtempSync(join(tmpdir(), 'catalogo-'));
cpSync(new URL('epibot/js/', raiz), join(dir, 'js'), { recursive: true });
writeFileSync(join(dir, 'js/release_catalog.js'), conSintetico);
writeFileSync(join(dir, 'package.json'), '{"type":"module"}');
const url = (f) => pathToFileURL(join(dir, 'js', f)).href;

// El módulo guarda el catálogo en globalThis: se restaura para no afectar a otros archivos.
const previo = globalThis.EPI_CATALOGO;
const rc = await import(url('release_config.js'));
const { detectEntities } = await import(url('entities.js'));
if (previo) globalThis.EPI_CATALOGO = previo;
rmSync(dir, { recursive: true, force: true });

test('el marcador de gráfica se deriva del catálogo', () => {
  const m = '<!--SINTETICO_X:{"tipo":"zoom"}-->'.match(rc.MARCADOR_RELEASE);
  assert.equal(m?.[1], 'SINTETICO_X');
  assert.equal(rc.releaseDeMarca(m[1]).id, 'sintetico_x');
  for (const r of rc.RELEASES) assert.ok(`<!--${r.marca}:{}-->`.match(rc.MARCADOR_RELEASE), r.id);
});

test('alias, vocabulario y detector de entidades reconocen el release', () => {
  assert.equal(rc.releaseConAlias('zoom de Sintetitis en Jalisco')?.id, 'sintetico_x');
  assert.equal(rc.ALIAS_RELEASES.z99, 'Sintetitis');
  assert.ok(rc.VOCAB_RELEASES.includes('sintetitis'));
  assert.ok(!rc.VOCAB_RELEASES.includes('z99'), 'los códigos CIE no se corrigen');
  assert.equal(detectEntities('sintetitis en Jalisco').padecimiento, 'Sintetitis');
});

test('el detector del RAG recoge alias y prefijos', () => {
  const RAG = leer('epibot/netlify/functions/rag.mjs');
  assert.match(RAG, /import '\.\.\/\.\.\/js\/release_catalog\.js';/);
  const ini = RAG.indexOf('function stripAccents(');
  const fin = RAG.indexOf('// Multi-turno');
  const rag = vm.runInNewContext(
    `${conSintetico}\n${RAG.slice(ini, fin)}\n({ detectEntities })`, { console });
  assert.equal(rag.detectEntities('sintetitis en jalisco').padecimiento, 'Sintetitis');
  assert.equal(rag.detectEntities('sintetica en jalisco').padecimiento, 'Sintetitis');
  assert.equal(rag.detectEntities('obesidad en jalisco').padecimiento, 'Obesidad');
});

test('la galería crea una instancia por release', () => {
  const ctx = { window: {}, document: {}, console };
  vm.runInNewContext(`${conSintetico}\n${leer('Reports/obesidad_galeria.js')}`, ctx);
  assert.deepEqual([...ctx.window.GaleriasRelease].map((g) => g.id),
    ['obesidad', 'anorexia_f50', 'hipertension_i10', 'isquemica_i20',
      'cerebrovascular_i60', 'intestinales_a04', 'ira_j00', 'ivu_n39', 'gingivitis_k05', 'asma_j45',
      'neumonias_j12', 'ulceras_k25', 'cancer_mama_c50', 'cancer_cuello_utero_c53', 'cancer_estomago_c16', 'cancer_colon_c18', 'linfoma_no_hodgkin_c82',
      'cancer_pancreas_c26', 'cancer_encefalo_c70', 'cancer_ovario_c56', 'cancer_rinon_c64', 'cancer_prostata_c61', 'cancer_huesos_c40', 'cancer_higado_c22',
      'cancer_esofago_c15', 'otitis_h65', 'conjuntivitis_h10', 'amebiasis_a06', 'vehiculos_v20',
      'embarazo_hipertensivos_o10', 'alimentaria_a05', 'shigelosis_a03', 'erisipela_a46', 'candidiasis_b37',
      'embarazo_diabetes_o24', 'quemaduras_t20', 'ivp_i87', 'hiperplasia_prostata_n40', 'escabiosis_b86',
      'protozoarios_a07', 'faringitis_j02', 'peaton_v01', 'displasia_leve_n87', 'varicela_b01',
      'parotiditis_b26', 'ascariasis_b77', 'hepatitis_a_b15', 'calor_t67', 'otras_hepatitis_b17',
      'desnutricion_leve_e441', 'salmonelosis_a02', 'tifoidea_a01', 'escarlatina_a38', 'hepatitis_c_b17',
      'displasia_severa_n87', 'brucelosis_a23', 'reumatica_i00', 'bocio_e01', 'hepatitis_b_b16',
      'rotavirus_a080', 'absceso_hepatico_a064', 'leptospirosis_a27', 'helmintiasis_b65',
      'desnutricion_moderada_e440', 'desnutricion_severa_e40', 'enterobiasis_b80', 'giardiasis_a071',
      'paratifoidea_a011', 'mal_del_pinto_a67', 'vulvovaginitis_n76', 'coqueluchoide_u99', 'plaguicidas_t60',
      'tos_ferina_a37', 'sindrome_meningeo_g00', 'monoxido_t58', 'sifilis_adquirida_a51', 'alacran_t63',
      'mordedura_perro_w54', 'mordedura_mamiferos_w55', 'toxoplasmosis_b58', 'teniasis_b68',
      'cisticercosis_b69', 'triquinosis_b75', 'conjuntivitis_hemorragica_b303', 'tracoma_a71',
      'hipotermia_t68', 'tetanos_a34', 'viruela_simica_b04', 'vph_b97', 'gonococica_a54', 'linfogranuloma_a55',
      'chancro_blando_a57', 'herpes_genital_a600', 'tricomoniasis_a590', 'paralisis_flacida_u98', 'iaas_sc',
      'intox_alcohol_f100', 'alcoholica_higado_k70', 'anencefalia_q00', 'encefalocele_q01', 'microcefalia_q02',
      'espina_bifida_q05', 'labio_paladar_q35', 'viuda_negra_u602', 'violinista_u603', 'otras_aranas_t633',
      'abeja_u604', 'avispa_u605', 'otros_artropodos_t634', 'otros_ponzonosos_t631', 'mordedura_cascabel_u600',
      'mordedura_coral_u601', 'mordedura_otras_serpientes_t630', 'cirrosis_alcoholica_k703',
      'chikungunya_a920', 'envenenamiento_analgesicos_x60', 'envenenamiento_psicotropicos_x61',
      'ahorcamiento_x70', 'disparo_arma_corta_x72', 'objeto_cortante_x78', 'salto_lugar_elevado_x80',
      'intento_suicidio_z915', 'ideacion_suicida_r458', 'violencia_intrafamiliar_y07',
      'tuberculosis_otras_formas_a171', 'chagas_aguda_b570', 'tifo_murino_a752', 'sifilis_congenita_a50',
      'esavi_y58', 'meningococica_a39', 'neumococo_a40', 'haemophilus_a41', 'herida_arma_fuego_w32',
      'chagas_cronica_b572', 'vih_b20',
      // Lote 6 de alta_b44 (19-nov-2026).
      'tuberculosis_respiratoria_a15', 'meningitis_tuberculosa_a170', 'lepra_a30', 'otras_rickettsiosis_a79', 'fiebre_manchada_a770',
      'leishmaniasis_cutanea_b551', 'paludismo_vivax_b51', 'sintetico_x']);
  assert.equal(ctx.window.GaleriasRelease.at(-1).color, '#123456');
});

// Retiro del boletín 46 (1-dic-2026), por decisión del autor tras un veredicto prospectivo desfavorable.
const RETIRADOS = ['diabetes_t1', 'diabetes_t2', 'cancer_cuerpo_utero_c54', 'cancer_pulmon_c33', 'linfoma_hodgkin_c81', 'leucemia_c91'];

test('retiro del boletín 46: los seis retirados salen del catálogo y su consulta cae en la lista de retirados', () => {
  const ctx = { window: {}, document: {}, console };
  vm.runInNewContext(`${conSintetico}\n${leer('Reports/obesidad_galeria.js')}`, ctx);
  const ids = [...ctx.window.GaleriasRelease].map((g) => g.id);
  const cat = { console };
  vm.runInNewContext(CATALOGO, cat);
  const C = cat.EPI_CATALOGO;
  for (const id of RETIRADOS) {
    assert.ok(!ids.includes(id), `la galería no crea ${id}`);
    assert.ok(!C.releases.some((r) => r.id === id), `el catálogo no declara ${id}`);
  }
  for (const t of ['diabet', 'leucemia', 'linfoma de hodgkin', 'cancer de pulmon', 'cancer de endometrio']) {
    assert.ok(C.retiradas.includes(t) && C.noModeladas.includes(t), t);
  }
  assert.equal(C.mencionaNoModelada('leucemia en jalisco'), 'leucemia');
  assert.equal(C.mencionaNoModelada('diabetes en el embarazo en jalisco'), null);
  assert.equal(C.mencionaNoModelada('linfoma no hodgkin en jalisco'), null);
  assert.equal(C.diabetesEnConsulta('diabetes tipo 2 en jalisco'), null);
});

test('galería y portada no conservan listas propias de releases', () => {
  // Migración del piloto (nov-2026): la galería lista los padecimientos desde el catálogo del
  // dashboard (assets/dashboard/catalog.json, derivado de publication/catalog.json) y la portada
  // desde release_catalog.js. Ninguna de las dos escribe a mano un release.
  const galeria = leer('Reports/index.html');
  assert.doesNotMatch(galeria, /<option value="Diabetes/);
  for (const r of ['obesidad', 'embarazo_diabetes_o24', 'asma_j45', 'cancer_mama_c50']) {
    assert.ok(!galeria.includes(`"${r}"`) && !galeria.includes(`'${r}'`), `la galería no nombra ${r}`);
  }
  assert.match(leer('Reports/galeria.mjs'), /const CATALOG_URL = '\.\.\/assets\/dashboard\/catalog\.json';/);
  const portada = leer('index.html');
  assert.match(leer('home-preview.js'), /win\.EPI_CATALOGO \? win\.EPI_CATALOGO\.releases : \[\]\)\.map/);
  assert.match(portada, /release_catalog\.js\?v=\d+"><\/script>\n<\/head>/);
});

test('la vista previa de la portada ofrece el release nuevo sin tocarla', async () => {
  const ctx = { console, Map, Promise, globalThis: null };
  ctx.globalThis = ctx;
  vm.runInNewContext(`${conSintetico}\n${leer('home-preview.js')}`, ctx);
  const releases = ctx.EPI_CATALOGO.releases.map((r) => ({ id: r.id, label: r.nombreCorto, cie: r.cie }));
  const hero = JSON.parse(leer('hero_series.json'));
  const m = ctx.EpiPreview.crearModelo({ fetchJson: async () => hero, releases });
  const grupos = await m.iniciar();
  assert.ok(grupos[1].items.some((it) => it.value === 'release:sintetico_x'));
  assert.equal(grupos[0].items.length + grupos[1].items.length, 4 + ctx.EPI_CATALOGO.releases.length);
});
