/**
 * corpus.mjs — Ingesta y chunking del corpus RAG de EpiForecast-MX.
 *
 * Compartido por build_rag_index.mjs (indexado), rag_eval.mjs (evaluación) y
 * rag_verify.mjs (guardarraíl de reindexado). Devuelve chunks con metadatos
 * de fuente (source, title/section, url) para citas verificables.
 *
 * Chunking consciente de secciones: respeta encabezados (h1-h4 en HTML;
 * encabezados numerados / títulos conocidos en el texto del paper).
 */

import { readFileSync, existsSync, readdirSync } from 'fs';
import { resolve, dirname } from 'path';
import { fileURLToPath } from 'url';
import { createHash } from 'crypto';
import { CandidateError, LIFECYCLE_PUBLISHED, findShards } from './candidate.mjs';
import { MODE_PUBLIC, porBytes, readCatalog, readInstalledRelease } from './installer.mjs';
// Un solo criterio para «métricas de selección retiradas» (W28–W37): el mismo helper que el bot.
import { metricasRetiradas, avisoMetricas } from '../../js/kb.js';
import { picosHeredados, textoPico } from './picos_heredados.mjs';
import '../../js/avisos_fuente.js';
import { errorDelControl } from '../../js/obesidad_kb.js?v=26';
import { releaseDeId } from '../../js/release_config.js';
import { GRUPOS_NO_MODELABLES, POR_QUE_SIN_PRONOSTICO, filasNoModelables } from '../../../assets/boletin/no_modelables.mjs';
import { nombreVisible } from '../../../assets/boletin/nombres.mjs';

// Catálogo del EpiBot (IIFE que publica globalThis.EPI_CATALOGO): de él sale cómo se eligió el motor
// de los releases de historia corta, que no usan los pliegues de 2021 a 2024.
await import('../../js/release_catalog.js');
function seleccionDe(id) {
  const r = (globalThis.EPI_CATALOGO?.releases || []).find((x) => x.id === id);
  return r?.seleccion || 'en pliegues de 2021 a 2024';
}

/** Frases de un texto libre que no citan una métrica de error (para notas clínicas con «SMAPE…»). */
function sinFrasesDeMetrica(txt) {
  return String(txt).split(/(?<=\.)\s+/).filter(f => !/\b(s?mape|mase|rmse|mae)\b/i.test(f)).join(' ').trim();
}

/** Modos de consumo RAG de un árbol instalado. No hay default: se piden por su nombre. */
export const RAG_MODE_STAGING = 'staging';
export const RAG_MODE_PUBLIC = 'public';

const __dirname = dirname(fileURLToPath(import.meta.url));
export const KB_DIR = resolve(__dirname, '..', '..');   // kb/
const ROOT_DIR = resolve(KB_DIR, '..');                  // repo root (notas HTML)

export const EMBED_MODEL = 'gemini-embedding-001';
export const EMBED_DIM = 768;
const TARGET_WORDS = 210;
const OVERLAP_WORDS = 40;
const MIN_WORDS = 25;
const MAX_WORDS = 320;   // tope duro por chunk (antes de añadir el solapamiento)

// Notas / reportes HTML (en la raíz del repo). url relativa al sitio kb/.
const HTML_NOTES = [
  { file: 'dengue.html', title: 'Dengue: del boletín al modelo' },
  { file: 'metodologia_dengue.html', title: 'Metodología de Dengue' },
  { file: 'bitacora_modelado.html', title: 'Bitácora de modelado' },
  { file: 'ficha_tecnica_prophet.html', title: 'Ficha técnica — Prophet' },
  { file: 'hiperparametros_modelos.html', title: 'Hiperparámetros de los modelos' },
  { file: 'conclusiones.html', title: 'Conclusiones del proyecto' },
  { file: 'creditos.html', title: 'Créditos del proyecto' },
  { file: 'reporte_resultados.html', title: 'Reporte de resultados' },
  { file: 'validacion_semanal.html', title: 'Validación semanal' },
  { file: 'comparacion_modelos.html', title: 'Comparación de modelos' },
  { file: 'referencias.html', title: 'Referencias bibliográficas' },
  { file: 'construccion_dashboard.html', title: 'Construcción del dashboard' },
  { file: 'auditoria_remediacion_2026.html', title: 'Auditoría y remediación 2026' },
  { file: 'pipeline_diagramEDA.html', title: 'Pipeline y EDA' },
  { file: 'Avance1.Equipo01.html', title: 'Avance 1 (Equipo 01)' },
  { file: 'Avance2_Equipo01.html', title: 'Avance 2 (Equipo 01)' },
];

const MICAI_URL = '../Reports/micai2026/MICAI2026_012_Rebull_accepted_manuscript.pdf';

const wordCount = (s) => (s.trim().match(/\S+/g) || []).length;

function decodeEntities(t) {
  return t.replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'")
    .replace(/&aacute;/gi, 'á').replace(/&eacute;/gi, 'é').replace(/&iacute;/gi, 'í')
    .replace(/&oacute;/gi, 'ó').replace(/&uacute;/gi, 'ú').replace(/&ntilde;/gi, 'ñ')
    .replace(/&rarr;/g, '→').replace(/&times;/g, '×').replace(/&mdash;/g, '—');
}

function stripTags(html) {
  let t = html.replace(/<\/(p|div|li|h[1-6]|tr|section|article|br)>/gi, '\n');
  t = t.replace(/<[^>]+>/g, ' ');
  t = decodeEntities(t);
  return t.replace(/[ \t]+/g, ' ').replace(/\n{2,}/g, '\n\n').replace(/ *\n */g, '\n').trim();
}

function htmlTitle(html, fallback) {
  const m = html.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
  return m ? m[1].replace(/\s+/g, ' ').trim() : fallback;
}

/** Divide un HTML en secciones {section, text} usando los encabezados h1-h4. */
function htmlToSections(html, fallbackTitle) {
  // La cabecera y el pie comunes del sitio (scripts/site_shell.mjs) son navegación, no conocimiento:
  // se excluyen ANTES de quitar comentarios para que migrar una página al shell no cambie su corpus.
  let t = html.replace(/<!-- site:(header|footer):start -->[\s\S]*?<!-- site:\1:end -->/g, ' ')
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<svg[\s\S]*?<\/svg>/gi, ' ')
    .replace(/<!--[\s\S]*?-->/g, ' ');

  const headingRe = /<(h[1-4])\b[^>]*>([\s\S]*?)<\/\1>/gi;
  const marks = [];
  let m;
  while ((m = headingRe.exec(t))) {
    const title = stripTags(m[2]).replace(/\s+/g, ' ').trim();
    if (title) marks.push({ end: headingRe.lastIndex, pos: m.index, title });
  }
  if (!marks.length) return [{ section: fallbackTitle, text: stripTags(t) }];

  const sections = [];
  for (let i = 0; i < marks.length; i++) {
    const start = marks[i].end;
    const stop = i + 1 < marks.length ? marks[i + 1].pos : t.length;
    const body = stripTags(t.slice(start, stop));
    if (body && wordCount(body) >= MIN_WORDS) {
      sections.push({ section: marks[i].title.slice(0, 90), text: body });
    }
  }
  return sections.length ? sections : [{ section: fallbackTitle, text: stripTags(t) }];
}

/** Divide el texto del paper en secciones por encabezados típicos de LNCS. */
function paperToSections(txt, fallbackTitle) {
  const lines = txt.split('\n');
  const isHeading = (ln) => {
    const s = ln.trim();
    if (!s || s.length > 70) return false;
    if (/^(abstract|keywords|references|acknowledge?ments?|appendix)\b/i.test(s)) return true;
    if (/^\d+(\.\d+)?\.?\s+[A-Z][A-Za-z]/.test(s)) return true; // "1 Introduction", "3.2 Model"
    return false;
  };
  const sections = [];
  let cur = { section: fallbackTitle, lines: [] };
  for (const ln of lines) {
    if (isHeading(ln)) {
      if (cur.lines.join(' ').trim()) sections.push({ section: cur.section, text: cur.lines.join('\n').trim() });
      cur = { section: ln.trim().slice(0, 90), lines: [] };
    } else {
      cur.lines.push(ln);
    }
  }
  if (cur.lines.join(' ').trim()) sections.push({ section: cur.section, text: cur.lines.join('\n').trim() });
  return sections.filter(s => wordCount(s.text) >= MIN_WORDS);
}

/** Parte una unidad de texto demasiado larga en piezas <= MAX_WORDS, prefiriendo
 *  límites de oración y, si una sola oración excede el tope (p. ej. una tabla
 *  aplanada sin puntuación), partiendo por palabras. */
function splitLongUnit(unit) {
  const out = [];
  const sentences = unit.split(/(?<=[.!?])\s+/);
  let sb = [], sw = 0;
  const flushS = () => { if (sb.length) { const b = sb.join(' ').trim(); if (b) out.push(b); sb = []; sw = 0; } };
  for (const sen of sentences) {
    const swc = wordCount(sen);
    if (swc > MAX_WORDS) {
      flushS();
      const words = sen.split(/\s+/);
      for (let i = 0; i < words.length; i += TARGET_WORDS) out.push(words.slice(i, i + TARGET_WORDS).join(' ').trim());
      continue;
    }
    if (sw + swc > TARGET_WORDS && sw > 0) flushS();
    sb.push(sen); sw += swc;
  }
  flushS();
  return out;
}

/** Trocea el texto de una sección en pasajes de ~TARGET_WORDS con solapamiento.
 *  Acumula párrafos hasta TARGET_WORDS y nunca emite un chunk base mayor que
 *  MAX_WORDS: los párrafos largos se subdividen por oración/palabra. */
function chunkSection(text) {
  const paras = text.split(/\n{2,}|\n(?=[A-ZÁÉÍÓÚ0-9])/).map(p => p.trim()).filter(Boolean);
  const chunks = [];
  let buf = [], bufW = 0;
  const flush = () => { if (buf.length) { const b = buf.join('\n').trim(); if (wordCount(b) >= MIN_WORDS) chunks.push(b); buf = []; bufW = 0; } };
  for (const para of paras) {
    const w = wordCount(para);
    if (w > MAX_WORDS) {
      flush();
      for (const piece of splitLongUnit(para)) if (wordCount(piece) >= MIN_WORDS) chunks.push(piece);
      continue;
    }
    if (bufW + w > TARGET_WORDS && bufW > 0) flush();
    buf.push(para); bufW += w;
  }
  flush();
  // Solapamiento textual entre chunks consecutivos de la misma sección
  return chunks.map((c, i) => {
    if (i === 0) return c;
    const tail = chunks[i - 1].split(/\s+/).slice(-OVERLAP_WORDS).join(' ');
    return `${tail} ${c}`;
  });
}

function sectionsToChunks(sections, meta) {
  const out = [];
  for (const sec of sections) {
    const bodies = chunkSection(sec.text);
    bodies.forEach((body, i) => {
      out.push({
        id: `${meta.id}#${out.length}`,
        source: meta.source,
        section: sec.section,
        title: sec.section,
        url: meta.url || null,
        text: body,
      });
    });
  }
  return out;
}

// «Notificaciones previstas · agregado estatal neuro»: la suma de los pronósticos de los 32 estados
// NO es el pronóstico nacional. Antes las tarjetas la llamaban «Pronóstico total a 52 semanas» y
// el RAG respondía con ella a preguntas sobre el total nacional.
const miles = (n) => Number(n).toLocaleString('en-US');
function nacionalDelModelo(kb, pad) {
  const casos = kb.stats?.por_pad?.[pad]?.por_sexo?.general?.casos_nacional;
  const m = (kb.prod_models || []).find((x) => x.padecimiento === pad && x.entidad === 'Nacional' && x.sexo === 'general');
  return casos == null ? null : { casos, motor: m?.modelo_produccion || null };
}
function textoAgregado(kb) {
  const ag = kb.agregado_estatal_neuro;
  if (!ag) return '';
  const nac = Object.keys(ag.por_padecimiento || {}).map((p) => [p, nacionalDelModelo(kb, p)]).filter(([, n]) => n)
    .map(([p, n]) => `${p === 'Depresion' ? 'Depresión' : p} ${miles(n.casos)}${n.motor ? ` (${n.motor})` : ''}`);
  return ` ${ag.rotulo}: ${miles(ag.valor_mostrado)} casos — suma de los pronósticos de ${ag.series_incluidas} series estatales ` +
    `(32 estados × Alzheimer, Depresión y Parkinson, modo general), ${ag.horizonte?.pasos ?? 52} pasos desde el corte ${ag.corte}. ` +
    `No es el pronóstico de los modelos nacionales, que conservan el suyo${nac.length ? `: ${nac.join(', ')}` : ''}.`;
}
function textoPadecimiento(kb, pad, p) {
  const ag = kb.agregado_estatal_neuro?.por_padecimiento?.[pad];
  const nac = nacionalDelModelo(kb, pad);
  const est = ag ? ` Agregado de sus 32 estados (modo general, 52 pasos desde el corte): ${miles(ag.valor_mostrado)} casos.` : '';
  const pn = nac ? ` Pronóstico del modelo nacional a 52 pasos: ${miles(nac.casos)} casos${nac.motor ? ` (${nac.motor})` : ''}.` : '';
  return `${pad}: ${p.n} modelos, motor ganador ${p.motor_ganador} (${p.motor_ganador_n} modelos).${est}${pn}`;
}

// --- Tarjetas estructuradas desde knowledge.json ---
function structuredCards(kb) {
  const cards = [];
  const s = kb.stats || {};
  const push = (title, text) => { if (text && text.trim()) cards.push({ source: 'Datos del proyecto', section: title, title, url: '../EpiDashboard.html', text: text.trim() }); };

  // Métricas de selección retiradas: ninguna tarjeta lleva valores de error; una sola los explica.
  if (metricasRetiradas(kb)) {
    push('Resumen global del sistema',
      `EpiForecast-MX opera ${s.total_modelos || 333} modelos de producción con horizonte de ${s.horizonte || 52} semanas. Modelo activo: ${s.modelo_activo || 'stacking'}.${textoAgregado(kb)}`);
    push('Métricas de error de esta ronda (no publicadas)',
      `${avisoMetricas(kb)}${kb.metricas_seleccion.nota ? ` ${kb.metricas_seleccion.nota}` : ''} Las definiciones de SMAPE, MASE, RMSE y MAE siguen disponibles.`);
    if (s.dist_motor) push('Distribución de motores ganadores',
      `Reparto de los ${s.total_modelos || 333} modelos por motor ganador: ${Object.entries(s.dist_motor).map(([m, n]) => `${m}: ${n}`).join(', ')}. Motor líder: ${s.motor_ganador} (${s.motor_ganador_pct}%).`);
    if (s.por_pad) for (const [pad, p] of Object.entries(s.por_pad)) push(`Padecimiento ${pad}: motores y pronóstico`,
      textoPadecimiento(kb, pad, p));
  } else {
    push('Resumen global del sistema',
      `EpiForecast-MX opera ${s.total_modelos || 333} modelos de producción con horizonte de ${s.horizonte || 52} semanas y ${s.evaluaciones_totales || 1332} evaluaciones totales. Modelo activo: ${s.modelo_activo || 'stacking'}. SMAPE de producción: media ${s.smape_prod_mean}%, mediana ${s.smape_prod_median}%. MASE media ${s.mase_prod_mean}.${textoAgregado(kb)} Precisión histórica: media ${s.precision_historica_mean}%, mediana ${s.precision_historica_median}%.`);
    if (s.dist_motor) push('Distribución de motores ganadores',
      `Reparto de los ${s.total_modelos || 333} modelos por motor ganador: ${Object.entries(s.dist_motor).map(([m, n]) => `${m}: ${n}`).join(', ')}. Motor líder: ${s.motor_ganador} (${s.motor_ganador_pct}%).`);
    if (s.por_motor) for (const [motor, m] of Object.entries(s.por_motor)) push(`Métricas del motor ${motor}`,
      `El motor ${motor} registra SMAPE media ${m.smape_mean}% (mediana ${m.smape_median}%), MASE media ${m.mase_mean} (mediana ${m.mase_median}), RMSE media ${m.rmse_mean}, MAE media ${m.mae_mean}. MASE < 1 indica que supera al pronóstico ingenuo.`);
    if (s.por_pad) for (const [pad, p] of Object.entries(s.por_pad)) push(`Padecimiento ${pad}: desempeño`,
      `${textoPadecimiento(kb, pad, p)} SMAPE media ${p.smape_prod_mean}% (mediana ${p.smape_prod_median}%).`);
  }
  push('Diagnósticos de calidad (overfitting y leakage)',
    `Overfitting: OK ${s.overfitting_ok}, moderado ${s.overfitting_moderado}, alto ${s.overfitting_alto}, N/D ${s.overfitting_nd}. Leakage: OK ${s.leakage_ok}, sospechoso ${s.leakage_sospechoso}. Fallback regional en ${s.fallback_n} series.`);

  // Macrorregiones (agrupación de las 32 entidades para el respaldo regional)
  if (kb.regiones && Object.keys(kb.regiones).length) {
    const parts = Object.entries(kb.regiones).map(([r, sts]) => `${r}: ${Array.isArray(sts) ? sts.join(', ') : sts}`);
    push('Macrorregiones del proyecto (agrupación de entidades)',
      `El sistema agrupa las 32 entidades federativas en macrorregiones para el respaldo regional (fallback) de series de baja incidencia. ${parts.join('. ')}.`);
  }

  // Top entidades por incidencia (Boletín SINAVE)
  if (kb.boletin && Array.isArray(kb.boletin.ranking_entidades) && kb.boletin.ranking_entidades.length) {
    const top = kb.boletin.ranking_entidades.slice(0, 10).map(r => `${r.entidad} (${(r.casos || 0).toLocaleString('es-MX')} casos)`);
    push('Entidades con mayor incidencia (Boletín SINAVE)',
      `Ranking de entidades federativas por incidencia anual registrada en el Boletín SINAVE (mayor a menor): ${top.join(', ')}.`);
  }

  // Desempeño por sexo (sólo métricas: con ellas retiradas no hay tarjeta)
  if (!metricasRetiradas(kb) && s.por_sexo && Object.keys(s.por_sexo).length) {
    const parts = Object.entries(s.por_sexo).map(([k, v]) => `${k}: ${v.n} modelos, SMAPE media ${v.smape_mean}% (mediana ${v.smape_median}%), MASE media ${v.mase_mean}`);
    push('Desempeño por sexo (hombres, mujeres, general)',
      `Comparativa de desempeño del modelado por sexo. ${parts.join('; ')}. El modelo agregado 'general' (ambos sexos) suele lograr menor SMAPE por su mayor volumen de casos; hombres y mujeres se modelan por separado para la desagregación.`);
  }
  if (kb.definiciones) for (const [term, def] of Object.entries(kb.definiciones)) if (typeof def === 'string') push(`Definición: ${term}`, `${term}: ${def}`);
  if (kb.padecimiento_info) for (const [pad, info] of Object.entries(kb.padecimiento_info)) {
    const limpio = (v) => (metricasRetiradas(kb) ? sinFrasesDeMetrica(v) : v);
    const parts = (typeof info === 'string' ? [limpio(info)] : (info && typeof info === 'object' ? Object.entries(info).filter(([, v]) => typeof v === 'string').map(([k, v]) => `${k}: ${limpio(v)}`) : [])).filter(t => t && !/:\s*$/.test(t));
    if (parts.length) push(`Información clínica: ${pad}`, `${pad}. ${parts.join('. ')}`);
  }
  if (kb.training_config) { const parts = Object.entries(kb.training_config).filter(([, v]) => typeof v === 'string' || typeof v === 'number').map(([k, v]) => `${k}: ${v}`); if (parts.length) push('Configuración de entrenamiento', parts.join('. ')); }
  if (kb.equipo) {
    const eq = Array.isArray(kb.equipo) ? kb.equipo : Object.values(kb.equipo);
    const members = eq.map(p => typeof p === 'string' ? { nombre: p } : p);
    const names = members.map(p => p.nombre || p.name || '').filter(Boolean).join(', ');
    push('Equipo del proyecto', `Desarrollado por el Equipo 01 de la Maestría en Inteligencia Artificial Aplicada (Tecnológico de Monterrey): ${members.map(p => `${p.nombre}${p.apodo ? ` (${p.apodo})` : ''}${p.orcid ? `, ORCID ${p.orcid}` : ''}`).filter(Boolean).join('; ')}.`);
    // Tarjeta dedicada de ORCID (identificadores de investigador)
    const withOrcid = members.filter(p => p.orcid);
    if (withOrcid.length) {
      push('Identificadores ORCID del equipo',
        `Los ORCID iD (identificadores de investigador) del equipo de EpiForecast-MX son: ${withOrcid.map(p => `${p.nombre}${p.apodo ? ` (${p.apodo})` : ''}: https://orcid.org/${p.orcid}`).join('; ')}.`);
    }
    void names;
  }

  return cards.map((c, i) => ({ id: `kb-card#${i}`, ...c }));
}

// --- Tarjetas estructuradas de Dengue (sección `dengue` de knowledge.json) ---
function dengueCards(kb) {
  const d = kb.dengue;
  if (!d || typeof d !== 'object') return [];
  const cards = [];
  const fmt = (n) => Number(n || 0).toLocaleString('es-MX');
  const push = (section, text) => { if (text && text.trim()) cards.push({ source: 'Datos de Dengue', section, title: section, url: '../dengue.html', text: text.trim() }); };

  push('Dengue — resumen de producción',
    `EpiForecast-MX pronostica el Dengue (CIE-10 ${d.cie}) con una serie de producción que cubre ${d.cobertura} (${d.n_boletines} boletines del Cuadro 7.2 de SINAVE; dengue confirmado A97.x agregado). Abarca ${d.n_entidades} entidades federativas y ${d.n_series} series, con horizonte productivo de ${d.horizonte_semanas} semanas (sin proyección multi-año). Motores entrenados: ${(d.motores_entrenados || []).join(', ')}. Motores productivos: ${(d.motores_productivos || []).join(', ')} (reparto ${Object.entries(d.dist_motor || {}).map(([m, n]) => `${m}: ${n}`).join(', ')} series). El pronóstico nacional usa ${d.motor_nacional}${metricasRetiradas(kb) || d.smape_nacional == null ? '' : `, con SMAPE de ${d.smape_nacional}%,`} y proyecta ${fmt(d.casos_futuro_nacional_52sem)} casos a 52 semanas. Último dato real: ${d.ultima_semana_boletin ? `semana ${d.ultima_semana_boletin.semana} de ${d.ultima_semana_boletin.anio} (del ${d.ultima_semana_boletin.inicio} al ${d.ultima_semana_boletin.fin})` : d.ultima_real}. Unidad de medida: ${d.unidad}.`);

  if (d.anual && Object.keys(d.anual).length) {
    const years = Object.entries(d.anual).map(([y, n]) => `${y}: ${fmt(n)} casos`).join(', ');
    push('Dengue — casos anuales y ciclo epidémico',
      `Casos anuales registrados de Dengue (${years}). El año pico fue ${d.anio_pico} con ${fmt(d.casos_pico)} casos (la mayor epidemia de dengue registrada en las Américas). Los años epidémicos (${(d.anios_epidemicos || []).join(', ')}) coinciden con años de El Niño; el ciclo epidémico estimado es de ${d.ciclo_anios} años.${(d.motores_productivos || []).includes('NBGLM') ? ' El motor NBGLM (Negative-Binomial GLM con estacionalidad de Fourier y regresor El Niño/ONI) captura esta dinámica inter-anual.' : ''}`);
  }

  if (Array.isArray(d.top_entidades) && d.top_entidades.length) {
    const top = d.top_entidades.map(e => `${e.entidad} (${fmt(e.casos)} casos)`).join(', ');
    const sin = (d.sin_casos || []).length ? ` Entidades sin casos registrados: ${(d.sin_casos || []).join(', ')}.` : '';
    push('Dengue — entidades con mayor incidencia',
      `Entidades con mayor incidencia histórica de Dengue: ${top}.${sin}`);
  }

  if (Array.isArray(d.notas) && d.notas.length) push('Dengue — notas metodológicas', d.notas.join(' '));

  return cards.map((c, i) => ({ id: `dengue-card#${i}`, ...c }));
}

// --- Categorías del boletín sin modelo validado (alta_b44): foto vigente del radar, motivo medido y cifras impresas ---
function celdaNoModelable(v, e, anio) {
  if (v === '-') return e.guion?.semantica === 'no_publicado' && (e.guion.desde == null || anio >= e.guion.desde)
    ? 'cifra no publicada en el cuadro (guion impreso, no cero)' : 'sin casos (guion impreso)';
  if (typeof v === 'number') return v === 1 ? '1 caso' : `${v.toLocaleString('es-MX')} casos`;
  return v == null ? 'sin dato' : `«${v}» impreso`;
}
export function noModelablesCards(root = ROOT_DIR) {
  const ra = resolve(root, 'assets/boletin/actual.json');
  if (!existsSync(ra)) return [];
  const actual = JSON.parse(readFileSync(ra, 'utf-8'));
  const data = JSON.parse(readFileSync(resolve(root, actual.carpeta, 'data.json'), 'utf-8'));
  const filas = filasNoModelables(data.diseases);
  if (!filas.length) return [];
  const m = data.meta;
  const cab = `Boletín Epidemiológico ${m.week} de ${m.year} del SINAVE`;
  const cards = [{
    id: 'no-modelable#resumen',
    source: 'Radar del boletín: categorías sin modelo validado', section: 'Por qué hay categorías sin modelo validado',
    title: 'Categorías del boletín sin modelo validado',
    text: `${filas.length} categorías del ${cab} no tienen modelo validado, pronóstico publicado ni control estacional en EpiForecast-MX, que publica ` +
      `${m.platform_published} padecimientos con pronóstico. ${POR_QUE_SIN_PRONOSTICO} Motivos: ` +
      Object.entries(GRUPOS_NO_MODELABLES).map(([g, info]) => {
        const fs = filas.filter((e) => e.no_modelable.grupo === g);
        return fs.length ? `${info.etiqueta.toLowerCase()} (${fs.length}: ${fs.map((e) => nombreVisible(e.id, e.name)).join(', ')}). ${info.explicacion}` : '';
      }).filter(Boolean).join(' '),
  }];
  for (const e of filas) {
    const g = GRUPOS_NO_MODELABLES[e.no_modelable.grupo];
    const anio = e.observed_week > m.week ? m.year - 1 : m.year;
    const nombre = nombreVisible(e.id, e.name);
    cards.push({
      id: `no-modelable#${e.id}`,
      source: 'Radar del boletín: categorías sin modelo validado', section: `${nombre} (${e.code})`,
      title: `${nombre}: sin modelo validado`,
      text: `${nombre} (CIE impreso ${e.code}; grupo del boletín: ${e.group}) es una categoría del ${cab} que EpiForecast-MX ` +
        `no modela: no tiene modelo validado, pronóstico publicado ni control estacional; el radar le muestra un pronóstico exploratorio, no validado. Motivo medido (${g.etiqueta.toLowerCase()}). ${e.reason} ` +
        `${e.guion?.semantica === 'no_publicado' ? '' : `${g.explicacion} `}` +
        `Cifras impresas en el boletín, nacional, hasta la semana ${e.observed_week} de ${anio}: casos de la semana, ` +
        `${celdaNoModelable(e.weekly, e, anio)}; acumulado ${m.year}, ${celdaNoModelable(e.cumulative, e, anio)}; acumulado ` +
        `comparable ${m.year - 1}, ${celdaNoModelable(e.previous, e, anio)}. Son casos notificados tal como los imprime el ` +
        'boletín.',
    });
  }
  return cards.map((c) => ({ ...c, url: `../no_modelables.html${c.id === 'no-modelable#resumen' ? '' : `#cat-${c.id.split('#')[1]}`}` }));
}

/**
 * Tarjetas en ESPAÑOL que resumen el paper MICAI (que está en inglés). Mejoran
 * el recall cross-lingüe: garantizan que preguntas conceptuales en español sobre
 * el artículo recuperen y citen la fuente correcta.
 */
function paperCardsES() {
  // The curated cards distinguish the accepted paper from the current talk/follow-up.
  // This is a required source: never silently fall back to the retired summaries.
  const path = resolve(KB_DIR, 'rag_sources/micai_updates.json');
  const cards = JSON.parse(readFileSync(path, 'utf-8'));
  if (!Array.isArray(cards) || !cards.length) throw new Error('MICAI current cards missing');
  return cards.map((c) => {
    if (![c.id, c.source, c.title, c.section, c.url, c.text].every(v => typeof v === 'string' && v.trim())) {
      throw new Error('Incomplete MICAI grounding card');
    }
    return c;
  });
}

/**
 * Construye TODOS los chunks del corpus (sin embeddings).
 *
 * `candidateRoot` (C7.3c) añade el corpus de los shards CANDIDATE de un staging. `publicationRoot`
 * (C7.6-ADAPTERS-A) hace lo mismo con un árbol ya INSTALADO por el installer, que es lo que
 * consumirá la promoción real. Sin ninguno de los dos argumentos el resultado es idéntico al de
 * siempre —byte a byte—, para que el índice publicado no derive por el hecho de que exista un
 * candidate en la máquina.
 *
 * `publicationMode` es OBLIGATORIO cuando se pasa `publicationRoot`, y no tiene default: un árbol
 * instalado contiene candidates, y decidir por omisión cuáles entran al índice es exactamente como
 * un candidate acaba respondiendo en producción (R96-P0-5).
 *
 *  - `staging`: entra todo lo que el catálogo declare, visible o no. Es inspección.
 *  - `public` : entra sólo `visible=true` + `mode=public` + lifecycle published + puntero
 *    coincidente en `publicationPointers`. Sin puntero para ese padecimiento, no entra.
 */
/**
 * Neutraliza la hora de generación de `validacion_semanal.html` SOLO para el corpus.
 *
 * Ese informe lleva al pie un sello "Generado: DD/MM/AAAA HH:MM hrs" que cambia en cada
 * corrida aunque los datos sean idénticos. Como el archivo alimenta el índice, esa hora
 * bastaba para invalidar el índice entero y obligar a reindexar sin que hubiera cambiado
 * un solo dato.
 *
 * La sustitución es deliberadamente estrecha: se aplica a un único documento y a un único
 * patrón. Una limpieza genérica de fechas borraría las que sí son contenido —semanas
 * epidemiológicas, cortes, periodos— y volvería el índice ciego justo a lo que se le
 * pregunta. El HTML que se publica no se toca: la hora sigue visible para quien lo lee.
 *
 * @param {string} html  contenido del informe
 * @returns {string}     el mismo contenido con la hora de generación neutralizada
 */
export function normalizaSelloDeGeneracion(html) {
  return html.replace(
    /Generado:\s*\d{1,2}\/\d{1,2}\/\d{4}\s+\d{1,2}:\d{2}\s*hrs/g,
    'Generado: (hora omitida del índice)',
  );
}

/** Documentos cuyo contenido semántico se normaliza antes de trocear. */
export const NORMALIZA_SELLO = new Set(['validacion_semanal.html']);

/**
 * Releases PUBLICADOS del sitio (C7.7): raíz, modo y punteros que leen el índice, su verificación y
 * el contrato de cifras. Sin `publication/pointers.json` no hay ninguno, y el corpus es el legacy.
 */
export function publishedOptions(root = ROOT_DIR) {
  const ruta = resolve(root, 'publication', 'pointers.json');
  if (!existsSync(ruta)) return {};
  const datos = JSON.parse(readFileSync(ruta, 'utf-8'));
  if (datos.schema !== 'publication_pointers.v1' || !datos.pointers || typeof datos.pointers !== 'object') {
    throw new CandidateError('publication/pointers.json: forma inválida');
  }
  if (!Object.keys(datos.pointers).length) return {};
  return { publicationRoot: root, publicationMode: RAG_MODE_PUBLIC, publicationPointers: { ...datos.pointers } };
}

export function buildChunks({
  candidateRoot = null,
  publicationRoot = null,
  publicationMode = null,
  publicationPointers = {},
  published = true,
} = {}) {
  // Por defecto el corpus PÚBLICO incluye los releases publicados con puntero activo: el índice,
  // su verificación y el contrato de cifras ven así el mismo conjunto, sin banderas que olvidar.
  if (published && !publicationRoot && !publicationMode) {
    ({ publicationRoot = null, publicationMode = null, publicationPointers = {} } = publishedOptions());
  }
  const chunks = [];
  const log = [];

  // 1. Paper MICAI
  const micaiPath = resolve(KB_DIR, 'rag_sources/micai.txt');
  if (existsSync(micaiPath)) {
    const txt = readFileSync(micaiPath, 'utf-8');
    const secs = paperToSections(txt, 'Paper MICAI 2026');
    const c = sectionsToChunks(secs, { id: 'micai', source: 'Paper MICAI 2026', url: MICAI_URL });
    // Attribute the submitted paper's protocol language; the companion records the current evidence.
    const context = 'Accepted manuscript as submitted. For current evaluation/provenance, use the MICAI 2026 companion: recorded forecasts are evaluated retrospectively; execution dates are not independently verified. Historical state DeepAR code scores training fit; a common validation protocol is unverified. Do not certify prospective validation or clinical utility from manuscript wording. ';
    for (const chunk of c) chunk.text = context + '\n\n' + chunk.text;

    chunks.push(...c); log.push(['MICAI', c.length]);
  }
  // Tarjetas en español del paper (recall cross-lingüe)
  const esCards = paperCardsES();
  chunks.push(...esCards); log.push(['MICAI (resumen ES)', esCards.length]);

  // 2. Notas / reportes HTML
  for (const note of HTML_NOTES) {
    const p = resolve(ROOT_DIR, note.file);
    if (!existsSync(p)) continue;
    const crudo = readFileSync(p, 'utf-8');
    // Solo para el corpus: el archivo publicado conserva su sello de generación.
    const html = NORMALIZA_SELLO.has(note.file) ? normalizaSelloDeGeneracion(crudo) : crudo;
    const secs = htmlToSections(html, htmlTitle(html, note.title));
    const c = sectionsToChunks(secs, { id: note.file.replace(/\.html$/, ''), source: note.title, url: `../${note.file}` });
    chunks.push(...c); log.push([note.file, c.length]);
  }

  // 3. Tarjetas estructuradas
  const kbPath = resolve(KB_DIR, 'knowledge.json');
  if (existsSync(kbPath)) {
    const kbObj = JSON.parse(readFileSync(kbPath, 'utf-8'));
    const cards = structuredCards(kbObj);
    chunks.push(...cards); log.push(['knowledge.json (tarjetas)', cards.length]);
    const dCards = dengueCards(kbObj);
    if (dCards.length) { chunks.push(...dCards); log.push(['Dengue (tarjetas)', dCards.length]); }
  }

  // 3b. Categorías del boletín sin modelo validado (foto vigente del radar).
  const nmCards = noModelablesCards();
  if (nmCards.length) { chunks.push(...nmCards); log.push(['Radar: categorías sin modelo validado', nmCards.length]); }

  // 4. Corpus CANDIDATE (staging). Sólo si se pide explícitamente.
  if (candidateRoot) {
    const c = candidateChunks(candidateRoot);
    if (c.length) { chunks.push(...c); log.push(['candidate (staging)', c.length]); }
  }
  if (publicationRoot) {
    const c = installedChunks(publicationRoot, publicationMode, publicationPointers);
    if (c.length) { chunks.push(...c); log.push([`release instalado (${publicationMode})`, c.length]); }
  } else if (publicationMode) {
    throw new CandidateError('publicationMode sin publicationRoot: no hay árbol que consumir');
  }

  return { chunks, log };
}

/**
 * Chunks de los releases INSTALADOS: se resuelven por el catálogo, no recorriendo directorios.
 *
 * Un árbol instalado declara qué hay y en qué estado; leerlo por catálogo evita que un directorio
 * huérfano se cuele en el índice sin que nadie lo haya declarado (C7.6-ADAPTERS-A). Y antes de leer
 * el corpus se verifica el release entero: un `.md` alterado no puede entrar al índice sólo porque
 * el catálogo lo nombre (R96-P0-4).
 */
const MOTOR_ES = {
  ets_add_damped_log1p: 'ETS amortiguado (log)',
  prophet_count_log1p: 'Prophet en conteos (log)',
  prophet_rate_log1p: 'Prophet en tasa (log)',
  ridge_harmonic_log1p: 'Ridge armónico (log)',
  seasonal_naive_lag52: 'naive estacional (lag 52)',
  seasonal_mean_3y: 'media estacional de 3 años',
  seasonal_median_3y: 'mediana estacional de 3 años',
  seasonal_mean_5y: 'media estacional de 5 años',
  seasonal_median_5y: 'mediana estacional de 5 años',
  seasonal_mean_2y: 'media estacional de 2 años',
  portfolio: 'portafolio (suma de las series estatales)',
};

const fmt = (n, d = 1) => (n === null || n === undefined ? 'sin dato' : Number(n).toLocaleString('es-MX', { maximumFractionDigits: d, minimumFractionDigits: d }));
const semana = ([a, s]) => `${a}-W${String(s).padStart(2, '0')}`;
// Semanas epidemiológicas MMWR del año: la semana 1 es la primera con al menos cuatro días de enero.
const inicioMmwr = (a) => {
  const d = new Date(Date.UTC(a, 0, 1));
  const dow = d.getUTCDay();
  return Date.UTC(a, 0, 1 + (dow <= 3 ? -dow : 7 - dow));
};
const semanasMmwr = (a) => Math.round((inicioMmwr(a + 1) - inicioMmwr(a)) / (7 * 864e5));
const semanaSiguiente = ([a, s], k) => {
  let anio = a;
  let sem = s + k;
  while (sem > semanasMmwr(anio)) { sem -= semanasMmwr(anio); anio += 1; }
  return [anio, sem];
};
const fechaLarga = (iso) => new Date(`${iso}T00:00:00Z`).toLocaleDateString('es-MX', { timeZone: 'UTC', day: 'numeric', month: 'long', year: 'numeric' });


/**
 * Veredicto prospectivo FAIL publicado (orden del autor, 9-dic-2026, «Publicar con FAIL», «si cambia las reglas»): la
 * validación prospectiva de cuatro semanas NO se superó frente al control estacional y el pronóstico se publica con esa
 * advertencia. Los criterios del gate no cambian.
 */
export function textoFail(v) {
  return `La validación prospectiva NO se superó: en las semanas reales posteriores a su emisión (${v.weeks_available} de ` +
    `${v.weeks_required}), el pronóstico no cumplió el criterio fijado frente al control estacional (veredicto FAIL). Se ` +
    'publica con esa advertencia; no debe presentarse como validado, como validación en curso ni como control. ';
}

/**
 * Tarjetas del release publicado a partir de su vista derivada (observado + desempeño fuera de
 * muestra). La vista se exige del MISMO release que el catálogo: una vista de otro release no entra.
 */
function vistaChunks(root, r) {
  const ruta = resolve(root, 'publication', r.disease_id, 'vista.json');
  // Sin vista sólo entra el corpus sellado del release; si existe, tiene que ser la de ESTE release.
  if (!existsSync(ruta)) return [];
  const v = JSON.parse(readFileSync(ruta, 'utf-8'));
  if (v.schema !== 'publication_view.v1' || v.release_id !== r.release_id || v.disease_id !== r.disease_id) {
    throw new CandidateError(`${r.disease_id}: la vista no corresponde al release ${r.release_id}`);
  }
  const url = `../${r.disease_id}.html`;
  const base = { source: `Release publicado ${r.release_id}`, section: r.disease_id, url };
  const nac = v.series['nacional|mx|general'];
  // La fecha de emisión acota la afirmación prospectiva: las semanas evaluadas son posteriores a lo
  // que se sabía al emitir, no necesariamente futuras en el calendario.
  const emitido = v.forecast_emitted_at
    ? `, emitido el ${new Date(v.forecast_emitted_at).toLocaleDateString('es-MX', { timeZone: 'America/Mexico_City', day: 'numeric', month: 'long', year: 'numeric' })}`
    : '';
  // El corte de datos (origen) no es la primera semana pronosticada: el horizonte empieza en la
  // semana siguiente (auditoría 9-nov-2026, R3). Se nombran ambos extremos con su fecha de inicio.
  const pron = nac.pronostico || [];
  const primera = semanaSiguiente(v.origin, 1);
  const ultima = semanaSiguiente(v.origin, v.horizon_weeks);
  const horizonte = pron.length
    ? ` Las ${v.horizon_weeks} semanas pronosticadas van de ${semana(primera)} (semana del ${fechaLarga(pron[0][0])}) ` +
      `a ${semana(ultima)} (semana del ${fechaLarga(pron.at(-1)[0])}); ${semana(v.origin)} es el corte de datos, ` +
      `no una semana pronosticada.`
    : '';
  // Cronología declarada en el catálogo: acota qué semanas del gate son prospectivas. Va en el
  // encabezado para que la lleve cada fragmento del release, no sólo el nacional.
  const nota = releaseDeId(r.disease_id)?.cronologia;
  const sinAlternativa = v.portafolio_igual_al_control === true;
  const cronologia = nota ? ` ${nota}` : '';
  const encabezado =
    `${v.nombre_completo || v.display_name}: pronóstico congelado con datos hasta ${semana(v.origin)}${emitido} ` +
    `(${v.horizon_weeks} semanas, sin reentrenar${nac.oos.semanas ? '; las semanas evaluadas se registraron después de la emisión' : ''}).${horizonte} ` +
    `${sinAlternativa ? globalThis.EPI_CATALOGO.ETIQUETA_SIN_ALTERNATIVA : v.publication_label}. Lo observado llega hasta la semana epidemiológica ${semana(v.observation_cutoff)}.${cronologia}`;
  // Lo publicado es el control: ni se valida contra sí mismo ni salió de la selección.
  const sinSexo = !Object.keys(v.series || {}).some((k) => k.endsWith('|hombres'));
  const caida = v.caida_al_control;
  const esControl = !!caida || sinAlternativa;
  const AMBITOS = {
    smape_bases: sinSexo ? 'las series por estado' : 'las series por estado y sexo',
    smape_all: 'el conjunto de las series publicadas',
    smape_nacional_general: 'el total nacional',
  };
  const fallas = (caida?.comprobaciones || []).filter((c) => !c.pasa)
    .map((c) => `${AMBITOS[c.ambito] || c.ambito} (sMAPE ${fmt(c.portafolio)} frente a ${fmt(c.control)} del control)`);
  const anioPrueba = String(caida?.fold || '').replace(/^test_/, '') || '2025';
  const control = caida
    ? `Es el control estacional, no validado: repite los casos de 52 semanas antes. El gate de aceptación de la prueba de ` +
      `${anioPrueba} rechazó el portafolio seleccionado porque ` +
      `${globalThis.EPI_CATALOGO.motivoRechazo((caida?.comprobaciones || []).filter((c) => !c.pasa).map((c) => ({ nombre: AMBITOS[c.ambito] || c.ambito, portafolio: c.portafolio, control: c.control })))}. ` +
      `No debe presentarse como validado ni como aceptado; no tiene validación prospectiva que superar. ` +
      `${errorDelControl(caida, anioPrueba, sinSexo, !!releaseDeId(r.disease_id)?.controlEstatalPocoInformativo)} `
    : (sinAlternativa ? `${globalThis.EPI_CATALOGO.textoSinAlternativa(r.disease_id, sinSexo)} `
      // Orden del autor (9-dic-2026, «Publicar con FAIL»): un FAIL se publica, pero el corpus dice que no superó su
      // validación prospectiva frente al control estacional; nunca «en curso», validado ni control.
      : (v.verdict === 'FAIL' ? textoFail(v) : ''));
  // Un pico aislado impreso en la fuente que el pronóstico repite se contextualiza (tercera
  // auditoría, A3): el dato y el release no se tocan, pero no debe leerse como señal predictiva.
  const picos = picosHeredados(v).map((p) => `Pico heredado de la fuente: ${textoPico(p)}`);
  const avisoPicos = picos.length ? `\n\n${picos.join('\n\n')}` : '';
  const chunks = [{
    ...base,
    id: `release:${r.disease_id}:${r.release_id}:nacional`,
    title: `${v.display_name} — ${nac.oos.semanas ? 'desempeño nacional fuera de muestra' : 'pronóstico nacional, sin semanas observadas aún'}`,
    text:
      `${encabezado}\n\nNacional (general): ` +
      (nac.oos.semanas
        // Un control conserva su explicación con semanas observadas: sigue sin ser validable.
        ? `${control}en ${nac.oos.semanas === 1 ? '1 semana ya observada' : `${nac.oos.semanas} semanas ya observadas`} tras el origen, sMAPE ${fmt(nac.oos.smape)} %, ` +
          `MAE ${fmt(nac.oos.mae, 0)} casos por semana y sesgo ${fmt(nac.oos.sesgo_pct)} % (observados ` +
          `${fmt(nac.oos.observado_total, 0)} frente a ${fmt(nac.oos.pronostico_total, 0)} pronosticados). `
        : control || `la validación prospectiva está en curso (${v.weeks_available} de ${v.weeks_required} semanas): aún no hay semanas observadas tras el origen y no existe desempeño fuera de muestra. `) +
      `Total pronosticado para las 52 semanas: ` +
      `${fmt(nac.pronostico_52_total, 0)} casos. ${v.models} modelos (${sinSexo ? 'uno por estado; el boletín no desglosa sexo' : 'uno por estado y sexo'}) y ` +
      `${v.products} productos derivados por suma. ${v.uncertainty_label}.${avisoPicos}`,
  }];
  const estados = Object.values(v.series)
    .filter((s) => s.nivel === 'estado' && s.sexo === 'general' && s.oos.smape !== null)
    .sort((a, b) => a.oos.smape - b.oos.smape);
  const filas = estados.map(
    (s) => `- ${s.nombre}: sMAPE ${fmt(s.oos.smape)} %, sesgo ${fmt(s.oos.sesgo_pct)} %, ` +
      `52 semanas ${fmt(s.pronostico_52_total, 0)} casos.`,
  );
  if (filas.length) {
    chunks.push({
      ...base,
      id: `release:${r.disease_id}:${r.release_id}:estados`,
      title: `${v.display_name} — desempeño por estado fuera de muestra`,
      text: `${encabezado}\n\n${control}Estados ordenados de menor a mayor sMAPE fuera de muestra:\n${filas.join('\n')}${avisoPicos}`,
    });
  } else {
    const previstos = Object.values(v.series)
      .filter((s) => s.nivel === 'estado' && s.sexo === 'general')
      .sort((a, b) => b.pronostico_52_total - a.pronostico_52_total)
      .map((s) => `- ${s.nombre}: ${fmt(s.pronostico_52_total, 0)} casos.`);
    chunks.push({
      ...base,
      id: `release:${r.disease_id}:${r.release_id}:estados`,
      title: `${v.display_name} — casos pronosticados por estado`,
      text: `${encabezado}\n\n${control}Casos pronosticados en 52 semanas por estado, de mayor a menor:\n${previstos.join('\n')}${avisoPicos}`,
    });
  }
  // Avisos de la fuente (alta20c): valores retirados o conservados y la nota medida de bajas del acumulado.
  const avisos = (globalThis.EPI_AVISOS_FUENTE || {})[r.disease_id];
  if (avisos) {
    chunks.push({
      ...base,
      id: `release:${r.disease_id}:${r.release_id}:avisos-fuente`,
      title: `${v.display_name} — avisos de la fuente (valores retirados o conservados y correcciones del acumulado)`,
      text: `${encabezado}\n\n${control}${[...avisos.avisos, avisos.nota].filter(Boolean).map((x) => `${x.titulo} ${x.texto}`).join('\n\n')}`,
    });
  }
  const motores = Object.entries(v.engines).map(([m, n]) => `${MOTOR_ES[m] || m}: ${n} series`);
  chunks.push({
    ...base,
    id: `release:${r.disease_id}:${r.release_id}:motores`,
    title: `${v.display_name} — motores del portafolio`,
    text: esControl
      ? `${encabezado}\n\n${control}Motor publicado: ${motores.join('; ')}.`
      : `${encabezado}\n\nMotores seleccionados por validación cruzada temporal rolling-origin ${seleccionDe(r.disease_id)}: ${motores.join('; ')}.`,
  });
  return chunks;
}

function installedChunks(publicationRoot, mode, pointers) {
  if (![RAG_MODE_STAGING, RAG_MODE_PUBLIC].includes(mode)) {
    throw new CandidateError(
      `publicationRoot exige un modo explícito (${RAG_MODE_STAGING}|${RAG_MODE_PUBLIC}), ` +
        `no ${JSON.stringify(mode)}`,
    );
  }
  const salida = [];
  const releases = readCatalog(publicationRoot)
    .releases.slice()
    .sort((a, b) => porBytes(`${a.disease_id}/${a.release_id}`, `${b.disease_id}/${b.release_id}`));

  for (const r of releases) {
    if (mode === RAG_MODE_PUBLIC) {
      const publico =
        r.visible === true &&
        r.mode === MODE_PUBLIC &&
        r.lifecycle === LIFECYCLE_PUBLISHED &&
        pointers[r.disease_id] === r.release_id;
      if (!publico) continue;
    }
    const identidad = { diseaseId: r.disease_id, releaseId: r.release_id };
    const { base } = readInstalledRelease(publicationRoot, identidad);
    const md = resolve(base, 'corpus', `${r.disease_id}.md`);
    const publico = r.visible === true && r.mode === MODE_PUBLIC;
    salida.push({
      id: `${publico ? 'release' : 'candidate'}:${r.disease_id}:${r.release_id}`,
      source: `${publico ? 'Release publicado' : 'Release candidate'} ${r.release_id}`,
      section: r.disease_id,
      title: r.disease_id,
      // Sin URL pública mientras no sea visible: un candidate no tiene página donde enlazarse.
      url: publico ? `../${r.disease_id}.html` : null,
      text: conEstadoVigente(readFileSync(md, 'utf-8'), r, publicationRoot, publico),
    });
    if (publico) salida.push(...vistaChunks(publicationRoot, r));
  }
  return salida;
}

/**
 * El corpus sellado se compiló con el estado de la publicación y el shard es inmutable; lo que dice
 * del avance prospectivo sale de la vista, o Gemini repetiría «0 de 4» con semanas ya observadas.
 */
export function conEstadoVigente(texto, r, root, publico) {
  const ruta = resolve(root, 'publication', r.disease_id, 'vista.json');
  if (!publico || !existsSync(ruta)) return texto;
  const v = JSON.parse(readFileSync(ruta, 'utf-8'));
  if (v.portafolio_igual_al_control === true) {
    // Control sin alternativa: ni la etiqueta sellada «en curso» ni el veredicto INCOMPLETE del gate se leen como validación.
    return alcanceAcotado(texto, r, root)
      .replaceAll(r.publication_label, globalThis.EPI_CATALOGO.ETIQUETA_SIN_ALTERNATIVA)
      .replace(
        /El veredicto del gate congelado es \S+ con \d+ de \d+ semanas objetivo observadas/,
        `Es un control estacional sin alternativa, no validado: el registro técnico lleva ${v.weeks_available} de ` +
          `${v.weeks_required} semanas objetivo observadas y, al completarlas, sólo puede dar CONTROL_ONLY`,
      );
  }
  return alcanceAcotado(texto, r, root)
    .replaceAll(r.publication_label, v.publication_label)
    .replace(
      /El veredicto del gate congelado es \S+ con \d+ de \d+ semanas objetivo observadas/,
      `El veredicto del gate congelado es ${v.verdict} con ${v.weeks_available} de ` +
        `${v.weeks_required} semanas objetivo observadas`,
    );
}

/**
 * El corpus sellado nombra el alcance con los códigos del shard: el de infecciones intestinales dice «A08», pero
 * A08.0 (rotavirus) es otro release publicado. Como `acotaCie` de rag.mjs, un código de tres caracteres del shard que
 * abarca el subcódigo de OTRO release del catálogo se escribe «A08 excepto A08.0». El shard no se toca.
 */
export function alcanceAcotado(texto, r, root) {
  if (!r.release_id) return texto;
  const kn = resolve(root, 'publication', r.disease_id, r.release_id, 'knowledge.json');
  if (!existsSync(kn)) return texto;
  const cie = (JSON.parse(readFileSync(kn, 'utf-8')).release || {}).cie_codes || [];
  const C = globalThis.EPI_CATALOGO;
  if (!C || !cie.length) return texto;
  const propio = String(releaseDeId(r.disease_id)?.cie || '');
  const ajenos = C.releases.filter((x) => x.id !== r.disease_id)
    .flatMap((x) => String(x.cie || '').match(/[A-Z]\d{2}\.\d/g) || []);
  const acotado = cie.map((c) => {
    if (!/^[A-Z]\d{2}$/.test(c)) return c;
    const sub = [...new Set(ajenos.filter((o) => o.startsWith(`${c}.`) && !propio.includes(o)))].sort();
    return sub.length ? `${c} excepto ${sub.join(', ')}` : c;
  });
  const antes = `(${cie.join(', ')})`, despues = `(${acotado.join(', ')})`;
  return antes === despues ? texto : texto.replaceAll(antes, despues);
}

/** Chunks de los shards candidate de un staging root: uno por archivo del corpus generado. */
function candidateChunks(stagingRoot) {
  const salida = [];
  for (const shard of findShards(stagingRoot)) {
    const dir = resolve(shard.root, 'epibot', 'corpus');
    if (!existsSync(dir)) continue;
    for (const archivo of readdirSync(dir).sort()) {
      if (!archivo.endsWith('.md')) continue;
      const texto = readFileSync(resolve(dir, archivo), 'utf-8');
      salida.push({
        id: `candidate:${shard.diseaseId}:${shard.releaseId}`,
        source: `Release candidate ${shard.releaseId}`,
        section: shard.diseaseId,
        title: shard.diseaseId,
        // Sin URL pública: un candidate no tiene página donde enlazarse.
        url: null,
        text: texto,
      });
    }
  }
  return salida;
}

/** Texto que se embebe por chunk (incluye fuente y sección como contexto). */
export function embedInput(c) {
  return `${c.source} — ${c.title}\n${c.text}`;
}

/** Hash estable del contenido de un chunk (para caché incremental). */
export function chunkHash(c) {
  return createHash('sha1').update(embedInput(c)).digest('hex');
}
