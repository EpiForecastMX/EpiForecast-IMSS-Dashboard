"""Totales impresos «######» y su disposición nominal (boletin_totales_ilegibles.v1).

Páginas sintéticas (test_boletin_semana_geometria.pagina_estatal) con la celda TOTAL de
«Acum. 2025» impresa como «######», igual que las págs. 42 y 50 del boletín 46 de 2026. Sin
disposición, el bloque falla cerrado; con la disposición de ese PDF, la columna toma la suma
de las 32 entidades y queda marcada; cualquier desajuste falla cerrado.

Ejecutar desde la raíz del sitio:  python3 -m unittest discover -s scripts -p 'test_boletin*.py'
"""
from __future__ import annotations

import json
import sys
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).resolve().parent))
import boletin_semana as gen  # noqa: E402
import boletin_semana_extrae as extrae  # noqa: E402
import boletin_totales_ilegibles as bti  # noqa: E402
from test_boletin_semana_geometria import pagina_estatal  # noqa: E402

SHA_PDF = 'a' * 64
ROTULO = 'suma de las 32 entidades; el boletín imprime ######'
NOMBRE, CODIGO = 'Infecciones respiratorias agudas', 'J00-J06'


def pagina_ilegible():
    return pagina_estatal(impresos={3: '######'})


def celda(**cambios) -> dict:
    _, totales = pagina_ilegible()
    c = dict(pagina=42, bloque=1, nombre=NOMBRE, codigo=CODIGO, columna='Acum. 2025',
             impreso='######', suma_entidades=totales[3])
    c.update(cambios)
    return c


def documento(*celdas, sha=SHA_PDF) -> dict:
    return dict(schema=bti.SCHEMA, pdf='sintetico.pdf', pdf_sha256=sha,
                decision='Usar la suma de entidades', rotulo=ROTULO,
                celdas=list(celdas) or [celda()])


def cargar(doc: dict, sha_pdf: str = SHA_PDF) -> dict:
    with tempfile.TemporaryDirectory() as tmp:
        ruta = Path(tmp) / 'disposicion.json'
        ruta.write_text(json.dumps(doc, ensure_ascii=False), encoding='utf-8')
        return bti.cargar(ruta, sha_pdf)


def leer_bloques(disposicion: dict | None):
    pagina, totales = pagina_ilegible()
    problemas: list = []
    ilegibles = None if disposicion is None else dict(
        rotulo=disposicion['rotulo'], celdas=[dict(c) for c in disposicion['celdas']])
    bloques = extrae.bloques_estatales(42, pagina, 2026, problemas, ilegibles)
    return bloques, problemas, totales, ilegibles


class SinDisposicion(unittest.TestCase):
    def test_falla_cerrado_como_hasta_ahora(self):
        bloques, problemas, _, _ = leer_bloques(None)
        self.assertEqual(bloques, [])
        self.assertEqual([(p['tipo'], p['detalle']) for p in problemas],
                         [('total_ilegible', '######')])

    def test_el_campo_no_se_hereda_de_la_foto_anterior(self):
        self.assertNotIn('totales_ilegibles', gen.CAMPOS_COBERTURA)


class ConDisposicion(unittest.TestCase):
    def test_la_suma_de_entidades_sustituye_el_total_y_queda_marcada(self):
        disp = cargar(documento())
        bloques, problemas, totales, ilegibles = leer_bloques(disp)
        self.assertEqual(problemas, [])
        self.assertEqual(len(bloques), 1)
        b = bloques[0]
        self.assertEqual(b['totals'], totales)
        self.assertEqual(b['previous'], totales[3])
        marca = b['totales_ilegibles'][0]
        self.assertEqual({k: marca[k] for k in ('columna', 'indice', 'impreso', 'valor', 'fuente',
                                                 'rotulo')},
                         dict(columna='Acum. 2025', indice=3, impreso='######', valor=totales[3],
                              fuente='suma_entidades', rotulo=ROTULO))
        self.assertTrue(ilegibles['celdas'][0]['_usada'])
        publica = bti.proyeccion_publica(dict(id='p42b1'), marca['_celda'], disp['file_sha256'])
        self.assertEqual(publica['value_used'], totales[3])
        self.assertEqual(publica['printed'], '######')
        self.assertEqual(publica['disposition_sha256'], disp['file_sha256'])

    def test_suma_distinta_falla_cerrado(self):
        disp = cargar(documento(celda(suma_entidades=celda()['suma_entidades'] + 1)))
        bloques, problemas, _, ilegibles = leer_bloques(disp)
        self.assertEqual(bloques, [])
        self.assertEqual([p['tipo'] for p in problemas], ['total_ilegible_suma_distinta'])
        self.assertNotIn('_usada', ilegibles['celdas'][0])

    def test_celda_no_listada_falla_cerrado(self):
        for cambio in (dict(columna='M'), dict(nombre='Otra enfermedad'), dict(codigo='X99'),
                       dict(impreso='#####')):
            with self.subTest(cambio=cambio):
                bloques, problemas, _, _ = leer_bloques(cargar(documento(celda(**cambio))))
                self.assertEqual(bloques, [])
                self.assertEqual([p['tipo'] for p in problemas], ['total_ilegible'])

    def test_otro_bloque_o_pagina_no_aplica(self):
        for cambio in (dict(bloque=2), dict(pagina=43)):
            with self.subTest(cambio=cambio):
                _, problemas, _, ilegibles = leer_bloques(cargar(documento(celda(**cambio))))
                self.assertEqual([p['tipo'] for p in problemas], ['total_ilegible'])
                self.assertNotIn('_usada', ilegibles['celdas'][0])

    def test_celda_listada_sin_aplicar_falla_en_la_lectura(self):
        # Total legible (no «######»): la celda listada no se usa y leer() lo reporta.
        pagina, _ = pagina_estatal()
        disp = cargar(documento())
        with patch.object(extrae, 'paginas_xml', return_value=[pagina]), \
                patch.object(extrae, 'es_pagina_estatal', return_value=True):
            with self.assertRaises(extrae.ErrorExtraccion) as e:
                extrae.leer(Path('sintetico.pdf'), 2026, texto=b'', totales_ilegibles=disp)
        tipos = [p['tipo'] for p in e.exception.problemas]
        self.assertIn('total_ilegible_disposicion_sin_aplicar', tipos)


class CargaDeLaDisposicion(unittest.TestCase):
    def test_sha256_de_otro_pdf_falla_cerrado(self):
        with self.assertRaises(bti.ErrorTotalesIlegibles) as e:
            cargar(documento(sha='b' * 64))
        self.assertEqual(e.exception.problema['tipo'], 'totales_ilegibles_otro_pdf')

    def test_esquema_y_campos_invalidos(self):
        malos = [dict(documento(), schema='otro.v1'), dict(documento(), celdas=[]),
                 dict(documento(), rotulo=''),
                 documento(celda(impreso='12')), documento(celda(suma_entidades='103965')),
                 documento(celda(), celda())]
        for doc in malos:
            with self.subTest(doc=doc):
                with self.assertRaises(bti.ErrorTotalesIlegibles):
                    cargar(doc)

    def test_devuelve_el_sha256_del_archivo(self):
        disp = cargar(documento())
        self.assertRegex(disp['file_sha256'], r'^[0-9a-f]{64}$')
        self.assertEqual(disp['rotulo'], ROTULO)


if __name__ == '__main__':
    unittest.main()
