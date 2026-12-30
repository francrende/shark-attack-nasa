"""Lectura de las tablas de un PDF con texto (informes de laboratorio, resúmenes) a filas crudas.

Devuelve lo mismo que un Excel: listas de celdas. Un PDF no dice qué es una columna, así que se prueba primero
con las líneas dibujadas de la tabla y, si no hay, con la alineación del texto. Un PDF escaneado es una imagen:
no se puede leer y se avisa.
"""

from __future__ import annotations

import io
import re
from typing import Any

from services.importador.deteccion import CONFIANZA_CONTIENE, SINONIMOS, puntuar, separar_unidad
from services.importador.sinonimos import normalizar_nombre, normalizar_texto

MAX_PAGINAS = 30
MAX_TITULOS = 6  # renglones de arriba de la tabla que se conservan: suelen traer el año o el lote
SEPARACION_CELDAS = 1.0  # espacio entre dos celdas, en altos de letra
MINIMO_DETERMINACIONES = 3

Fila = list[str | None]
Tabla = tuple[list[str], list[Fila]]  # (renglones de arriba, filas)

_NUMERO = re.compile(r"[<>]?\s*-?\d[\d.,]*")
_FECHA = re.compile(r"\b\d{1,2}[/\-]\d{1,2}[/\-]\d{2,4}\b")
_FECHA_MUESTREO = re.compile(r"muestreo|extraccion|toma de muestra")
_NO_ES_RESULTADO = re.compile(r"referencia|critic|optim|adecuad|nivel|rango|minimo|maximo|limite|metodo|unidad")


class PdfIlegible(ValueError):
    """El PDF no se puede leer; el mensaje es para el productor."""


def _limpiar(celda: str | None) -> str | None:
    texto = re.sub(r"\s+", " ", celda or "").strip()
    return texto or None


# --- Tablas por alineación del texto --------------------------------------------------------

def _renglones(pagina: Any) -> list[list[dict[str, Any]]]:
    """Celdas de cada renglón: palabras seguidas, cortadas donde hay un espacio grande."""
    renglones = []
    for linea in pagina.extract_text_lines(return_chars=True):
        celdas: list[dict[str, Any]] = []
        for c in linea["chars"]:
            if not celdas or c["x0"] - celdas[-1]["x1"] > SEPARACION_CELDAS * c["size"]:
                if not c["text"].strip():
                    continue
                celdas.append({"x0": c["x0"], "x1": c["x1"], "chars": []})
            if c["text"].strip():
                celdas[-1]["x1"] = c["x1"]
            celdas[-1]["chars"].append(c)
        for celda in celdas:
            celda["texto"] = _limpiar(_texto_de(celda["chars"]))
            celda["top"] = linea["top"]
        if celdas:
            renglones.append(celdas)
    return renglones


def _texto_de(chars: list[dict[str, Any]]) -> str:
    """Une las letras y repone los espacios que el PDF representa solo con distancia."""
    texto = ""
    anterior = None
    for c in chars:
        if anterior is not None and c["x0"] - anterior["x1"] > 0.15 * c["size"]:
            texto += " "
        texto += c["text"]
        anterior = c
    return texto


def _columnas(renglones: list[list[dict[str, Any]]]) -> list[list[float]]:
    """Franjas horizontales que ocupan las celdas: las que se superponen son la misma columna."""
    franjas: list[list[float]] = []
    for x0, x1 in sorted((c["x0"], c["x1"]) for r in renglones for c in r):
        if franjas and x0 <= franjas[-1][1]:
            franjas[-1][1] = max(franjas[-1][1], x1)
        else:
            franjas.append([x0, x1])
    return franjas


def _tabla_por_alineacion(pagina: Any) -> list[Tabla]:
    renglones = _renglones(pagina)
    ancho = max((len(r) for r in renglones), default=0)
    if ancho < 2:
        return []
    # Con tres columnas o más, un renglón de dos celdas suele ser el membrete ("Cliente … Fecha …").
    minimo = 3 if ancho >= 3 else 2
    de_tabla = [i for i, r in enumerate(renglones) if len(r) >= minimo]
    if len(de_tabla) < 2:
        return []
    primero, ultimo = de_tabla[0], de_tabla[-1]
    franjas = _columnas([renglones[i] for i in de_tabla])
    filas = []
    for renglon in renglones[primero:ultimo + 1]:
        fila: Fila = [None] * len(franjas)
        for celda in renglon:
            j = min(range(len(franjas)), key=lambda k: _distancia(celda, franjas[k]))
            fila[j] = f"{fila[j]} {celda['texto']}" if fila[j] else celda["texto"]
        filas.append(fila)
    return [(_como_titulos(renglones[:primero]), filas)]


def _distancia(celda: dict[str, Any], franja: list[float]) -> float:
    return max(franja[0] - celda["x1"], celda["x0"] - franja[1], 0.0)


def _como_titulos(renglones: list[list[dict[str, Any]]]) -> list[str]:
    return [" ".join(c["texto"] or "" for c in r) for r in renglones][-MAX_TITULOS:]


# --- Tablas con líneas dibujadas --------------------------------------------------------------

def _tablas_con_lineas(pagina: Any) -> list[Tabla]:
    tablas = []
    desde = 0.0
    renglones = _renglones(pagina)
    for tabla in sorted(pagina.find_tables(), key=lambda t: t.bbox[1]):
        filas = [[_limpiar(c) for c in fila] for fila in tabla.extract()]
        filas = [f for f in filas if any(f)]
        if len(filas) < 2 or max(len(f) for f in filas) < 2:
            continue
        arriba = [r for r in renglones if desde <= r[0]["top"] < tabla.bbox[1]]
        tablas.append((_como_titulos(arriba), filas))
        desde = tabla.bbox[3]
    return tablas


# --- Armado ---------------------------------------------------------------------------------------

def _unir_paginas(paginas: list[list[Tabla]]) -> list[Tabla]:
    """Una tabla que sigue en la página siguiente es una sola: se saca el encabezado repetido."""
    unidas: list[Tabla] = []
    for tablas in paginas:
        for k, (titulos, filas) in enumerate(tablas):
            if k == 0 and unidas and filas[0] == unidas[-1][1][0]:
                unidas[-1][1].extend(filas[1:])
            elif k == 0 and unidas and not titulos and len(filas[0]) == len(unidas[-1][1][0]):
                unidas[-1][1].extend(filas)
            else:
                unidas.append((titulos, filas))
    return unidas


def _es_determinacion(celda: str | None) -> bool:
    if not celda:
        return False
    nombre, _ = separar_unidad(celda)
    return any(
        puntuar(nombre, sinonimos)[0] >= CONFIANZA_CONTIENE
        for clave, sinonimos in SINONIMOS["analisis_suelo"].items()
        if clave not in ("lote", "fecha", "laboratorio", "notas")
    )


def _fecha_del_informe(titulos: list[str]) -> str | None:
    """Fecha de la muestra, solo si no hay duda: la que dice muestreo, o la única del membrete."""
    fechas = []
    for titulo in titulos:
        for m in _FECHA.finditer(titulo):
            anterior = _FECHA.split(titulo[: m.start()])[-1]
            if _FECHA_MUESTREO.search(normalizar_texto(anterior)):
                return m[0]
            fechas.append(m[0])
    return fechas[0] if len(set(fechas)) == 1 else None


def _dar_vuelta(titulos: list[str], filas: list[Fila]) -> list[Fila] | None:
    """Informe con una determinación por renglón -> una fila por muestra. None si la tabla no es de ese tipo."""
    determinaciones = [f for f in filas if f and _es_determinacion(f[0])]
    if len(determinaciones) < MINIMO_DETERMINACIONES or sum(map(_es_determinacion, filas[0])) >= 2:
        return None
    encabezado = filas[0] if not _es_determinacion(filas[0][0]) else []
    nombres = [normalizar_nombre(c or "") for c in encabezado]
    nombres += [""] * (len(filas[0]) - len(nombres))
    cuerpo = [f for f in filas[1 if encabezado else 0:] if f[0]]

    def es_de_valores(j: int) -> bool:
        valores = [f[j] for f in determinaciones if f[j]]
        numericos = sum(1 for v in valores if _NUMERO.match(v) and " - " not in v)
        return bool(valores) and numericos * 2 > len(valores) and not _NO_ES_RESULTADO.search(nombres[j])

    con_valores = [j for j in range(1, len(filas[0])) if es_de_valores(j)]
    con_nombre = [j for j in con_valores if re.search(r"resultado|valor", nombres[j])]
    con_valores = con_nombre or con_valores
    if not con_valores:
        return None

    unidad = next((j for j, n in enumerate(nombres) if n.startswith("unidad")), None)
    fila_nombres: Fila = [
        f"{f[0]} ({f[unidad]})" if unidad is not None and f[unidad] and "(" not in (f[0] or "") else f[0]
        for f in cuerpo
    ]
    fecha = _fecha_del_informe(titulos)
    varias = len(con_valores) > 1
    antes_encabezado = (["Fecha"] if fecha else []) + (["Muestra"] if varias else [])
    salida: list[Fila] = [[*antes_encabezado, *fila_nombres]]
    for n, j in enumerate(con_valores, start=1):
        antes = ([fecha] if fecha else []) + ([(encabezado[j] if encabezado else None) or str(n)] if varias else [])
        salida.append([*antes, *(f[j] for f in cuerpo)])
    return salida


def leer_tablas(contenido: bytes) -> list[tuple[str, list[Fila]]]:
    """(nombre, filas) de cada tabla del PDF. Lanza ``PdfIlegible`` con un mensaje para el productor."""
    import pdfplumber
    from pdfminer.pdfdocument import PDFPasswordIncorrect
    from pdfplumber.utils.exceptions import PdfminerException

    paginas: list[list[Tabla]] = []
    hay_texto = False
    try:
        with pdfplumber.open(io.BytesIO(contenido)) as pdf:
            if len(pdf.pages) > MAX_PAGINAS:
                raise PdfIlegible(f"El PDF tiene más de {MAX_PAGINAS} páginas. Divídalo en archivos más chicos.")
            for pagina in pdf.pages:
                hay_texto = hay_texto or bool(pagina.chars)
                paginas.append(_tablas_con_lineas(pagina) or _tabla_por_alineacion(pagina))
                pagina.close()  # libera la memoria de la página: el servidor tiene poca
    except PdfIlegible:
        raise
    except Exception as exc:  # pdfminer lanza errores variados ante archivos dañados
        causa = exc.args[0] if isinstance(exc, PdfminerException) and exc.args else exc
        if isinstance(causa, PDFPasswordIncorrect):
            raise PdfIlegible("El PDF tiene contraseña. Guárdelo sin contraseña e inténtelo de nuevo.") from exc
        raise PdfIlegible("No se pudo abrir el PDF. Revise que el archivo no esté dañado.") from exc

    if not hay_texto:
        raise PdfIlegible(
            "El PDF es una imagen escaneada y no se puede leer. Pida al laboratorio el archivo original o cargue los datos a mano."
        )
    tablas = _unir_paginas(paginas)
    if not tablas:
        raise PdfIlegible("No se encontró ninguna tabla en el PDF. Cargue los datos a mano o use una planilla de Excel.")
    salida = []
    for n, (titulos, filas) in enumerate(tablas, start=1):
        nombre = f"Tabla {n}" if len(tablas) > 1 else "Tabla del PDF"
        salida.append((nombre, _dar_vuelta(titulos, filas) or [*([t] for t in titulos), *filas]))
    return salida
