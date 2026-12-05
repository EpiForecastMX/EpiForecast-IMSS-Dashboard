#!/usr/bin/env node
// Escribe en creditos.html, entre sus marcadores, los créditos del proyecto desde assets/site/creditos.json (fuente
// única; mesa del 4-dic-2026). Determinista: sin reloj, sin red. Sin logos, sin `style=` ni `on*=`.
//
// Uso: node scripts/creditos.mjs [--root DIR] [--check]
//   --check no escribe; rc=1 si la página difiere de lo generado o el JSON no cumple el contrato.

import { readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

export const PAGINA = 'creditos.html';
export const FUENTE = 'assets/site/creditos.json';
export const FOTOS = 'assets/site/creditos';
export const SCHEMA = 'epiforecast.creditos.v1';
const INICIO = '<!-- creditos:start · generado por scripts/creditos.mjs desde assets/site/creditos.json; no editar a mano -->';
const FIN = '<!-- creditos:end -->';
const TIPOS = { sitio: 'Sitio web', linkedin: 'LinkedIn', orcid: 'ORCID' };
const URL_SEGURA = /^https:\/\/[A-Za-z0-9.-]+(?:\/[A-Za-z0-9_./%~-]*)?$/;
const ID = /^[a-z][a-z0-9_]*$/;
const NUM_INDAUTOR = /^\d{2}-\d{4}-\d{12}-\d{2}$/;

const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const fail = (msg) => { throw new Error(`[creditos] ${msg}`); };
const bil = (v, campo) => {
  if (typeof v === 'string' && v.trim()) return { es: v, en: v };
  if (v && typeof v.es === 'string' && v.es.trim() && typeof v.en === 'string' && v.en.trim()) return v;
  return fail(`${campo}: se espera texto o {es, en}`);
};

/** Valida el contrato de creditos.json y devuelve los datos normalizados. */
export function validaCreditos(c) {
  if (!c || c.schema !== SCHEMA) fail(`esquema inválido (se esperaba ${SCHEMA})`);
  bil(c.titulo, 'titulo'); bil(c.subtitulo, 'subtitulo'); bil(c.deslinde, 'deslinde');
  if (!Array.isArray(c.grupos) || !c.grupos.length) fail('sin grupos');
  const ids = new Set();
  for (const g of c.grupos) {
    if (!ID.test(g.id || '')) fail(`grupo con id inválido: ${g.id}`);
    bil(g.titulo, `grupo ${g.id}`);
    if (!Array.isArray(g.personas) || !g.personas.length) fail(`grupo ${g.id} vacío`);
    for (const p of g.personas) {
      if (!ID.test(p.id || '') || ids.has(p.id)) fail(`persona con id inválido o repetido: ${p.id}`);
      ids.add(p.id);
      if (typeof p.nombre !== 'string' || !p.nombre.trim()) fail(`${p.id}: sin nombre`);
      if (!['PhD', 'MSc'].includes(p.grado)) fail(`${p.id}: grado debe ser PhD o MSc`);
      bil(p.rol, `${p.id}.rol`); bil(p.afiliacion, `${p.id}.afiliacion`);
      if (p.foto !== p.id) fail(`${p.id}: la foto debe llamarse como el id`);
      if (!Array.isArray(p.enlaces) || !p.enlaces.length) fail(`${p.id}: sin enlaces`);
      for (const e of p.enlaces) {
        if (!TIPOS[e.tipo]) fail(`${p.id}: tipo de enlace desconocido ${e.tipo}`);
        if (!URL_SEGURA.test(e.url)) fail(`${p.id}: URL no segura o sin codificar ${e.url}`);
        if (e.tipo === 'orcid' && !/^https:\/\/orcid\.org\/\d{4}-\d{4}-\d{4}-\d{3}[\dX]$/.test(e.url)) fail(`${p.id}: ORCID mal formado`);
      }
    }
  }
  if (c.registro !== undefined) validaRegistro(c.registro);
  return c;
}

/** Registro de la obra ante el INDAUTOR (opcional; certificado del 6-nov-2026). */
function validaRegistro(r) {
  bil(r.autoridad, 'registro.autoridad'); bil(r.fecha, 'registro.fecha'); bil(r.rama, 'registro.rama');
  if (!NUM_INDAUTOR.test(r.numero || '')) fail(`registro.numero mal formado: ${r.numero}`);
  if (typeof r.obra !== 'string' || !r.obra.trim()) fail('registro.obra: falta el título de la obra');
  if (!Array.isArray(r.autores) || !r.autores.length || r.autores.some((a) => typeof a !== 'string' || !a.trim())) {
    fail('registro.autores: se espera una lista de nombres');
  }
}

function registro(r) {
  const aut = bil(r.autoridad), fecha = bil(r.fecha), rama = bil(r.rama);
  return [
    '<section class="cr-grupo cr-registro" id="registro" aria-labelledby="titulo-registro">',
    `<h2 id="titulo-registro">Registro de la obra <span class="cr-grupo-en" lang="en">Copyright registration</span></h2>`,
    `<p class="cr-registro-texto">EpiForecast-MX está inscrito en el Registro Público del Derecho de Autor del ${esc(aut.es)}.</p>`,
    '<dl class="cr-registro-datos">',
    `<dt>Título de la obra</dt><dd>${esc(r.obra)}</dd>`,
    `<dt>Número de registro</dt><dd>${esc(r.numero)}</dd>`,
    `<dt>Fecha</dt><dd>${esc(fecha.es)}</dd>`,
    `<dt>Rama</dt><dd>${esc(rama.es)}</dd>`,
    `<dt>Autores y titulares</dt><dd>${r.autores.map(esc).join(', ')}</dd>`,
    '</dl>',
    `<p class="cr-registro-en" lang="en">Registered with the ${esc(aut.en)} as the work “<span lang="es">${esc(r.obra)}</span>” under No. ${esc(r.numero)} (${esc(rama.en)}), ${esc(fecha.en)}.</p>`,
    '</section>',
  ].join('\n');
}

function enlace(p, e) {
  const visible = e.tipo === 'orcid' ? `ORCID ${e.url.slice('https://orcid.org/'.length)}` : TIPOS[e.tipo];
  return `<li><a href="${esc(e.url)}" rel="noopener" target="_blank">${esc(visible)}<span class="visually-hidden"> de ${esc(p.nombre)}</span> <span aria-hidden="true">↗</span></a></li>`;
}

function persona(p) {
  const rol = bil(p.rol), afil = bil(p.afiliacion);
  const enIgual = rol.en === rol.es;
  return [
    `<li class="cr-persona" id="${p.id}">`,
    `<picture><source type="image/webp" srcset="${FOTOS}/${p.foto}.webp"><img class="cr-foto" src="${FOTOS}/${p.foto}.jpg" width="160" height="160" alt="" decoding="async" loading="lazy"></picture>`,
    '<div class="cr-texto">',
    `<h3 class="cr-nombre">${esc(p.nombre)}<span class="cr-grado">, ${esc(p.grado)}</span></h3>`,
    `<p class="cr-rol">${esc(rol.es)}</p>`,
    enIgual ? '' : `<p class="cr-rol-en" lang="en">${esc(rol.en)}</p>`,
    `<p class="cr-afil"><span class="cr-etiqueta">Afiliación</span> ${esc(afil.es)}${afil.en !== afil.es ? ` <span class="cr-afil-en" lang="en">(${esc(afil.en)})</span>` : ''}</p>`,
    `<ul class="cr-enlaces">${p.enlaces.map((e) => enlace(p, e)).join('')}</ul>`,
    '</div>',
    '</li>',
  ].filter(Boolean).join('\n');
}

/** Bloque HTML generado (entre marcadores, ambos incluidos). */
export function bloqueCreditos(c) {
  validaCreditos(c);
  const d = bil(c.deslinde);
  const out = [INICIO,
    `<p class="cr-deslinde">${esc(d.es)}</p>`,
    `<p class="cr-deslinde cr-deslinde-en" lang="en">${esc(d.en)}</p>`];
  for (const g of c.grupos) {
    const t = bil(g.titulo);
    out.push(`<section class="cr-grupo" id="grupo-${g.id}" aria-labelledby="titulo-${g.id}">`,
      `<h2 id="titulo-${g.id}">${esc(t.es)} <span class="cr-grupo-en" lang="en">${esc(t.en)}</span></h2>`,
      '<ul class="cr-lista">', ...g.personas.map(persona), '</ul>', '</section>');
  }
  if (c.registro) out.push(registro(c.registro));
  out.push(FIN);
  return out.join('\n');
}

/** Sustituye el bloque entre marcadores (una sola pareja; falla cerrado). */
export function estampa(html, bloque) {
  const i = html.indexOf(INICIO), j = html.indexOf(FIN);
  if (i < 0 || j < 0 || j < i || html.indexOf(INICIO, i + 1) >= 0 || html.indexOf(FIN, j + 1) >= 0) {
    fail(`${PAGINA}: marcadores ausentes o repetidos`);
  }
  return html.slice(0, i) + bloque + html.slice(j + FIN.length);
}

export function main(argv = process.argv.slice(2)) {
  const ri = argv.indexOf('--root');
  const root = resolve(ri >= 0 ? argv[ri + 1] : '.');
  const check = argv.includes('--check');
  const datos = JSON.parse(readFileSync(resolve(root, FUENTE), 'utf8'));
  const actual = readFileSync(resolve(root, PAGINA), 'utf8');
  const nuevo = estampa(actual, bloqueCreditos(datos));
  if (check) {
    if (nuevo !== actual) { console.error(`[creditos] ${PAGINA} difiere de ${FUENTE}: corre node scripts/creditos.mjs`); return 1; }
    console.log(`[creditos] ${PAGINA} al día`);
    return 0;
  }
  if (nuevo !== actual) writeFileSync(resolve(root, PAGINA), nuevo);
  console.log(`[creditos] ${PAGINA} ${nuevo !== actual ? 'actualizado' : 'sin cambios'}`);
  return 0;
}

if (import.meta.url === pathToFileURL(process.argv[1] || '').href) process.exit(main());
