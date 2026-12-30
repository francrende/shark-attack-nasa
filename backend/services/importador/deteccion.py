"""Detección de la fila de encabezado, el tipo de cada hoja y el campo de cada columna.

Todo por sinónimos y reglas, sin IA: lo que no se reconoce queda sin campo y el usuario lo corrige.
"""

from __future__ import annotations

import re
from dataclasses import dataclass, field
from typing import Any

from services.importador.sinonimos import (
    CAMPOS_NEUTROS,
    FILAS_DE_TOTAL,
    MESES,
    METODOS_P,
    MONEDAS,
    TIPOS,
    UNIDADES_LABOR,
    buscar_categoria,
    campos_de,
    normalizar_nombre,
    normalizar_texto,
)

FILAS_PARA_ENCABEZADO = 15
CONFIANZA_EXACTA = 1.0
CONFIANZA_CONTIENE = 0.8
CONFIANZA_PARCIAL = 0.6
# Una columna exacta o dos parecidas: una sola columna parecida no alcanza para decidir el tipo.
PUNTAJE_MINIMO_TIPO = 1.0

# Unidades que suelen ir pegadas al final del encabezado sin paréntesis: "Lluvia mm".
_UNIDADES_SUELTAS = frozenset({
    "mm", "ppm", "cm", "%", "kg", "kgha", "$", "us$", "usd", "u$s", "ars", "ds/m", "mg/kg", "g/kg", "pesos", "dolares",
})


@dataclass
class Columna:
    indice: int
    encabezado: str
    nombre: str
    unidad: str | None
    campo: str | None = None
    confianza: float = 0.0
    sinonimo_largo: int = 0


def separar_unidad(encabezado: Any) -> tuple[str, str | None]:
    """("P Bray (ppm)") -> ("p bray", "ppm"). La unidad sirve para convertir o deducir valores."""
    if encabezado is None:
        return "", None
    s = normalizar_texto(encabezado)
    unidad = None
    if m := re.search(r"[(\[]([^)\]]*)[)\]]", s):
        unidad = m[1].strip() or None
        s = (s[: m.start()] + " " + s[m.end():]).strip()
    if "%" in s:
        unidad = unidad or "%"
        s = s.replace("%", " ")
    tokens = s.split()
    if len(tokens) > 1 and (tokens[-1] in _UNIDADES_SUELTAS or "/" in tokens[-1] or "$" in tokens[-1]):
        unidad = unidad or tokens[-1]
        tokens = tokens[:-1]
    return normalizar_nombre(" ".join(tokens)), unidad


def _sinonimos_normalizados() -> dict[str, dict[str, tuple[str, ...]]]:
    return {
        tipo: {clave: tuple(normalizar_nombre(s) for s in campo.sinonimos) for clave, campo in campos_de(tipo).items()}
        for tipo in TIPOS
    }


SINONIMOS = _sinonimos_normalizados()


def puntuar(nombre: str, sinonimos: tuple[str, ...]) -> tuple[float, int]:
    """Confianza de que una columna con este ``nombre`` sea el campo, y el largo del sinónimo que coincidió."""
    if not nombre:
        return 0.0, 0
    mejor = (0.0, 0)
    rodeado = f" {nombre} "
    for sinonimo in sinonimos:
        if nombre == sinonimo:
            return CONFIANZA_EXACTA, len(sinonimo)
        if len(sinonimo) >= 4 and f" {sinonimo} " in rodeado:
            mejor = max(mejor, (CONFIANZA_CONTIENE, len(sinonimo)))
        elif len(nombre) >= 4 and rodeado in f" {sinonimo} ":
            mejor = max(mejor, (CONFIANZA_PARCIAL, len(nombre)))
    return mejor


def _es_texto(valor: Any) -> bool:
    return isinstance(valor, str) and not re.fullmatch(r"[\d.,/\-\s]+", valor)


def ubicar_encabezado(filas: list[list[Any]]) -> int:
    """Índice de la fila de encabezado: la que tiene más celdas reconocidas entre las primeras 15."""
    mejor_indice, mejor_puntaje = None, 0
    for i, fila in enumerate(filas[:FILAS_PARA_ENCABEZADO]):
        puntaje = 0
        for celda in fila:
            if not _es_texto(celda):
                continue
            nombre, _ = separar_unidad(celda)
            if any(
                puntuar(nombre, sinonimos)[0] >= CONFIANZA_CONTIENE
                for campos in SINONIMOS.values()
                for sinonimos in campos.values()
            ):
                puntaje += 1
        if puntaje > mejor_puntaje:
            mejor_indice, mejor_puntaje = i, puntaje
    if mejor_indice is not None:
        return mejor_indice
    for i, fila in enumerate(filas[:FILAS_PARA_ENCABEZADO]):
        if sum(1 for c in fila if _es_texto(c)) >= 2:
            return i
    return 0


def columnas_de(encabezados: list[Any], ancho: int) -> list[Columna]:
    columnas = []
    for i in range(ancho):
        original = encabezados[i] if i < len(encabezados) else None
        nombre, unidad = separar_unidad(original)
        columnas.append(Columna(i, "" if original is None else str(original).strip(), nombre, unidad))
    return columnas


def mapear(tipo: str, columnas: list[Columna]) -> dict[int, tuple[str, float]]:
    """Mejor campo de ``tipo`` para cada columna; cada campo se usa una sola vez."""
    candidatos = []
    for col in columnas:
        for clave, sinonimos in SINONIMOS[tipo].items():
            confianza, largo = puntuar(col.nombre, sinonimos)
            if confianza > 0:
                candidatos.append((confianza, largo, -col.indice, clave))
    candidatos.sort(reverse=True)
    asignado: dict[int, tuple[str, float]] = {}
    usados: set[str] = set()
    for confianza, _largo, menos_indice, clave in candidatos:
        indice = -menos_indice
        if indice in asignado or clave in usados:
            continue
        asignado[indice] = (clave, confianza)
        usados.add(clave)
    return asignado


def detectar_tipo(columnas: list[Columna]) -> tuple[str, dict[str, float]]:
    """Tipo de la hoja por los encabezados reconocidos. Sin coincidencias, ``registros``."""
    puntajes = {}
    for tipo in TIPOS:
        if tipo == "registros":
            continue
        puntajes[tipo] = round(
            sum(conf for clave, conf in mapear(tipo, columnas).values() if clave not in CAMPOS_NEUTROS), 2
        )
    mejor = max(puntajes, key=lambda t: puntajes[t])
    if puntajes[mejor] < PUNTAJE_MINIMO_TIPO:
        return "registros", puntajes
    return mejor, puntajes


def valores_del_encabezado(tipo: str, columnas: list[Columna], mapeo: dict[int, str | None], nombre_hoja: str) -> dict[str, Any]:
    """Valores que se deducen de los encabezados: "Importe (US$/ha)" dice moneda y que es por hectárea."""
    por_campo = {campo: columnas[i] for i, campo in mapeo.items() if campo and i < len(columnas)}
    valores: dict[str, Any] = {}
    if tipo == "gastos" and (monto := por_campo.get("monto")):
        texto = normalizar_texto(f"{monto.encabezado} {monto.unidad or ''}")
        if "moneda" not in por_campo:
            if re.search(r"u\$s|us\$|usd|dolar|u\$d", texto):
                valores["moneda"] = "USD"
            elif re.search(r"\$|ars|pesos", texto):
                valores["moneda"] = "ARS"
        if "por_hectarea" not in por_campo and re.search(r"/\s*ha\b|por ha\b|por hectarea", texto):
            valores["por_hectarea"] = True
    if tipo == "labores" and "unidad" not in por_campo and (dosis := por_campo.get("dosis")) and dosis.unidad:
        if unidad := buscar_categoria(dosis.unidad, UNIDADES_LABOR):
            valores["unidad"] = unidad
    if tipo == "analisis_suelo" and "p_metodo" not in por_campo and (p := por_campo.get("p_ppm")):
        for palabra in ("olsen", "mehlich", "bray"):
            if palabra in normalizar_texto(p.encabezado):
                valores["p_metodo"] = buscar_categoria(palabra, METODOS_P)
    if tipo == "registros" and "tipo" not in por_campo:
        valores["tipo"] = nombre_hoja[:80]
    return valores


def es_fila_de_total(fila: list[Any]) -> bool:
    primera = next((c for c in fila if c is not None), None)
    return isinstance(primera, str) and normalizar_nombre(primera) in FILAS_DE_TOTAL


# Una aclaración al pie («Los valores corresponden a las muestras recibidas») ocupa una sola celda con
# una frase; una fila de datos de una tabla de varias columnas casi nunca.
PALABRAS_MINIMAS_NOTA = 3
COLUMNAS_MINIMAS_NOTA = 3


def es_fila_de_nota(fila: list[Any], columnas_con_encabezado: int) -> bool:
    if columnas_con_encabezado < COLUMNAS_MINIMAS_NOTA:
        return False
    llenas = [c for c in fila if c is not None and c != ""]
    if len(llenas) != 1 or not isinstance(llenas[0], str):
        return False
    return len(normalizar_texto(llenas[0]).split()) >= PALABRAS_MINIMAS_NOTA


# --- Lluvias con un mes por columna ------------------------------------------------

@dataclass
class LluviaAncha:
    fila_encabezado: int
    columna_etiqueta: int
    meses: dict[int, int]  # índice de columna -> mes
    formato: str  # "lluvia_diaria" (filas = días) o "lluvia_mensual" (filas = años)
    etiquetas: list[tuple[int, Any]] = field(default_factory=list)  # (índice de fila, etiqueta)


def _mes(celda: Any) -> int | None:
    if not isinstance(celda, str):
        return None
    return MESES.get(normalizar_nombre(celda).split(" ")[0] if celda.strip() else "")


_ANIO = re.compile(r"\b((?:19|20)\d{2})(?:\s*[/\-]\s*((?:19|20)?\d{2}))?\b")


def leer_anio(texto: Any) -> tuple[int, int | None] | None:
    """(2024, None) de "Lluvias 2024"; (2023, 2024) de "Campaña 2023/24"."""
    if isinstance(texto, (int, float)) and not isinstance(texto, bool) and 1900 <= texto <= 2100 and float(texto).is_integer():
        return int(texto), None
    if not isinstance(texto, str):
        return None
    m = _ANIO.search(texto)
    if not m:
        return None
    primero = int(m[1])
    if m[2]:
        segundo = int(m[2]) if len(m[2]) == 4 else (primero // 100) * 100 + int(m[2])
        if segundo == primero + 1:
            return primero, segundo
    return primero, None


def anio_para_mes(anio: tuple[int, int | None], mes: int) -> int:
    """En una campaña "2023/24", de julio a diciembre es 2023 y de enero a junio, 2024."""
    primero, segundo = anio
    if segundo is None:
        return primero
    return primero if mes >= 7 else segundo


def detectar_lluvia_ancha(filas: list[list[Any]]) -> LluviaAncha | None:
    for i, fila in enumerate(filas[:FILAS_PARA_ENCABEZADO]):
        meses = {j: m for j, c in enumerate(fila) if (m := _mes(c))}
        if len(meses) < 4 or len(set(meses.values())) < 4:
            continue
        columna_etiqueta = next((j for j in range(len(fila)) if j not in meses), 0)
        etiquetas = []
        dias = anios = 0
        for k, datos in enumerate(filas[i + 1:], start=i + 1):
            etiqueta = datos[columna_etiqueta] if columna_etiqueta < len(datos) else None
            if etiqueta is None or es_fila_de_total(datos):
                continue
            if isinstance(etiqueta, (int, float)) and not isinstance(etiqueta, bool) and float(etiqueta).is_integer() and 1 <= etiqueta <= 31:
                dias += 1
            elif leer_anio(etiqueta):
                anios += 1
            else:
                continue
            etiquetas.append((k, etiqueta))
        if not etiquetas:
            continue
        formato = "lluvia_diaria" if dias >= anios else "lluvia_mensual"
        return LluviaAncha(i, columna_etiqueta, meses, formato, etiquetas)
    return None


def anio_de_hoja(nombre_hoja: str, filas: list[list[Any]], hasta_fila: int) -> tuple[int, int | None] | None:
    """Año de una planilla diaria: del nombre de la hoja o de un título arriba del encabezado."""
    if anio := leer_anio(nombre_hoja):
        return anio
    for fila in filas[:hasta_fila]:
        for celda in fila:
            if isinstance(celda, str) and (anio := leer_anio(celda)):
                return anio
    return None
