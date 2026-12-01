/**
 * Mide el banco de voz contra el EpiBot real (mesa de voz, F2).
 *
 * Por cada frase: la respuesta a la frase limpia es la referencia. Una variante dictada acierta la intención si, tras la
 * corrección de voz (si se pasa una), el EpiBot da exactamente la misma respuesta (mismo padecimiento, estado, sexo y
 * periodo). Una frase de crisis acierta si su respuesta es la de crisis. Uso:
 *   node tests/voz_banco/mide.mjs [--sin-correccion] [--parte desarrollo|prueba] [--fallos]
 */
import { readFileSync, existsSync } from 'node:fs';
import { construyeBanco } from './banco.mjs';
import { variantes } from './errores.mjs';

const raiz = new URL('../../../', import.meta.url);

let kb = null;
async function cargaKB() {
  if (kb) return kb;
  globalThis.window ||= {};
  const conocimiento = readFileSync(new URL('epibot/knowledge.json', raiz), 'utf8');
  globalThis.fetch = async (u) => {
    const s = String(u?.url ?? u);
    const m = s.match(/(publication\/[a-z0-9_]+\/vista\.json|assets\/boletin\/[^?]+\.json)/);
    const local = s.match(/(knowledge|zoom_series|resumen_padecimientos|comparacion_rondas)\.json/);
    if (local?.[1] === 'knowledge') return { ok: true, json: async () => JSON.parse(conocimiento) };
    const rel = m ? m[1] : (local ? `epibot/${local[1]}.json` : null);
    if (!rel || !existsSync(new URL(rel, raiz))) return { ok: false, json: async () => null };
    return { ok: true, json: async () => JSON.parse(readFileSync(new URL(rel, raiz), 'utf-8')) };
  };
  const mod = await import('../../js/kb.js');
  const { RELEASES } = await import('../../js/release_config.js');
  await mod.loadKnowledge();
  kb = { ...mod, RELEASES };
  return kb;
}

/** La nota «_Entendí «X»._» que antepone el corrector no cambia la intención. */
const sinNota = (t) => String(t || '').replace(/^_Entendí [^\n]*_\s*\n+/, '');
const esCrisis = (r) => /^answerCrisis/.test(r?.handler || '') && /800 911 2000/.test(r?.response || '');
/** Respuestas que no son una intención resuelta: no sirven de referencia. */
const NO_RESUELTA = /No entendí bien tu mensaje|prefiero no adivinar|No reconozco|no tengo datos de ese/i;

async function responde(texto) {
  kb._resetContext?.();
  const azar = Math.random;
  Math.random = () => 0.42;
  try { return await kb.answerWithTrace(texto); } catch (_) { return null; } finally { Math.random = azar; }
}

/**
 * @param {{ corrige?: (t: string) => string, parte?: string }} opciones
 * @returns {Promise<{ frases, descartadas, intentos, aciertos, crisis, crisisAciertos, porVariante, fallos }>}
 */
export async function mide({ corrige = null, parte = null } = {}) {
  await cargaKB();
  const banco = construyeBanco(kb.RELEASES).filter((f) => !parte || f.parte === parte);
  const res = { porParte: {}, frases: 0, descartadas: [], intentos: 0, aciertos: 0, crisis: 0, crisisAciertos: 0, porVariante: {}, fallos: [] };
  for (const f of banco) {
    const ref = await responde(f.texto);
    if (f.tipo === 'crisis') {
      if (!esCrisis(ref)) { res.descartadas.push(`${f.id}: «${f.texto}» no da crisis ni limpia`); continue; }
    } else if (!ref?.response || NO_RESUELTA.test(ref.response)) { res.descartadas.push(`${f.id}: «${f.texto}»`); continue; }
    res.frases += 1;
    for (const v of variantes(f)) {
      const texto = corrige ? corrige(v.texto) : v.texto;
      const r = await responde(texto);
      const ok = f.tipo === 'crisis' ? esCrisis(r) : sinNota(r?.response) === sinNota(ref.response);
      const pv = (res.porVariante[v.variante] ||= { n: 0, ok: 0 });
      pv.n += 1;
      if (ok) pv.ok += 1;
      const pp = (res.porParte[f.parte] ||= { intentos: 0, aciertos: 0, crisis: 0, crisisAciertos: 0 });
      if (f.tipo === 'crisis') { pp.crisis += 1; if (ok) pp.crisisAciertos += 1; } else { pp.intentos += 1; if (ok) pp.aciertos += 1; }
      if (f.tipo === 'crisis') { res.crisis += 1; if (ok) res.crisisAciertos += 1; } else { res.intentos += 1; if (ok) res.aciertos += 1; }
      if (!ok) res.fallos.push({ id: f.id, tipo: f.tipo, variante: v.variante, dictado: v.texto, corregido: texto, limpio: f.texto });
    }
  }
  return res;
}

export function resumen(r) {
  const pct = (a, b) => (b ? `${(100 * a / b).toFixed(1)} %` : 'n/d');
  const lineas = [`frases: ${r.frases} (descartadas: ${r.descartadas.length})`,
    `intención: ${r.aciertos}/${r.intentos} = ${pct(r.aciertos, r.intentos)}`,
    `crisis: ${r.crisisAciertos}/${r.crisis} = ${pct(r.crisisAciertos, r.crisis)}`];
  for (const [v, x] of Object.entries(r.porVariante)) lineas.push(`  ${v}: ${x.ok}/${x.n} = ${pct(x.ok, x.n)}`);
  return lineas.join('\n');
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const args = process.argv.slice(2);
  const parte = args.includes('--parte') ? args[args.indexOf('--parte') + 1] : null;
  let corrige = null;
  if (!args.includes('--sin-correccion')) {
    const { corrigeDictado } = await import('../../js/voz_correccion.js');
    corrige = (t) => corrigeDictado(t).texto;
  }
  const r = await mide({ corrige, parte });
  console.log(resumen(r));
  if (args.includes('--descartadas')) console.log(r.descartadas.join('\n'));
  if (args.includes('--fallos')) for (const f of r.fallos) console.log(`${f.tipo}\t${f.variante}\t${f.dictado}\t=> ${f.corregido}`);
}
