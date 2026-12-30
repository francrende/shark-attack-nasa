"""Actualización diaria de los precios de los granos, en segundo plano.

Revisa cada hora si ya se consultó hoy y, si no, consulta. La marca del día se guarda en la misma
caché que los precios, así que un reinicio de Render no repite la consulta. Si una fuente falla, la
marca no se escribe y se reintenta en la hora siguiente; mientras tanto vale el último precio.

Usa la misma bandera que la caché persistente (``CACHE_PERSISTENTE``): los tests no salen a la red.
"""

from __future__ import annotations

import asyncio
import logging
from collections.abc import Awaitable, Callable
from datetime import date, datetime, timedelta, timezone
from typing import Any

import httpx

from providers.cache import obtener_cache
from providers.precios_granos import ESPACIO_PRECIOS, PreciosNoDisponibles, actualizar_precios

logger = logging.getLogger(__name__)

# Deja terminar el arranque y evita consultar en cada recarga de `uvicorn --reload`.
RETARDO_INICIAL_S = 30.0
INTERVALO_S = 3600.0
CLAVE_ULTIMA_CONSULTA = "_ultima_consulta"
HORA_ARGENTINA = timezone(timedelta(hours=-3))

_tarea: asyncio.Task[None] | None = None


def hoy_argentina() -> date:
    return datetime.now(HORA_ARGENTINA).date()


async def actualizar_si_hace_falta(
    hoy: date, actualizar: Callable[..., Awaitable[Any]] = actualizar_precios
) -> bool:
    """Consulta si hoy todavía no se consultó. Devuelve si quedó todo al día."""
    cache = obtener_cache()
    if cache.get(ESPACIO_PRECIOS, CLAVE_ULTIMA_CONSULTA) == hoy.isoformat():
        return True
    try:
        async with httpx.AsyncClient() as cliente:
            await actualizar(cliente, hoy)
    except PreciosNoDisponibles as exc:
        logger.warning("precios: actualización incompleta, se reintenta en una hora (%s)", exc)
        return False
    cache.set(ESPACIO_PRECIOS, CLAVE_ULTIMA_CONSULTA, hoy.isoformat())
    logger.info("precios: actualizados")
    return True


async def _bucle() -> None:
    await asyncio.sleep(RETARDO_INICIAL_S)
    while True:
        try:
            await actualizar_si_hace_falta(hoy_argentina())
        except Exception:  # noqa: BLE001 - un error inesperado no puede cortar la tarea
            logger.exception("precios: error inesperado al actualizar")
        await asyncio.sleep(INTERVALO_S)


def iniciar_actualizacion_precios(settings: Any) -> None:
    """Arranca la tarea (desde el ``lifespan``), después de configurar la caché."""
    global _tarea
    if getattr(settings, "cache_persistente", True) and _tarea is None:
        _tarea = asyncio.create_task(_bucle(), name="actualizacion_precios")


async def detener_actualizacion_precios() -> None:
    global _tarea
    if _tarea is None:
        return
    _tarea.cancel()
    try:
        await _tarea
    except asyncio.CancelledError:
        pass
    _tarea = None
