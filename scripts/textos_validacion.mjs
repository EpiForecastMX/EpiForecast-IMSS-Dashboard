// Pone al día el texto fijo «validación prospectiva en curso» de las fichas y de las tarjetas de la portada cuando la
// vista publicada ya trae un veredicto (PASS o FAIL). Un veredicto completo no vuelve atrás, así que sólo se escribe
// en ese sentido; los INCOMPLETE y los controles no se tocan.
//
// Uso: node scripts/textos_validacion.mjs [--write]   (sin --write sólo comprueba: rc 1 si algo quedó atrasado)
import { existsSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const raiz = resolve(dirname(fileURLToPath(import.meta.url)), '..');

/** Reescribe el texto de un padecimiento según su veredicto; devuelve el mismo texto si no hay nada que cambiar. */
export function textoConVeredicto(texto, vista) {
  const { verdict, weeks_available: wa, weeks_required: wr } = vista;
  // Con las semanas completas, los boletines que las traerían ya llegaron (también en los controles).
  if (verdict !== 'INCOMPLETE' && wa >= wr) {
    texto = texto.replaceAll('de 2026) llegan con los boletines', 'de 2026) llegaron con los boletines')
      .replaceAll('Esas semanas llegan con los boletines', 'Esas semanas llegaron con los boletines')
      .replaceAll('Cada boletín añadirá su error observado', 'Cada boletín añade su error observado')
      .replaceAll('con dato observado, así que estará vacío hasta que lleguen.', 'con dato observado.')
      .replaceAll('franja sombreada marcará', 'franja sombreada marca')
      .replaceAll('; ahí se medirá el desempeño fuera de muestra.', '; ahí se mide el desempeño fuera de muestra.')
      .replaceAll('que traerán esas semanas, aún no existían', 'que trajeron esas semanas, aún no existían');
  }
  if (verdict !== 'PASS' && verdict !== 'FAIL') return texto;
  const ok = verdict === 'PASS';
  const n = `${wa} de ${wr} semanas`;
  return texto
    .replaceAll('Hasta completarlas no se afirma que haya superado la validación.', `Con las semanas completas, ${ok ? 'superó' : 'no superó'} la validación.`)
    .replaceAll('su validación prospectiva está en curso.', `su validación prospectiva ${ok ? 'se superó' : 'no se superó'} (${n}).`)
    .replaceAll('Validación prospectiva en curso.', `Validación prospectiva ${ok ? 'superada' : 'NO superada'} (${n}).`)
    .replaceAll('Validación prospectiva en curso, sin intervalos', `Validación prospectiva ${ok ? 'superada' : 'NO superada (se publica con esa advertencia)'}, sin intervalos`)
    .replaceAll('ése se medirá con las semanas posteriores al origen.',
      `ése ya se midió con las semanas posteriores al origen y ${ok ? '' : 'no '}superó la validación prospectiva (${n}, veredicto ${verdict}).`);
}

/** Aplica la regla a cada tarjeta de la portada con la vista de su propio padecimiento. */
export function portadaConVeredictos(html, vistaDe) {
  return html.replace(/<article class="condition-card" data-p="([^"]+)"[\s\S]*?<\/article>/g, (tarjeta, id) => {
    const v = vistaDe(id);
    return v ? textoConVeredicto(tarjeta, v) : tarjeta;
  });
}

export function cambios() {
  const vistaDe = (id) => {
    const f = resolve(raiz, 'publication', id, 'vista.json');
    return existsSync(f) ? JSON.parse(readFileSync(f, 'utf8')) : null;
  };
  const salida = [];
  const compara = (archivo, nuevo) => {
    const antes = readFileSync(resolve(raiz, archivo), 'utf8');
    const despues = nuevo(antes);
    if (despues !== antes) salida.push([archivo, despues]);
  };
  compara('index.html', (h) => portadaConVeredictos(h, vistaDe));
  for (const id of readdirSync(resolve(raiz, 'publication'))) {
    const v = vistaDe(id);
    if (v && existsSync(resolve(raiz, `${id}.html`))) compara(`${id}.html`, (h) => textoConVeredicto(h, v));
  }
  return salida;
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const lista = cambios();
  const escribe = process.argv.includes('--write');
  if (escribe) for (const [archivo, html] of lista) writeFileSync(resolve(raiz, archivo), html);
  console.log(`${lista.length} páginas ${escribe ? 'actualizadas' : 'atrasadas'}${lista.length ? `: ${lista.map(([a]) => a).join(', ')}` : ''}`);
  process.exitCode = !escribe && lista.length ? 1 : 0;
}
