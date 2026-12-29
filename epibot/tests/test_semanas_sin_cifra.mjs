/**
 * Semanas sin cifra guardadas por fecha (29-dic-2026): simula boletines posteriores al 50 sobre la vista real de VIH y comprueba
 * que el cero de la semana 50 no vuelve a las cuentas del EpiBot cuando la cifra regresa o cambia el año.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const raiz = new URL('../../', import.meta.url);
const lee = (r) => JSON.parse(readFileSync(new URL(r, raiz), 'utf-8'));
const { semanaEpi, indicadores } = await import('../js/resumen_llano.js?v=15');
const { avisoSemana, vistaConCifra } = await import('../js/sin_cifra.js?v=2');
const mas7 = (ds) => new Date(Date.parse(`${ds}T00:00:00Z`) + 7 * 864e5).toISOString().slice(0, 10);

/** La vista de VIH cortada en la semana 49 de 2026 y seguida por los valores nacionales dados (se reparten iguales a cada serie). */
function simulada(valores) {
  const v = lee('publication/vih_b20/vista.json');
  let fin;
  for (const x of Object.values(v.series)) {
    x.observado = x.observado.filter(([ds]) => { const [a, w] = semanaEpi(ds); return a < 2026 || w <= 49; });
    for (const y of valores) x.observado.push([mas7(x.observado.at(-1)[0]), y]);
    fin = x.observado.at(-1)[0];
  }
  return { ...v, observation_cutoff_ds: fin, observation_cutoff: semanaEpi(fin) };
}
const nac = (v) => v.series['nacional|mx|general'];

test('la cifra vuelve en la semana 51: el hueco de la 50 no cuenta como cero', () => {
  const v = simulada([0, 400]);
  const r = vistaConCifra(v, { vih_b20: ['2026-50'] });
  assert.deepEqual(r.observation_cutoff, [2026, 51]);
  assert.equal(nac(r).oos.semanas, 6, 'semanas 45 a 49 y 51');
  const i = indicadores(r, nac(r));
  assert.deepEqual(i.semanas4.map(([, w]) => w), [47, 48, 49, 51]);
  assert.equal(i.O4, 329 + 284 + 338 + 400);
  // El año anterior se compara con las mismas semanas: sin la 50.
  const w50 = nac(v).observado.find(([ds]) => semanaEpi(ds).join('-') === '2025-50')[1];
  const con = indicadores(v, nac(v));
  assert.ok(w50 > 0);
  assert.equal(con.ytdPrevio - i.ytdPrevio, w50);
  assert.equal(i.ytd, con.ytd);
  const a = avisoSemana(r);
  assert.equal(a.titulo, 'Una semana sin cifra.');
  assert.equal(a.reciente, true);
  assert.match(a.texto, /^En la semana 50 este cuadro imprimió guion/);
});

test('el hueco antiguo pasa a la ficha plegada', () => {
  assert.equal(avisoSemana(vistaConCifra(simulada([0, ...Array(9).fill(300)]), { vih_b20: ['2026-50'] })).reciente, false);
});

test('en 2027 las semanas guardadas de 2026 siguen fuera, también en la comparación del año anterior', () => {
  const v = simulada([0, 0, 0, 0, 0, 90]);
  const g = { vih_b20: ['2026-50', '2026-51', '2026-52', '2027-01', '2027-02'] };
  const r = vistaConCifra(v, g);
  assert.deepEqual(r.observation_cutoff, [2027, 3]);
  const i = indicadores(r, nac(r));
  assert.equal(i.ytd, 90);
  assert.equal(i.ytdPrevio, nac(v).observado.find(([ds]) => semanaEpi(ds).join('-') === '2026-3')[1], 'sólo la semana 3');
  assert.equal(i.O4, 329 * 0 + 284 + 338 + 90 + 329);
});

test('con el paro abierto en 2027, el año 2026 se compara completo hasta la semana 49', () => {
  const g = { vih_b20: ['2026-50', '2026-51', '2026-52', '2027-01', '2027-02'] };
  const r = vistaConCifra(simulada([0, 0, 0, 0, 0]), g);
  const i = indicadores(r, nac(r));
  assert.equal(i.conHueco, false);
  assert.equal(i.ytdPrevio, indicadores(vistaConCifra(simulada([0]), g), nac(vistaConCifra(simulada([0]), g))).ytdPrevio);
  assert.match(avisoSemana(r).texto, /^En las semanas 50, 51 y 52 de 2026, y 1 y 2 de 2027 este cuadro imprime guion, .* semana 49 de 2026/);
});

test('una semana corregida después por la fuente vuelve a contar', () => {
  const v = simulada([310, 400]);
  assert.equal(vistaConCifra(v, { vih_b20: ['2026-50'] }), v);
});

test('el EpiBot, con la cifra de vuelta, lo dice y no afirma «0 casos» de la semana 50', async () => {
  const K = lee('epibot/knowledge.json');
  globalThis.fetch = async (u) => ({ ok: true, json: async () => {
    const m = String(u).match(/publication\/([a-z0-9_]+)\/vista\.json/);
    return structuredClone(!m ? K : m[1] === 'vih_b20' ? simulada([0, 400]) : lee(`publication/${m[1]}/vista.json`));
  } });
  const kb = await import('../js/kb.js');
  await kb.loadKnowledge();
  globalThis.EPI_SIN_CIFRA = { vih_b20: ['2026-50'] };
  const pregunta = async (q) => { kb._resetContext(); return String((await kb.answerWithTrace(q)).response).split('<!--DETALLE-->')[0]; };
  const a = await pregunta('casos de VIH');
  assert.match(a, /\*\*Una semana sin cifra\.\*\*/);
  assert.match(a, /en las mismas semanas con cifra de 2025/);
  const b = await pregunta('¿cuántos casos de VIH hubo en la semana 50 de 2026?');
  assert.match(b, /imprimió guion/);
  assert.doesNotMatch(b, /\*\*0 casos\*\*/);
});
