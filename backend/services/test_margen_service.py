"""Tests del margen bruto por cultivo (sin red)."""

from __future__ import annotations

import json

import pytest

from ml.departamentos import DEPARTAMENTOS_JSON
from services import margen_service as m

ROSARIO = "82084"
DATOS = m.cargar_costos()
CELDAS = [
    (region, cultivo) for region, d in DATOS["regiones"].items() for cultivo in d["cultivos"]
]
# El informe publica mal el ingreso de esta celda: tiene su propio test.
MAL_PUBLICADA = ("sudoeste_ba_sur_lp", "soja_segunda")


def _costos(cultivo: str, region: str) -> m.CostosCultivo:
    """Costos por región, sin pasar por un departamento."""
    departamento = next(c for c, r in m.cargar_regiones().items() if r == region)
    costos = m.costos_de("maiz_tardio" if cultivo == "maiz" else cultivo, departamento)
    assert isinstance(costos, m.CostosCultivo)
    return costos


@pytest.mark.parametrize(("region", "cultivo"), [c for c in CELDAS if c != MAL_PUBLICADA])
def test_reproduce_el_margen_publicado(region, cultivo):
    fila = DATOS["regiones"][region]["cultivos"][cultivo]
    precio = DATOS["precios_cosecha"][cultivo]["usd_t"]
    margen = m.margen_bruto_usd_ha(fila["rinde_t_ha"] * 1000, precio, _costos(cultivo, region))
    assert margen == pytest.approx(fila["margen_publicado_usd_ha"], abs=2.0)


def test_estan_las_12_regiones_y_83_celdas():
    assert len(DATOS["regiones"]) == 12
    assert len(CELDAS) == 12 * 7 - 1  # falta cebada en el norte de Santa Fe


def test_la_soja_de_segunda_del_sudoeste_no_usa_el_ingreso_mal_publicado():
    fila = DATOS["regiones"]["sudoeste_ba_sur_lp"]["cultivos"]["soja_segunda"]
    margen = m.margen_bruto_usd_ha(1770, 360.0, _costos("soja_segunda", MAL_PUBLICADA[0]))
    assert margen == pytest.approx(225.8, abs=0.5)
    assert fila["margen_publicado_usd_ha"] == 323.7


def test_todos_los_departamentos_tienen_region():
    departamentos = json.loads(DEPARTAMENTOS_JSON.read_text(encoding="utf-8"))
    regiones = m.cargar_regiones()
    assert regiones.keys() == departamentos.keys()
    assert set(regiones.values()) == DATOS["regiones"].keys()


@pytest.mark.parametrize(
    ("region", "cultivo", "publicado"),
    [
        ("nucleo_norte", "maiz", 648.0),
        ("nucleo_norte", "trigo", 259.2),
        ("nucleo_norte", "soja_segunda", 388.8),
        ("sudoeste_ba_sur_lp", "trigo", 216.0),
        ("entre_rios", "soja_primera", 252.0),
    ],
)
def test_los_quintales_y_la_proporcion_dan_el_alquiler_publicado(region, cultivo, publicado):
    c = _costos(cultivo, region)
    precio_soja = DATOS["precios_cosecha"]["soja_primera"]["usd_t"]
    assert c.alquiler_qq_soja_ha / 10 * precio_soja * c.alquiler_proporcion == pytest.approx(publicado, abs=1.0)


@pytest.mark.parametrize(
    ("cultivo", "departamento", "motivo"),
    [
        ("vicia_cobertura", ROSARIO, m.MOTIVO_COBERTURA),
        ("avena_cobertura", ROSARIO, m.MOTIVO_COBERTURA),
        ("camelina", ROSARIO, m.MOTIVO_SIN_COSTOS),
        ("maiz_tardio", None, m.MOTIVO_FUERA_DE_ZONA),
        ("maiz_tardio", "99999", m.MOTIVO_FUERA_DE_ZONA),
    ],
)
def test_sin_costos_devuelve_el_motivo(cultivo, departamento, motivo):
    assert m.costos_de(cultivo, departamento) == motivo


def test_cebada_en_el_norte_de_santa_fe_queda_sin_margen():
    departamento = next(c for c, r in m.cargar_regiones().items() if r == "norte_santa_fe")
    assert m.costos_de("cebada", departamento) == m.MOTIVO_SIN_COSTOS_ZONA


def test_escenarios_redondeados_y_en_orden():
    costos = _costos("soja_primera", "nucleo_norte")
    r = m.margen_por_escenario({"anio_malo": 2500, "esperado": 3450, "anio_bueno": 4100, "normal": 3400}, 360.0, costos)
    assert r.keys() == {"anio_malo", "esperado", "anio_bueno"}
    assert r["anio_malo"] < r["esperado"] < r["anio_bueno"]
    assert all(v % 5 == 0 for v in r.values())


def test_un_escenario_sin_rinde_queda_sin_margen():
    costos = _costos("soja_primera", "nucleo_norte")
    r = m.margen_por_escenario({"anio_malo": None, "esperado": 3450, "anio_bueno": None}, 360.0, costos)
    assert r["anio_malo"] is None and r["anio_bueno"] is None and r["esperado"] is not None


def test_el_margen_puede_ser_negativo_y_sin_cosecha_se_pierden_los_gastos():
    costos = _costos("maiz", "nucleo_norte")
    assert m.margen_bruto_usd_ha(0, 205.5, costos) == pytest.approx(-610.4)


def test_avisa_costo_compartido_del_maiz_y_rinde_muy_distinto():
    maiz = _costos("maiz", "nucleo_norte")  # rinde del informe: 7,85 t/ha
    assert m.advertencias("maiz_tardio", 7800, maiz) == [m.AVISO_MAIZ]
    assert m.advertencias("maiz_temprano", 5000, maiz) == [m.AVISO_MAIZ, m.AVISO_RINDE]
    assert m.advertencias("sorgo", None, _costos("sorgo", "nucleo_norte")) == []
