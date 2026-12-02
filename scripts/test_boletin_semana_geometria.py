"""Geometría de los cuadros estatales del radar con páginas sintéticas (sin PDF).

Reproduce dos fallas del boletín 46 de 2026 con palabras colocadas a mano:

1. Cifras de siete dígitos con separador de miles por espacio («1 139 688»): el «1» inicial
   quedaba más cerca del borde derecho de la columna vecina y se sumaba a M (pág. 22, IRA).
2. Encabezado desplazado hacia abajo (pág. 71, CUADRO 17.1): los rótulos «CIE-10ª REV.»
   salían de la ventana fija de y y el cuadro se rechazaba por «CIE 1, Sem. 3».

Ejecutar desde la raíz del sitio:  python3 -m unittest discover -s scripts -p 'test_boletin*.py'
"""
from __future__ import annotations

import sys
import unittest
import xml.etree.ElementTree as E
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import boletin_semana_extrae as extrae  # noqa: E402

XHTML = 'http://www.w3.org/1999/xhtml'
DIGITO, ESPACIO, ALTO = 3.7, 1.7, 8.0
# Bordes derechos de las columnas Sem., H, M y Acum. 2025 (como en la pág. 22 del boletín 46).
BORDES = (170.0, 217.5, 259.6, 307.4)
CDMX = (29501, 479981, 632390, 1139688)
COMUN = (10, 100, 200, 300)
ENTIDADES = [f'Entidad {k:02d}' for k in range(1, 32)]
ENTIDADES.insert(8, 'Ciudad de México')


def _grupos(n: int) -> list:
    """«1139688» → ['1', '139', '688']: así imprime el boletín los miles."""
    t = str(n)
    cabeza = len(t) % 3 or 3
    return [t[:cabeza]] + [t[k:k + 3] for k in range(cabeza, len(t), 3)]


class Pagina:
    """Página de 540 × 720 pt (escala 1) con líneas y palabras de pdftotext -bbox-layout."""

    def __init__(self):
        self.raiz = E.Element(f'{{{XHTML}}}page', width='540', height='720')

    def linea(self, palabras: list):
        ln = E.SubElement(self.raiz, f'{{{XHTML}}}line',
                          xMin=str(min(p[1] for p in palabras)),
                          xMax=str(max(p[2] for p in palabras)),
                          yMin=str(palabras[0][3]), yMax=str(palabras[0][3] + ALTO))
        for t, x, r, y in palabras:
            w = E.SubElement(ln, f'{{{XHTML}}}word', xMin=str(x), xMax=str(r), yMin=str(y),
                             yMax=str(y + ALTO))
            w.text = t

    def texto(self, t: str, x: float, y: float):
        """Una línea de palabras separadas por un espacio, desde x."""
        palabras = []
        for parte in t.split():
            r = x + DIGITO * len(parte)
            palabras.append((parte, x, r, y))
            x = r + 2.5
        self.linea(palabras)

    def cifra(self, n: int, borde: float, y: float) -> list:
        """Palabras de una cifra alineada a la derecha en `borde`."""
        palabras, r = [], borde
        for g in reversed(_grupos(n)):
            x = r - DIGITO * len(g)
            palabras.insert(0, (g, x, r, y))
            r = x - ESPACIO
        return palabras


def pagina_estatal(desplazamiento: float = 0.0, impresos: dict | None = None):
    """Cuadro de un bloque (Sem., H, M, Acum. 2025) con 32 entidades y su TOTAL.

    `desplazamiento` baja toda la cabecera y la tabla, como ocurrió en la pág. 71 del
    boletín 46 frente a la misma página del boletín 45. `impresos` reemplaza el texto de
    celdas TOTAL por índice de columna (p. ej. {3: '######'}).
    """
    d = desplazamiento
    p = Pagina()
    p.texto('CUADRO 4.1 Casos por entidad federativa hasta la semana epidemiológica 45 del 2026',
            100, 95)
    p.texto('Infecciones respiratorias agudas', 150, 135 + d)
    p.texto('CIE-10ª REV.', 200, 165 + d)
    p.texto('J00-J06', 228, 175 + d)
    p.texto('ENTIDAD', 70, 170 + d)
    p.texto('FEDERATIVA', 64, 182 + d)
    p.linea([('2026', 180, 195, 195 + d), ('2025', 290, 305, 195 + d)])
    p.linea([('Acum.', 180, 199, 205 + d), ('Acum.', 288, 307, 205 + d)])
    p.texto('Sem.', 135, 212 + d)
    p.linea([('H', 171, 176, 218 + d), ('M', 202, 207, 218 + d)])
    y = 235 + d
    for nombre in ENTIDADES:
        p.texto(nombre, 46, y)
        valores = CDMX if nombre == 'Ciudad de México' else COMUN
        p.linea([w for v, b in zip(valores, BORDES) for w in p.cifra(v, b, y)])
        y += 12
    totales = [CDMX[k] + COMUN[k] * (len(ENTIDADES) - 1) for k in range(4)]
    celdas = []
    for k, (v, b) in enumerate(zip(totales, BORDES)):
        texto = (impresos or {}).get(k)
        celdas += [(texto, b - DIGITO * len(texto), b, y + 6)] if texto else p.cifra(v, b, y + 6)
    p.linea([('TOTAL', 70, 94, y + 6)] + celdas)
    return p.raiz, totales


class CifrasConMiles(unittest.TestCase):
    def test_el_millon_de_ciudad_de_mexico_queda_en_su_columna(self):
        pagina, totales = pagina_estatal()
        problemas: list = []
        bloques = extrae.bloques_estatales(22, pagina, 2026, problemas)
        self.assertEqual(problemas, [])
        self.assertEqual(len(bloques), 1)
        b = bloques[0]
        self.assertEqual(b['columns'], ['Sem.', 'H', 'M', 'Acum. 2025'])
        self.assertEqual(b['totals'], totales)
        fila = next(f for f in b['states'] if f['state'] == 'Ciudad de México')
        self.assertEqual(fila['values'], list(CDMX))
        self.assertEqual(b['nombre'], 'Infecciones respiratorias agudas')
        self.assertEqual(b['codigo'], 'J00-J06')

    def test_un_guion_no_se_funde_con_la_cifra_vecina(self):
        ws = [dict(t='-', x=100.0, r=102.0, y=0.0, b=8.0),
              dict(t='139', x=103.0, r=114.0, y=0.0, b=8.0),
              dict(t='1', x=120.0, r=123.7, y=0.0, b=8.0),
              dict(t='139', x=125.4, r=136.5, y=0.0, b=8.0),
              dict(t='688', x=138.2, r=149.3, y=0.0, b=8.0),
              dict(t='12', x=151.0, r=158.4, y=0.0, b=8.0)]
        self.assertEqual([w['t'] for w in extrae.cifras_de_fila(ws)],
                         ['-', '139', '1139688', '12'])


class EncabezadoDesplazado(unittest.TestCase):
    def test_la_cabecera_se_ubica_por_su_estructura(self):
        pagina, totales = pagina_estatal(desplazamiento=12)
        problemas: list = []
        bloques = extrae.bloques_estatales(71, pagina, 2026, problemas)
        self.assertEqual(problemas, [])
        self.assertEqual(len(bloques), 1)
        self.assertEqual(bloques[0]['totals'], totales)
        self.assertEqual(bloques[0]['anio_observado'], 2026)
        self.assertEqual(bloques[0]['previous'], totales[3])

    def test_el_anio_del_titulo_no_cuenta_como_rotulo(self):
        # El título dice «… del 2026» por encima de los «CIE-»; quitar los rótulos de año de la
        # cabecera debe dejar el cuadro sin año, no tomar el del título.
        pagina, _ = pagina_estatal()
        for ln in list(pagina):
            if ln[0].text in ('2026', '2025') and float(ln.get('yMin')) > 150:
                pagina.remove(ln)
        problemas: list = []
        self.assertEqual(extrae.bloques_estatales(5, pagina, 2026, problemas), [])
        self.assertEqual([p['tipo'] for p in problemas], ['año'])


if __name__ == '__main__':
    unittest.main()
