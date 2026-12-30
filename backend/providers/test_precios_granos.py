"""Tests del precio actual de los granos (sin red)."""

from __future__ import annotations

import asyncio
import json
from datetime import date, timedelta

import httpx
import pytest

from providers import precios_granos as p
from providers.cache import CacheMemoria

HOY = date(2026, 12, 30)
ROSARIO, BAHIA, QUEQUEN, ROSARIO_SUR = 23, 20, 19, 24


def _dias(n: int, valor: float = 300_000.0, ultimo: date = date(2026, 12, 29)) -> dict[date, float]:
    return {ultimo - timedelta(days=i): valor for i in range(n)}


class Fuentes:
    """SIO y el Banco Central falsos. ``sio`` es ``{(producto, puerto): {fecha: pesos}}``."""

    def __init__(self, sio=None, por_defecto=None, dolar=1500.0, estado_sio=None, estado_bcra=200):
        self.sio, self.por_defecto = sio or {}, por_defecto or {}
        self.dolar, self.estado_sio, self.estado_bcra = dolar, estado_sio or {}, estado_bcra
        self.consultas: list[tuple[int, int]] = []
        self.pausas: list[float] = []

    def __call__(self, pedido: httpx.Request) -> httpx.Response:
        if pedido.url.host == "api.bcra.gob.ar":
            desde = date.fromisoformat(pedido.url.params["fechadesde"])
            fechas = [desde + timedelta(days=i) for i in range((HOY - desde).days + 1)]
            return httpx.Response(self.estado_bcra, json={"results": [
                {"fecha": f.isoformat(), "detalle": [{"tipoCotizacion": self.dolar}]} for f in fechas if f.weekday() < 5
            ]})
        cosas = json.loads(pedido.url.params["cosas"])
        assert cosas["fechaDesde"] == "30/12/2026" and cosas["fechaHasta"] == "30/11/2026"
        clave = (int(cosas["producto"]), int(cosas["puerto"]))
        self.consultas.append(clave)
        if clave[0] in self.estado_sio:
            return httpx.Response(self.estado_sio[clave[0]])
        filas = self.sio.get(clave, self.por_defecto)
        if not filas:
            return httpx.Response(200, text='"0"')
        return httpx.Response(200, json={"promedios": [
            {"fecha_concertacion": f.isoformat(), "valor": str(int(v))} for f, v in filas.items()
        ]})

    async def dormir(self, segundos: float) -> None:
        self.pausas.append(segundos)

    def actualizar(self, cache):
        async def correr():
            async with httpx.AsyncClient(transport=httpx.MockTransport(self)) as cliente:
                return await p.actualizar_precios(cliente, HOY, cache=cache, dormir=self.dormir)

        return asyncio.run(correr())


def test_guarda_los_seis_granos_en_dolares():
    cache = CacheMemoria()
    precios = Fuentes(por_defecto=_dias(8)).actualizar(cache)
    assert precios.keys() == p.PRODUCTOS_SIO.keys()
    assert p.precio_de_hoy("maiz", HOY, cache=cache) == p.PrecioGrano(200.0, date(2026, 12, 29), "Rosario Norte", 5)


def test_consulta_de_a_uno_con_pausa_y_solo_rosario_si_alcanza():
    f = Fuentes(por_defecto=_dias(5))
    f.actualizar(CacheMemoria())
    assert [puerto for _, puerto in f.consultas] == [ROSARIO] * 6
    assert f.pausas == [p.PAUSA_S] * 5


def test_con_pocas_jornadas_usa_el_puerto_con_mas_operaciones():
    cebada = p.PRODUCTOS_SIO["cebada"]
    f = Fuentes(
        {(cebada, ROSARIO): _dias(1), (cebada, BAHIA): _dias(15, 285_000), (cebada, QUEQUEN): _dias(3), (cebada, ROSARIO_SUR): {}},
        por_defecto=_dias(5),
    )
    precio = f.actualizar(CacheMemoria())["cebada"]
    assert (precio.puerto, precio.usd_t, precio.jornadas) == ("Bahía Blanca", 190.0, 5)


def test_si_ningun_puerto_supera_a_rosario_queda_rosario():
    girasol = p.PRODUCTOS_SIO["girasol"]
    f = Fuentes({(girasol, puerto): _dias(2) for puerto in (ROSARIO, BAHIA, QUEQUEN, ROSARIO_SUR)}, por_defecto=_dias(5))
    precio = f.actualizar(CacheMemoria())["girasol"]
    assert (precio.puerto, precio.jornadas) == ("Rosario Norte", 2)


def test_la_mediana_no_se_mueve_con_un_valor_raro_ni_usa_jornadas_viejas():
    fechas = sorted(_dias(6))
    valores = dict(zip(fechas, [900.0, 200.0, 201.0, 199.0, 950.0, 200.0]))
    precio = p.resumir(valores, "Rosario Norte")
    assert precio is not None and precio.usd_t == 200.0 and precio.fecha == fechas[-1]


def test_un_feriado_usa_el_dolar_del_dia_habil_anterior():
    viernes, domingo = date(2026, 12, 25), date(2026, 12, 27)
    dolar = {date(2026, 12, 24): 1500.0, date(2026, 12, 28): 1600.0}
    assert p.a_dolares({viernes: 300_000.0, domingo: 300_000.0}, dolar) == {viernes: 200.0, domingo: 200.0}
    assert p.a_dolares({date(2026, 12, 23): 300_000.0}, dolar) == {}


def test_si_falla_un_grano_guarda_los_demas_y_conserva_el_anterior():
    cache = CacheMemoria()
    Fuentes(por_defecto=_dias(5)).actualizar(cache)
    maiz = p.PRODUCTOS_SIO["maiz"]
    with pytest.raises(p.PreciosNoDisponibles, match="maiz"):
        Fuentes(por_defecto=_dias(5, 450_000), estado_sio={maiz: 429}).actualizar(cache)
    assert p.precio_de_hoy("maiz", HOY, cache=cache).usd_t == 200.0
    assert p.precio_de_hoy("soja", HOY, cache=cache).usd_t == 300.0


def test_sin_dolar_no_toca_nada():
    cache = CacheMemoria()
    f = Fuentes(por_defecto=_dias(5), estado_bcra=500)
    with pytest.raises(p.PreciosNoDisponibles, match="bcra"):
        f.actualizar(cache)
    assert f.consultas == [] and p.precio_de_hoy("maiz", HOY, cache=cache) is None


def test_un_grano_sin_operaciones_no_es_una_falla():
    cache = CacheMemoria()
    sorgo = p.PRODUCTOS_SIO["sorgo"]
    sin_operaciones = {(sorgo, puerto): {} for puerto in (ROSARIO, BAHIA, QUEQUEN, ROSARIO_SUR)}
    precios = Fuentes(sin_operaciones | {(1, ROSARIO): _dias(5)}, por_defecto=_dias(5)).actualizar(cache)
    assert "sorgo" not in precios and p.precio_de_hoy("sorgo", HOY, cache=cache) is None


@pytest.mark.parametrize("cuerpo", ["<html></html>", '{"otra": 1}', '{"promedios": [{"fecha": 1}]}', "null"])
def test_un_cambio_de_formato_de_sio_se_informa(cuerpo):
    async def correr():
        transporte = httpx.MockTransport(lambda _: httpx.Response(200, text=cuerpo))
        async with httpx.AsyncClient(transport=transporte) as cliente:
            await p.cotizaciones_sio(cliente, 1, ROSARIO, HOY - timedelta(days=30), HOY)

    with pytest.raises(p.PreciosNoDisponibles):
        asyncio.run(correr())


def test_un_precio_viejo_no_se_usa():
    cache = CacheMemoria()
    Fuentes(por_defecto=_dias(5)).actualizar(cache)
    assert p.precio_de_hoy("maiz", date(2027, 1, 28), cache=cache) is not None  # 30 días
    assert p.precio_de_hoy("maiz", date(2027, 1, 29), cache=cache) is None


def test_las_dos_sojas_son_el_mismo_grano():
    assert p.grano_de("soja_primera") == p.grano_de("soja_segunda") == "soja"
    assert p.grano_de("maiz") == "maiz"
