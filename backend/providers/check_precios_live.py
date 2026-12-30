"""Verificación opcional contra SIO Granos y el Banco Central reales (requiere red, tarda cerca de un minuto).

Uso (desde backend/):  python -m providers.check_precios_live
No escribe en Supabase: usa la caché en memoria.
"""

import asyncio
import time
from datetime import date

import httpx

from providers.cache import CacheMemoria
from providers.precios_granos import (
    PRODUCTOS_SIO,
    PreciosNoDisponibles,
    actualizar_precios,
    precio_de_hoy,
)


async def main() -> None:
    cache, hoy, t0 = CacheMemoria(), date.today(), time.perf_counter()
    async with httpx.AsyncClient() as cliente:
        try:
            await actualizar_precios(cliente, hoy, cache=cache)
        except PreciosNoDisponibles as exc:
            print(f"⚠ {exc}")
    for grano in PRODUCTOS_SIO:
        p = precio_de_hoy(grano, hoy, cache=cache)
        detalle = f"{p.usd_t:>6} USD/t  {p.fecha}  {p.puerto} ({p.jornadas} jornadas)" if p else "sin precio"
        print(f"{grano:<8} {detalle}")
    print(f"{time.perf_counter() - t0:.0f} s")


if __name__ == "__main__":
    asyncio.run(main())
