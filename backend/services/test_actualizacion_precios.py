"""Tests de la actualización diaria de precios (sin red)."""

from __future__ import annotations

import asyncio
from datetime import date
from types import SimpleNamespace

import pytest

from providers.cache import CacheMemoria, configurar_cache, obtener_cache
from providers.cache_supabase import ESPACIOS_PRECARGA
from providers.precios_granos import ESPACIO_PRECIOS, PreciosNoDisponibles
from services import actualizacion_precios as a

LUNES, MARTES = date(2026, 12, 28), date(2026, 12, 29)


@pytest.fixture(autouse=True)
def _cache_limpia():
    previa = obtener_cache()
    configurar_cache(CacheMemoria())
    yield
    configurar_cache(previa)


def _contador(falla: bool = False):
    dias: list[date] = []

    async def actualizar(_cliente, hoy):
        dias.append(hoy)
        if falla:
            raise PreciosNoDisponibles("sin actualizar: maiz")

    return dias, actualizar


def test_consulta_una_sola_vez_por_dia():
    dias, actualizar = _contador()

    async def correr():
        for hoy in (LUNES, LUNES, MARTES):
            assert await a.actualizar_si_hace_falta(hoy, actualizar)

    asyncio.run(correr())
    assert dias == [LUNES, MARTES]


def test_si_falla_vuelve_a_intentar_el_mismo_dia():
    dias, actualizar = _contador(falla=True)

    async def correr():
        assert not await a.actualizar_si_hace_falta(LUNES, actualizar)
        assert not await a.actualizar_si_hace_falta(LUNES, actualizar)

    asyncio.run(correr())
    assert dias == [LUNES, LUNES]


def test_los_precios_sobreviven_a_un_reinicio():
    assert ESPACIO_PRECIOS in ESPACIOS_PRECARGA


def test_con_la_cache_persistente_apagada_no_arranca():
    async def correr():
        a.iniciar_actualizacion_precios(SimpleNamespace(cache_persistente=False))
        return a._tarea

    assert asyncio.run(correr()) is None


def test_un_error_inesperado_no_corta_la_tarea_y_se_puede_detener(monkeypatch):
    intentos: list[date] = []

    async def romper(hoy):
        intentos.append(hoy)
        raise RuntimeError("inesperado")

    monkeypatch.setattr(a, "actualizar_si_hace_falta", romper)
    monkeypatch.setattr(a, "RETARDO_INICIAL_S", 0.0)
    monkeypatch.setattr(a, "INTERVALO_S", 0.0)

    async def correr():
        a.iniciar_actualizacion_precios(SimpleNamespace(cache_persistente=True))
        while len(intentos) < 3:
            await asyncio.sleep(0)
        await a.detener_actualizacion_precios()

    asyncio.run(asyncio.wait_for(correr(), 5))
    assert a._tarea is None
