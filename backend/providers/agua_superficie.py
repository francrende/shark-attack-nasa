"""Agua en superficie que vio el satélite en un campo: JRC Global Surface Water (Landsat, 1984-2021).

Cada celda de unos 30 m dice en qué porcentaje de las imágenes sin nubes había agua. Se le escapan los
charcos chicos, los que duran pocos días y el agua tapada por el cultivo: en la prueba de Pergamino no
había registrado agua en 4 de cada 10 lotes donde imágenes recientes sí la mostraban. Por eso se
informa dónde **se vio** agua y nunca dónde "no se encharca".
"""

from __future__ import annotations

import logging
import math
from collections.abc import Callable
from typing import Any

import numpy as np

from providers.cache import obtener_cache
from providers.relieve import (
    MAX_GRADOS,
    Limites,
    Poligono,
    RelieveNoDisponible,
    clave_contorno,
    dentro_del_poligono,
    leer_recorte,
    limites_con_margen,
)

logger = logging.getLogger(__name__)

LectorAgua = Callable[[Limites], np.ndarray]

ESPACIO_AGUA = "agua_campo"
VERSION_CALCULO = 1
CELDA_GRADOS = 0.00025
MARGEN_M = 30.0
SIN_OBSERVACION = 255
MAX_LADO = 128
DESDE_ANIO, HASTA_ANIO = 1984, 2021

AVISO_SIN_AGUA = "No fue posible consultar el registro de agua del satélite."


def _url_agua(lat_norte: int, lon_oeste: int) -> str:
    lat = f"{abs(lat_norte)}{'N' if lat_norte >= 0 else 'S'}"
    lon = f"{abs(lon_oeste)}{'E' if lon_oeste >= 0 else 'W'}"
    return (
        "/vsicurl/https://storage.googleapis.com/global-surface-water/downloads2021/occurrence/"
        f"occurrence_{lon}_{lat}v1_4_2021.tif"
    )


def leer_agua_historica(limites: Limites) -> np.ndarray:
    """Los archivos cubren 10° × 10° y se nombran por su esquina noroeste."""
    sur, oeste, norte, este = limites
    urls = [
        _url_agua(lat, lon)
        for lat in range(math.ceil(sur / 10) * 10, math.ceil(norte / 10) * 10 + 1, 10)
        for lon in range(math.floor(oeste / 10) * 10, math.floor(este / 10) * 10 + 1, 10)
    ]
    return leer_recorte(urls, limites, "uint8", SIN_OBSERVACION)


def calcular_agua(frecuencia: np.ndarray, poligono: Poligono, limites: Limites) -> dict[str, Any]:
    if frecuencia.ndim != 2 or frecuencia.size == 0:
        raise RelieveNoDisponible("grilla de agua vacía")
    f = np.where(frecuencia > 100, 0, frecuencia).astype(int)
    dentro = dentro_del_poligono(poligono, limites, f.shape)
    propias = f[dentro] if dentro.any() else f
    superficie = round(float((propias > 0).mean() * 100), 1)
    paso = math.ceil(max(f.shape) / MAX_LADO)
    if paso > 1:
        # Al simplificar un campo grande se guarda el máximo: un bajo chico no puede desaparecer.
        filas, columnas = (math.ceil(n / paso) * paso for n in f.shape)
        f = np.pad(f, ((0, filas - f.shape[0]), (0, columnas - f.shape[1])))
        sur, oeste, norte, este = limites
        limites = (norte - filas * CELDA_GRADOS, oeste, norte, oeste + columnas * CELDA_GRADOS)
        f = f.reshape(filas // paso, paso, columnas // paso, paso).max(axis=(1, 3))
    return {
        "estado": "disponible",
        "desde_anio": DESDE_ANIO,
        "hasta_anio": HASTA_ANIO,
        "limites": [round(v, 7) for v in limites],
        "filas": f.shape[0],
        "columnas": f.shape[1],
        "frecuencia_pct": f.ravel().tolist(),
        "superficie_pct": superficie,
        "advertencias": [],
    }


def _sin_datos() -> dict[str, Any]:
    return {"estado": "sin_datos", "advertencias": [AVISO_SIN_AGUA]}


def obtener_agua(poligono: Poligono | None, leer: LectorAgua | None = None) -> dict[str, Any]:
    """Agua vista en el campo, desde la caché o la fuente. Si falla devuelve ``sin_datos`` y no lo guarda."""
    if not poligono or len(poligono) < 3:
        return _sin_datos()
    cache = obtener_cache()
    clave = clave_contorno(poligono, VERSION_CALCULO)
    guardado = cache.get(ESPACIO_AGUA, clave)
    if guardado is not None:
        return guardado

    limites = limites_con_margen(poligono, MARGEN_M, CELDA_GRADOS, desfase=0.0)
    if limites[2] - limites[0] > MAX_GRADOS or limites[3] - limites[1] > MAX_GRADOS:
        return _sin_datos()
    try:
        agua = calcular_agua((leer or leer_agua_historica)(limites), poligono, limites)
    except RelieveNoDisponible as exc:
        logger.warning("Agua histórica no disponible: %s", exc)
        return _sin_datos()
    cache.set(ESPACIO_AGUA, clave, agua)
    return agua
