"""Relieve de un campo para la vista 3D: Copernicus GLO-30 leído de forma remota.

Es aparte de ``srtm.py`` a propósito: la pendiente que usa el modelo sale de SRTM, con el que se
entrenó. Esta grilla solo se dibuja.

Copernicus es un modelo de superficie: incluye árboles y construcciones, y su error es de metros.
Muestra la forma general del lote, no el detalle.
"""

from __future__ import annotations

import hashlib
import json
import logging
import math
import time
from collections.abc import Callable
from typing import Any

import numpy as np

from providers.cache import obtener_cache

logger = logging.getLogger(__name__)

Poligono = list[list[float]]  # [[lat, lon], ...]
Limites = tuple[float, float, float, float]  # sur, oeste, norte, este
LectorAlturas = Callable[[Limites], np.ndarray]

ESPACIO_RELIEVE = "relieve_campo"
VERSION_CALCULO = 1  # Subirla invalida lo guardado cuando cambia el cálculo.
CELDA_GRADOS = 1 / 3600
MARGEN_M = 60.0
METROS_POR_GRADO_LAT = 111_320.0
SUAVIZADO_CELDAS = 1.2
ANCHO_ARBOLEDA_CELDAS = 7  # ~200 m: en la llanura, un pico más angosto que esto son árboles o galpones.
DESNIVEL_LLANURA_M = 15.0  # Con más desnivel que este puede ser una sierra: no se toca.
MAX_LADO = 96  # Los campos muy grandes se simplifican: más detalle no se distingue en pantalla.
MAX_GRADOS = 0.3  # ~30 km: un contorno más grande es un error de carga, no un lote.
TIMEOUT_S = 12
INTENTOS = 4
ESPERA_REINTENTO_S = 0.3
LIMITE_REINTENTOS_S = 15.0  # Pasado este tiempo no se vuelve a intentar: el productor está esperando.

AVISO_SIN_RELIEVE = "No fue posible obtener la forma del terreno. El campo se muestra plano."
AVISO_APROXIMADO = "La forma del terreno es aproximada y puede incluir árboles y construcciones."


class RelieveNoDisponible(Exception):
    """La fuente de relieve no respondió o no cubre la zona."""


def limites_con_margen(
    poligono: Poligono, margen_m: float = MARGEN_M, celda: float = CELDA_GRADOS, desfase: float = 0.5
) -> Limites:
    """Rectángulo del campo más un margen, alineado a las celdas de la fuente.

    Las celdas de Copernicus están centradas en los segundos de arco: sus bordes caen a media celda
    (``desfase`` 0,5).
    """
    lats = [p[0] for p in poligono]
    lons = [p[1] for p in poligono]
    dlat = margen_m / METROS_POR_GRADO_LAT
    dlon = dlat / max(math.cos(math.radians(sum(lats) / len(lats))), 1e-6)

    def borde(valor: float, redondeo: Callable[[float], int]) -> float:
        return (redondeo(valor / celda - desfase) + desfase) * celda

    return (
        borde(min(lats) - dlat, math.floor),
        borde(min(lons) - dlon, math.floor),
        borde(max(lats) + dlat, math.ceil),
        borde(max(lons) + dlon, math.ceil),
    )


def dentro_del_poligono(poligono: Poligono, limites: Limites, forma: tuple[int, int]) -> np.ndarray:
    """Máscara de las celdas cuyo centro cae dentro del contorno (filas de norte a sur)."""
    sur, oeste, norte, este = limites
    filas, columnas = forma
    lat = norte - (np.arange(filas) + 0.5)[:, None] * (norte - sur) / filas
    lon = oeste + (np.arange(columnas) + 0.5)[None, :] * (este - oeste) / columnas
    dentro = np.zeros(forma, dtype=bool)
    for (lat1, lon1), (lat2, lon2) in zip(poligono, poligono[1:] + poligono[:1]):
        if lat1 == lat2:
            continue
        cruza = (lat1 > lat) != (lat2 > lat)
        dentro ^= cruza & (lon < (lon2 - lon1) * (lat - lat1) / (lat2 - lat1) + lon1)
    return dentro


def quitar_arboledas(z: np.ndarray) -> np.ndarray:
    """Baja los picos angostos de la llanura al nivel de su entorno. Los bajos quedan como están."""
    from scipy.ndimage import grey_opening

    sin_picos = grey_opening(z, size=ANCHO_ARBOLEDA_CELDAS, mode="nearest")
    return sin_picos if np.ptp(sin_picos) < DESNIVEL_LLANURA_M else z


def calcular_relieve(alturas: np.ndarray, poligono: Poligono, limites: Limites) -> dict[str, Any]:
    """Quita arboledas, suaviza el ruido, limita el tamaño y mide el desnivel dentro del contorno."""
    from scipy.ndimage import gaussian_filter, zoom

    if alturas.ndim != 2 or min(alturas.shape) < 2 or not np.isfinite(alturas).all():
        raise RelieveNoDisponible("grilla de alturas incompleta")
    z = gaussian_filter(quitar_arboledas(alturas.astype("float64")), SUAVIZADO_CELDAS, mode="nearest")
    if max(z.shape) > MAX_LADO:
        escala = MAX_LADO / max(z.shape)
        destino = [max(2, round(n * escala)) for n in z.shape]
        z = zoom(z, [d / n for d, n in zip(destino, z.shape)], order=1, grid_mode=True, mode="nearest")
    dentro = dentro_del_poligono(poligono, limites, z.shape)
    propias = z[dentro] if dentro.any() else z
    return {
        "estado": "disponible",
        "limites": [round(v, 7) for v in limites],
        "filas": z.shape[0],
        "columnas": z.shape[1],
        "alturas_m": np.round(z, 2).ravel().tolist(),
        "desnivel_m": round(float(propias.max() - propias.min()), 1),
        "advertencias": [AVISO_APROXIMADO],
    }


def _url_copernicus(lat: int, lon: int) -> str:
    ns, ew = ("N" if lat >= 0 else "S"), ("E" if lon >= 0 else "W")
    nombre = f"Copernicus_DSM_COG_10_{ns}{abs(lat):02d}_00_{ew}{abs(lon):03d}_00_DEM"
    return f"/vsicurl/https://copernicus-dem-30m.s3.amazonaws.com/{nombre}/{nombre}.tif"


def leer_recorte(urls: list[str], limites: Limites, dtype: str, nodata: float) -> np.ndarray:
    """Lee solo el recorte pedido y une los archivos si hace falta. Bloquea: llamar fuera del hilo principal.

    Reintenta acá porque GDAL no repite una descarga que se corta a la mitad.
    """
    inicio = time.monotonic()
    for intento in range(1, INTENTOS + 1):
        try:
            return _leer_una_vez(urls, limites, dtype, nodata)
        except RelieveNoDisponible as exc:
            if intento == INTENTOS or time.monotonic() - inicio > LIMITE_REINTENTOS_S:
                raise
            logger.info("Lectura cortada, se reintenta (%d de %d): %s", intento, INTENTOS, exc)
            time.sleep(ESPERA_REINTENTO_S * intento)
    raise AssertionError("inalcanzable")


def _leer_una_vez(urls: list[str], limites: Limites, dtype: str, nodata: float) -> np.ndarray:
    # Se importa acá: rasterio pesa y solo hace falta al abrir la vista de un campo.
    import rasterio
    from rasterio.merge import merge

    sur, oeste, norte, este = limites
    opciones = {
        "GDAL_DISABLE_READDIR_ON_OPEN": "EMPTY_DIR",
        "GDAL_HTTP_TIMEOUT": TIMEOUT_S,
        "GDAL_HTTP_CONNECTTIMEOUT": 5,
        # Los cortes momentáneos son comunes: se reintenta antes de darlo por perdido.
        "GDAL_HTTP_MAX_RETRY": 2,
        "GDAL_HTTP_RETRY_DELAY": 0.5,
        "GDAL_HTTP_RETRY_CODES": "ALL",
        # GDAL recuerda también las lecturas fallidas: sin esto, un corte dejaba el campo sin relieve
        # hasta reiniciar el servidor. Lo que sirve ya se guarda en la caché propia.
        "CPL_VSIL_CURL_NON_CACHED": ":".join(url.rsplit("/", 1)[0] for url in urls),
        "GDAL_CACHEMAX": 32,  # MB: el servidor tiene poca memoria
    }
    abiertos: list[Any] = []
    try:
        with rasterio.Env(**opciones):
            for url in urls:
                abiertos.append(rasterio.open(url))
            datos, _ = merge(abiertos, bounds=(oeste, sur, este, norte), nodata=nodata, dtype=dtype)
            return datos[0]
    except (rasterio.errors.RasterioError, ValueError) as exc:
        raise RelieveNoDisponible(f"{exc} ({exc.__cause__ or exc.__context__ or 'sin más detalle'})") from exc
    finally:
        for archivo in abiertos:
            archivo.close()


def leer_copernicus(limites: Limites) -> np.ndarray:
    sur, oeste, norte, este = limites
    urls = [
        _url_copernicus(lat, lon)
        for lat in range(math.floor(sur), math.floor(norte) + 1)
        for lon in range(math.floor(oeste), math.floor(este) + 1)
    ]
    return leer_recorte(urls, limites, "float32", np.nan)


def clave_contorno(poligono: Poligono, version: int) -> str:
    puntos = [[round(lat, 6), round(lon, 6)] for lat, lon in poligono]
    return f"v{version}:{hashlib.sha256(json.dumps(puntos).encode()).hexdigest()[:32]}"


def _sin_datos() -> dict[str, Any]:
    return {"estado": "sin_datos", "advertencias": [AVISO_SIN_RELIEVE]}


def obtener_relieve(poligono: Poligono | None, leer: LectorAlturas | None = None) -> dict[str, Any]:
    """Relieve del campo, desde la caché o la fuente. Si falla devuelve ``sin_datos`` y no lo guarda."""
    if not poligono or len(poligono) < 3:
        return _sin_datos()
    cache = obtener_cache()
    clave = clave_contorno(poligono, VERSION_CALCULO)
    guardado = cache.get(ESPACIO_RELIEVE, clave)
    if guardado is not None:
        return guardado

    limites = limites_con_margen(poligono)
    if limites[2] - limites[0] > MAX_GRADOS or limites[3] - limites[1] > MAX_GRADOS:
        return _sin_datos()
    try:
        relieve = calcular_relieve((leer or leer_copernicus)(limites), poligono, limites)
    except RelieveNoDisponible as exc:
        logger.warning("Relieve no disponible: %s", exc)
        return _sin_datos()
    cache.set(ESPACIO_RELIEVE, clave, relieve)
    return relieve
