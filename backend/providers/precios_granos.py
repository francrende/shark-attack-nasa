"""Precio actual de los granos en dólares por tonelada.

- **SIO Granos** (Secretaría de Agricultura): promedio en pesos de las operaciones declaradas, por
  grano, puerto y jornada. Es la dirección interna de su monitor web: puede cambiar sin aviso.
- **Banco Central:** dólar oficial de cada día hábil.

El precio es la mediana de las últimas 5 jornadas con operaciones en Rosario Norte. Si ahí no hay
suficientes, se usa el puerto con más jornadas.

``actualizar_precios`` es lo único que usa la red y corre en segundo plano una vez por día
(``services/actualizacion_precios.py``). El resto del backend lee lo guardado con ``precio_de_hoy``.
"""

from __future__ import annotations

import asyncio
import json
import logging
import statistics
from collections.abc import Awaitable, Callable, Mapping
from dataclasses import asdict, dataclass
from datetime import date, timedelta
from typing import Any

import httpx

from providers.cache import Cache, obtener_cache

logger = logging.getLogger(__name__)

URL_SIO = "https://monitorsiogranos.magyp.gob.ar/v5_ajax/cuadrosCotizaciones_min.php"
URL_BCRA = "https://api.bcra.gob.ar/estadisticascambiarias/v1.0/Cotizaciones/USD"
ESPACIO_PRECIOS = "precios_granos"

# Mismos nombres que `costos_regionales.json`; la soja de primera y la de segunda valen lo mismo.
PRODUCTOS_SIO = {"trigo": 1, "maiz": 2, "sorgo": 3, "cebada": 7, "girasol": 17, "soja": 18}
PUERTO_REFERENCIA = (23, "Rosario Norte")
OTROS_PUERTOS = ((20, "Bahía Blanca"), (19, "Quequén"), (24, "Rosario Sur"))

JORNADAS = 5
VIGENCIA_DIAS = 30
MARGEN_DOLAR_DIAS = 10  # feriados largos: hace falta un dólar anterior a la primera jornada
# SIO responde 429 si las consultas llegan juntas.
PAUSA_S = 6.0
TIMEOUT_S = 20.0

Dormir = Callable[[float], Awaitable[None]]


class PreciosNoDisponibles(Exception):
    """SIO o el Banco Central no respondieron como se esperaba."""


@dataclass(frozen=True)
class PrecioGrano:
    usd_t: float
    fecha: date  # última jornada con operaciones
    puerto: str
    jornadas: int  # cuántas entraron en la mediana


def grano_de(cultivo_informe: str) -> str:
    """Grano que se vende: las dos sojas son la misma."""
    return "soja" if cultivo_informe.startswith("soja") else cultivo_informe


# --- Fuentes ----------------------------------------------------------------------------------


async def _pedir_json(cliente: httpx.AsyncClient, url: str, params: dict[str, str]) -> Any:
    try:
        respuesta = await cliente.get(url, params=params, timeout=TIMEOUT_S)
        respuesta.raise_for_status()
        return respuesta.json()
    except (httpx.HTTPError, ValueError) as exc:
        raise PreciosNoDisponibles(f"{httpx.URL(url).host}: {type(exc).__name__}") from exc


async def cotizaciones_sio(
    cliente: httpx.AsyncClient, producto: int, puerto: int, desde: date, hasta: date
) -> dict[date, float]:
    """Promedio en pesos por tonelada de cada jornada con operaciones. Vacío si no hubo."""
    consulta = {
        # Al revés de lo que dicen los nombres: `fechaDesde` es la fecha más nueva.
        "fechaDesde": hasta.strftime("%d/%m/%Y"),
        "fechaHasta": desde.strftime("%d/%m/%Y"),
        "producto": str(producto),
        "puerto": str(puerto),
    }
    datos = await _pedir_json(cliente, URL_SIO, {"cosas": json.dumps(consulta, separators=(",", ":"))})
    if datos in ("0", 0):
        return {}
    try:
        filas = {date.fromisoformat(f["fecha_concertacion"]): float(f["valor"]) for f in datos["promedios"]}
    except (KeyError, TypeError, ValueError) as exc:
        raise PreciosNoDisponibles("SIO Granos cambió el formato de la respuesta") from exc
    return {f: v for f, v in filas.items() if v > 0 and desde <= f <= hasta}


async def dolar_oficial(cliente: httpx.AsyncClient, desde: date, hasta: date) -> dict[date, float]:
    """Pesos por dólar de cada día hábil."""
    params = {"fechadesde": desde.isoformat(), "fechahasta": hasta.isoformat(), "limit": "100"}
    datos = await _pedir_json(cliente, URL_BCRA, params)
    try:
        dolar = {
            date.fromisoformat(r["fecha"]): float(r["detalle"][0]["tipoCotizacion"])
            for r in datos["results"]
            if r["detalle"]
        }
    except (KeyError, IndexError, TypeError, ValueError) as exc:
        raise PreciosNoDisponibles("El Banco Central cambió el formato de la respuesta") from exc
    dolar = {f: v for f, v in dolar.items() if v > 0}
    if not dolar:
        raise PreciosNoDisponibles("El Banco Central no devolvió cotizaciones")
    return dolar


# --- Cálculo ----------------------------------------------------------------------------------


def a_dolares(pesos: Mapping[date, float], dolar: Mapping[date, float]) -> dict[date, float]:
    """Pasa cada jornada con el dólar de ese día o del último día hábil anterior."""
    salida = {}
    for fecha, valor in pesos.items():
        anteriores = [f for f in dolar if f <= fecha]
        if anteriores:
            salida[fecha] = valor / dolar[max(anteriores)]
    return salida


def resumir(jornadas_usd: Mapping[date, float], puerto: str) -> PrecioGrano | None:
    ultimas = sorted(jornadas_usd)[-JORNADAS:]
    if not ultimas:
        return None
    mediana = statistics.median(jornadas_usd[f] for f in ultimas)
    return PrecioGrano(usd_t=round(mediana, 1), fecha=ultimas[-1], puerto=puerto, jornadas=len(ultimas))


# --- Actualización y lectura ------------------------------------------------------------------


async def actualizar_precios(
    cliente: httpx.AsyncClient,
    hoy: date,
    *,
    cache: Cache | None = None,
    dormir: Dormir = asyncio.sleep,
) -> dict[str, PrecioGrano]:
    """Consulta los 6 granos, de a uno y con pausa, y guarda los que se pudieron calcular.

    Un grano que falla o no tiene operaciones conserva su precio anterior.

    Raises:
        PreciosNoDisponibles: si no hay dólar o si falló algún grano (los demás ya quedaron guardados).
    """
    cache = cache or obtener_cache()
    desde = hoy - timedelta(days=VIGENCIA_DIAS)
    dolar = await dolar_oficial(cliente, desde - timedelta(days=MARGEN_DOLAR_DIAS), hoy)
    precios: dict[str, PrecioGrano] = {}
    fallas: list[str] = []
    primera = True

    async def consultar(producto: int, puerto: int) -> dict[date, float]:
        nonlocal primera
        if not primera:
            await dormir(PAUSA_S)
        primera = False
        return a_dolares(await cotizaciones_sio(cliente, producto, puerto, desde, hoy), dolar)

    for grano, producto in PRODUCTOS_SIO.items():
        try:
            codigo, nombre = PUERTO_REFERENCIA
            mejor, puerto_mejor = await consultar(producto, codigo), nombre
            if len(mejor) < JORNADAS:
                for codigo, nombre in OTROS_PUERTOS:
                    otro = await consultar(producto, codigo)
                    if len(otro) > len(mejor):
                        mejor, puerto_mejor = otro, nombre
        except PreciosNoDisponibles as exc:
            logger.warning("precios: no se pudo actualizar %s (%s)", grano, exc)
            fallas.append(grano)
            continue
        precio = resumir(mejor, puerto_mejor)
        if precio is None:
            logger.info("precios: %s sin operaciones en los últimos %d días", grano, VIGENCIA_DIAS)
            continue
        precios[grano] = precio
        cache.set(ESPACIO_PRECIOS, grano, asdict(precio) | {"fecha": precio.fecha.isoformat()})
    if fallas:
        raise PreciosNoDisponibles(f"sin actualizar: {', '.join(fallas)}")
    return precios


def precios_de_hoy(hoy: date, *, cache: Cache | None = None) -> dict[str, PrecioGrano]:
    """``precio_de_hoy`` de todos los granos que tienen uno vigente."""
    precios = {g: precio_de_hoy(g, hoy, cache=cache) for g in PRODUCTOS_SIO}
    return {g: p for g, p in precios.items() if p is not None}


def precio_de_hoy(grano: str, hoy: date, *, cache: Cache | None = None) -> PrecioGrano | None:
    """Último precio guardado, sin red. ``None`` si no hay o si tiene más de 30 días."""
    datos = (cache or obtener_cache()).get(ESPACIO_PRECIOS, grano)
    if datos is None:
        return None
    precio = PrecioGrano(**(datos | {"fecha": date.fromisoformat(datos["fecha"])}))
    return precio if (hoy - precio.fecha).days <= VIGENCIA_DIAS else None
