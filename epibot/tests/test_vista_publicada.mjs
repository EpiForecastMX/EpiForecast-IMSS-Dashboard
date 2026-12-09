/**
 * test_vista_publicada.mjs — Un FAIL sólo se instala con su etiqueta fiel y el corpus sellado no se queda en 0/4.
 *
 * Orden del autor (9-dic-2026, «Publicar con FAIL»): los cuatro veredictos son publicables; un FAIL exige 4/4 y la
 * etiqueta «Validación prospectiva NO superada».
 *
 * Uso:  node --test tests/test_vista_publicada.mjs
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';

import { CandidateError, VERDICTS, VERDICTS_PUBLICABLES } from '../scripts/lib/candidate.mjs';
import { conEstadoVigente } from '../scripts/lib/corpus.mjs';
import { problemasDeVistaPublicada } from '../scripts/lib/cifras_contrato.mjs';
import { installPublication } from '../scripts/install_publication.mjs';

const CONGELADA = 'Validación prospectiva en curso (0/4 semanas) · pronóstico puntual sin intervalos';
const VIGENTE = 'Validación prospectiva en curso (1/4 semanas) · pronóstico puntual sin intervalos';
const SELLADO =
  `IMPORTANTE — validación prospectiva: ${CONGELADA}. El veredicto del gate congelado es ` +
  'INCOMPLETE con 0 de 4 semanas objetivo observadas (gate abc).';

function temporal(t) {
  const raiz = mkdtempSync(join(tmpdir(), 'vista-'));
  t.after(() => rmSync(raiz, { recursive: true, force: true }));
  return raiz;
}

function vista(raiz, datos) {
  mkdirSync(join(raiz, 'publication', 'x'), { recursive: true });
  writeFileSync(join(raiz, 'publication', 'x', 'vista.json'), JSON.stringify(datos));
}

test('los cuatro veredictos son publicables, FAIL incluido, igual que en el backend', () => {
  assert.deepEqual(VERDICTS.filter((v) => !VERDICTS_PUBLICABLES.includes(v)), []);
  assert.ok(VERDICTS_PUBLICABLES.includes('FAIL'));
});

test('el corpus sellado toma el avance de la vista', (t) => {
  const raiz = temporal(t);
  vista(raiz, { publication_label: VIGENTE, verdict: 'INCOMPLETE', weeks_available: 1, weeks_required: 4 });
  const texto = conEstadoVigente(SELLADO, { disease_id: 'x', publication_label: CONGELADA }, raiz, true);
  assert.match(texto, /en curso \(1\/4 semanas\)/);
  assert.match(texto, /es INCOMPLETE con 1 de 4 semanas objetivo observadas \(gate abc\)/);
  assert.doesNotMatch(texto, /0\/4|0 de 4/);
});

test('sin vista, o sin publicar, el texto sellado no cambia', (t) => {
  const raiz = temporal(t);
  const r = { disease_id: 'x', publication_label: CONGELADA };
  assert.equal(conEstadoVigente(SELLADO, r, raiz, true), SELLADO);
  vista(raiz, { publication_label: VIGENTE, verdict: 'INCOMPLETE', weeks_available: 1, weeks_required: 4 });
  assert.equal(conEstadoVigente(SELLADO, r, raiz, false), SELLADO);
});

function candidato(raiz, datos) {
  const shard = join(raiz, 'shard');
  mkdirSync(shard);
  writeFileSync(join(shard, 'shard_manifest.json'), JSON.stringify({ files: {} }));
  const pointer = join(raiz, 'puntero.json');
  writeFileSync(pointer, JSON.stringify({ schema: 'public_release_pointer.v1', active: true, disease_id: 'x', release_id: 'r' }));
  const rutaVista = join(raiz, 'v.json');
  writeFileSync(rutaVista, JSON.stringify({
    schema: 'publication_view.v1', disease_id: 'x', release_id: 'r', shard_manifest_files: {}, ...datos,
  }));
  return { shard, pointer, vista: rutaVista, root: raiz };
}

test('el instalador rechaza un FAIL con etiqueta de superada antes de escribir nada', (t) => {
  const raiz = temporal(t);
  const c = candidato(raiz, {
    verdict: 'FAIL', weeks_available: 4, weeks_required: 4,
    publication_label: 'Validación prospectiva superada (4/4 semanas)',
  });
  assert.throws(
    () => installPublication(c),
    (e) => e instanceof CandidateError && /no coincide con «Validación prospectiva NO superada \(4\/4 semanas\)»/.test(e.message),
  );
  assert.equal(existsSync(join(raiz, 'publication')), false);
});

test('el instalador rechaza un FAIL sin las semanas completas', (t) => {
  const raiz = temporal(t);
  const c = candidato(raiz, {
    verdict: 'FAIL', weeks_available: 3, weeks_required: 4,
    publication_label: 'Validación prospectiva NO superada (3/4 semanas)',
  });
  assert.throws(() => installPublication(c), (e) => e instanceof CandidateError && /semanas completas/.test(e.message));
});

test('la comprobación de vista acepta un FAIL 4/4 con «Validación prospectiva NO superada»', () => {
  const v = {
    verdict: 'FAIL', weeks_available: 4, weeks_required: 4,
    publication_label: 'Validación prospectiva NO superada (4/4 semanas) · pronóstico puntual sin intervalos',
  };
  assert.deepEqual(problemasDeVistaPublicada('vista', v), []);
});
