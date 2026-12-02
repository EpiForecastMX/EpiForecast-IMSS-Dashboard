"""Disposición nominal para totales impresos ilegibles («######») en los cuadros estatales.

Algunas ediciones imprimen «######» en la celda TOTAL de una columna (la cifra no cupo en el
ancho de la celda). El generador falla cerrado ante esa celda; sólo una disposición nominal
del autor, ligada por SHA-256 a ese PDF, permite usar la suma de las 32 entidades como total.

La disposición nunca se hereda: cada foto exige la suya. Cada celda listada debe existir en el
PDF, imprimirse exactamente como «#…#», tener sus 32 entidades legibles como cifras y sumar
exactamente `suma_entidades`; si algo no coincide, el generador falla cerrado.

Esquema `boletin_totales_ilegibles.v1`:

    {"schema": "boletin_totales_ilegibles.v1", "pdf_sha256": "<64 hex>",
     "decision": "...", "rotulo": "suma de las 32 entidades; el boletín imprime ######",
     "celdas": [{"pagina": 42, "bloque": 3, "nombre": "...", "codigo": "S/C",
                 "columna": "Acum. 2025", "impreso": "######", "suma_entidades": 103965}]}
"""
from __future__ import annotations

import hashlib
import json
import re
from pathlib import Path

SCHEMA = 'boletin_totales_ilegibles.v1'
FUENTE = 'suma_entidades'
ILEGIBLE = re.compile(r'#+')
SHA = re.compile(r'[0-9a-f]{64}')
CAMPOS_CELDA = {'pagina': int, 'bloque': int, 'nombre': str, 'codigo': str, 'columna': str,
                'impreso': str, 'suma_entidades': int}


class ErrorTotalesIlegibles(Exception):
    def __init__(self, tipo: str, **detalle):
        super().__init__(tipo)
        self.problema = dict(tipo=tipo, **detalle)


def _entero(v) -> bool:
    return isinstance(v, int) and not isinstance(v, bool)


def cargar(ruta: Path, pdf_sha256: str) -> dict:
    """Valida la disposición contra el PDF; devuelve celdas, rótulo y SHA-256 del archivo."""
    try:
        crudo = Path(ruta).expanduser().read_bytes()
    except OSError as e:
        raise ErrorTotalesIlegibles('totales_ilegibles_no_legible', detalle=type(e).__name__) from e
    file_sha256 = hashlib.sha256(crudo).hexdigest()
    try:
        doc = json.loads(crudo.decode('utf-8'))
    except (UnicodeDecodeError, json.JSONDecodeError) as e:
        raise ErrorTotalesIlegibles('totales_ilegibles_json_invalido', detalle=str(e)) from e
    if not isinstance(doc, dict) or doc.get('schema') != SCHEMA:
        raise ErrorTotalesIlegibles('totales_ilegibles_esquema_invalido',
                                    schema=doc.get('schema') if isinstance(doc, dict) else None)
    sha = doc.get('pdf_sha256')
    if not isinstance(sha, str) or not SHA.fullmatch(sha):
        raise ErrorTotalesIlegibles('totales_ilegibles_esquema_invalido', detalle='pdf_sha256')
    if sha != pdf_sha256:
        raise ErrorTotalesIlegibles('totales_ilegibles_otro_pdf', disposicion=sha, pdf=pdf_sha256)
    rotulo = doc.get('rotulo')
    if not isinstance(rotulo, str) or not rotulo.strip():
        raise ErrorTotalesIlegibles('totales_ilegibles_esquema_invalido', detalle='rotulo')
    celdas = doc.get('celdas')
    if not isinstance(celdas, list) or not celdas:
        raise ErrorTotalesIlegibles('totales_ilegibles_esquema_invalido', detalle='celdas')
    out, vistas = [], set()
    for c in celdas:
        if not isinstance(c, dict) or not CAMPOS_CELDA.keys() <= c.keys() or any(
                not (_entero(c[k]) if t is int else isinstance(c[k], t))
                for k, t in CAMPOS_CELDA.items()):
            raise ErrorTotalesIlegibles('totales_ilegibles_esquema_invalido', celda=c)
        if not ILEGIBLE.fullmatch(c['impreso']) or c['suma_entidades'] < 0:
            raise ErrorTotalesIlegibles('totales_ilegibles_esquema_invalido', celda=c)
        clave = (c['pagina'], c['bloque'], c['columna'])
        if clave in vistas:
            raise ErrorTotalesIlegibles('totales_ilegibles_duplicada', celda=c)
        vistas.add(clave)
        out.append({k: c[k] for k in CAMPOS_CELDA})
    return dict(celdas=out, rotulo=rotulo.strip(), file_sha256=file_sha256)


def proyeccion_publica(bloque: dict, celda: dict, file_sha256: str) -> dict:
    """Entrada de verification.json: qué celda, qué se imprimió y qué valor se usó."""
    return dict(page=celda['pagina'], block=celda['bloque'], name=celda['nombre'],
                code=celda['codigo'], column=celda['columna'], printed=celda['impreso'],
                value_used=celda['suma_entidades'], basis=FUENTE,
                disposition_sha256=file_sha256, id=bloque['id'])
