import test from 'node:test';
import assert from 'node:assert/strict';
import { cambios, portadaConVeredictos, textoConVeredicto } from '../scripts/textos_validacion.mjs';

const V = (verdict, n = 4) => ({ verdict, weeks_available: n, weeks_required: 4 });

test('un veredicto completo sustituye «en curso»; INCOMPLETE y control no cambian', () => {
  const t = 'su validación prospectiva está en curso. Validación prospectiva en curso, sin intervalos';
  assert.equal(textoConVeredicto(t, V('INCOMPLETE', 2)), t);
  assert.equal(textoConVeredicto(t, V('CONTROL_ONLY')), t);
  assert.equal(textoConVeredicto(t, V('FAIL')),
    'su validación prospectiva no se superó (4 de 4 semanas). Validación prospectiva NO superada (se publica con esa advertencia), sin intervalos');
  assert.equal(textoConVeredicto(t, V('PASS')),
    'su validación prospectiva se superó (4 de 4 semanas). Validación prospectiva superada, sin intervalos');
  assert.doesNotMatch(textoConVeredicto('ése se medirá con las semanas posteriores al origen.', V('FAIL')), /se medirá/);
});

test('cada tarjeta de la portada usa la vista de su propio padecimiento', () => {
  const t = (id) => `<article class="condition-card" data-p="${id}"><p>Validación prospectiva en curso.</p></article>`;
  const h = portadaConVeredictos(t('a') + t('b'), (id) => (id === 'a' ? V('FAIL') : V('PASS')));
  assert.equal(h.match(/NO superada \(4 de 4 semanas\)/g).length, 1);
  assert.equal(h.match(/prospectiva superada \(4 de 4 semanas\)/g).length, 1);
});

test('ninguna ficha ni tarjeta publicada dice «en curso» con un veredicto ya completo', () => {
  assert.deepEqual(cambios().map(([a]) => a), []);
});
