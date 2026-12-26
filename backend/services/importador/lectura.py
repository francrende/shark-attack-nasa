"""Lectura de planillas .xlsx, .csv y tablas de PDF a filas crudas, listas para guardar en jsonb.

Cada celda queda como número, texto, booleano, fecha ISO (``aaaa-mm-dd``) o None.
"""

from __future__ import annotations

import csv
import io
import zipfile
from dataclasses import dataclass
from datetime import date, datetime, time
from decimal import Decimal
from pathlib import PurePath
from typing import Any

MAX_BYTES = 5 * 1024 * 1024
MAX_FILAS_POR_HOJA = 5000
MAX_COLUMNAS = 100
MAX_CELDAS = 300_000

_FIRMA_XLS = b"\xd0\xcf\x11\xe0"
_FIRMA_ZIP = b"PK"
_FIRMA_PDF = b"%PDF-"


class ErrorLectura(ValueError):
    """El archivo no se puede leer; el mensaje es para el productor."""


@dataclass
class Hoja:
    nombre: str
    filas: list[list[Any]]


def _celda(valor: Any) -> Any:
    if valor is None:
        return None
    if isinstance(valor, bool):
        return valor
    if isinstance(valor, datetime):
        return valor.date().isoformat()
    if isinstance(valor, date):
        return valor.isoformat()
    if isinstance(valor, time):
        return valor.isoformat()
    if isinstance(valor, Decimal):
        return float(valor)
    if isinstance(valor, (int, float)):
        return valor
    texto = str(valor).strip()
    return texto or None


def _recortar(filas: list[list[Any]]) -> list[list[Any]]:
    """Saca las celdas vacías del final de cada fila y las filas vacías del final de la hoja."""
    salida = []
    for fila in filas:
        fila = list(fila[:MAX_COLUMNAS])
        while fila and fila[-1] is None:
            fila.pop()
        salida.append(fila)
    while salida and not salida[-1]:
        salida.pop()
    return salida


def _controlar_tamano(nombre: str, filas: list[list[Any]]) -> None:
    if len(filas) > MAX_FILAS_POR_HOJA + 50:  # margen para títulos y encabezados
        raise ErrorLectura(
            f"La hoja «{nombre}» tiene más de {MAX_FILAS_POR_HOJA:,} filas. ".replace(",", ".")
            + "Divídala en varias planillas más chicas."
        )


def _leer_xlsx(contenido: bytes) -> list[Hoja]:
    from openpyxl import load_workbook

    try:
        with zipfile.ZipFile(io.BytesIO(contenido)) as zf:
            if any(n.lower().endswith("vbaproject.bin") for n in zf.namelist()):
                raise ErrorLectura(
                    "El archivo tiene macros. Guárdelo como «Libro de Excel (.xlsx)» sin macros e inténtelo de nuevo."
                )
        libro = load_workbook(io.BytesIO(contenido), read_only=True, data_only=True)
    except ErrorLectura:
        raise
    except Exception as exc:  # openpyxl lanza errores variados ante archivos dañados
        raise ErrorLectura("No se pudo abrir la planilla. Revise que sea un archivo de Excel (.xlsx) válido.") from exc

    hojas: list[Hoja] = []
    celdas = 0
    try:
        for ws in libro.worksheets:
            if getattr(ws, "sheet_state", "visible") != "visible":
                continue
            # En modo de solo lectura las dimensiones guardadas pueden estar mal: se leen todas las filas.
            ws.reset_dimensions()
            filas = []
            for fila in ws.iter_rows(min_row=1, values_only=True):
                filas.append([_celda(v) for v in fila])
                if len(filas) > MAX_FILAS_POR_HOJA + 50:
                    break
            filas = _recortar(filas)
            _controlar_tamano(ws.title, filas)
            celdas += sum(len(f) for f in filas)
            if celdas > MAX_CELDAS:
                raise ErrorLectura("La planilla es demasiado grande. Divídala en varios archivos.")
            if filas:
                hojas.append(Hoja(ws.title, filas))
    finally:
        libro.close()
    return hojas


def _decodificar(contenido: bytes) -> str:
    for codificacion in ("utf-8-sig", "cp1252"):
        try:
            return contenido.decode(codificacion)
        except UnicodeDecodeError:
            continue
    return contenido.decode("latin-1")


def _leer_csv(nombre: str, contenido: bytes) -> list[Hoja]:
    texto = _decodificar(contenido)
    muestra = texto[:5000]
    try:
        separador = csv.Sniffer().sniff(muestra, delimiters=";,\t|").delimiter
    except csv.Error:
        separador = max(";,\t", key=muestra.count)
    filas = [[_celda(v) for v in fila] for fila in csv.reader(io.StringIO(texto), delimiter=separador)]
    filas = _recortar(filas)
    titulo = PurePath(nombre).stem or "Planilla"
    _controlar_tamano(titulo, filas)
    if sum(len(f) for f in filas) > MAX_CELDAS:
        raise ErrorLectura("La planilla es demasiado grande. Divídala en varios archivos.")
    return [Hoja(titulo, filas)] if filas else []


def _leer_pdf(contenido: bytes) -> list[Hoja]:
    from services.importador.lectura_pdf import PdfIlegible, leer_tablas

    try:
        tablas = leer_tablas(contenido)
    except PdfIlegible as exc:
        raise ErrorLectura(str(exc)) from exc
    hojas = []
    for nombre, filas in tablas:
        filas = _recortar([[_celda(v) for v in fila] for fila in filas])
        _controlar_tamano(nombre, filas)
        if filas:
            hojas.append(Hoja(nombre, filas))
    if sum(len(f) for h in hojas for f in h.filas) > MAX_CELDAS:
        raise ErrorLectura("El PDF es demasiado grande. Divídalo en varios archivos.")
    return hojas


def leer_archivo(nombre: str, contenido: bytes) -> list[Hoja]:
    """Hojas con datos de un .xlsx, un .csv o un PDF. Lanza ``ErrorLectura`` con un mensaje para el productor."""
    if len(contenido) > MAX_BYTES:
        raise ErrorLectura("El archivo supera los 5 MB. Divídalo en planillas más chicas.")
    if not contenido:
        raise ErrorLectura("El archivo está vacío.")
    extension = PurePath(nombre or "").suffix.lower()
    if contenido.startswith(_FIRMA_XLS) or extension == ".xls":
        raise ErrorLectura(
            "Este archivo es de una versión vieja de Excel (.xls). Ábralo y guárdelo como "
            "«Libro de Excel (.xlsx)» para importarlo."
        )
    if extension in (".xlsm", ".xlsb"):
        raise ErrorLectura(
            "El archivo tiene macros o un formato especial. Guárdelo como «Libro de Excel (.xlsx)» e inténtelo de nuevo."
        )
    if contenido.startswith(_FIRMA_ZIP):
        hojas = _leer_xlsx(contenido)
    elif contenido.startswith(_FIRMA_PDF) or extension == ".pdf":
        hojas = _leer_pdf(contenido)
    elif extension in (".csv", ".txt", ""):
        hojas = _leer_csv(nombre, contenido)
    else:
        raise ErrorLectura("Solo se pueden importar planillas de Excel (.xlsx), archivos .csv o PDF.")
    if not hojas:
        raise ErrorLectura("La planilla no tiene datos.")
    return hojas
