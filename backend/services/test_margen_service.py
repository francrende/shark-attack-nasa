"""Tests del margen bruto por cultivo (sin red)."""

from __future__ import annotations

import json
from datetime import date

import pytest

from ml.departamentos import DEPARTAMENTOS_JSON
from providers.precios_granos import PrecioGrano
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


# --- Precios y respuesta de la API ---

VERANO, INVIERNO = date(2026, 12, 30), date(2027, 3, 1)  # días en que se planifica cada campaña
RINDE = {"anio_malo": 2500.0, "esperado": 3400.0, "anio_bueno": 4100.0, "normal": 3400.0, "motivo_sin_dato": None}


def _precios(**usd_t: float) -> dict[str, PrecioGrano]:
    return {g: PrecioGrano(v, date(2026, 12, 29), "Rosario Norte", 5) for g, v in usd_t.items()}


def _item(cultivo: str, campana: str, hoy: date, precios, **extra) -> dict:
    return {"cultivo": cultivo, "margen": m.margen_de_cultivo(cultivo, ROSARIO, RINDE, campana, hoy, precios)} | extra


@pytest.mark.parametrize(
    ("campana", "hoy", "anio"),
    [
        ("verano", date(2026, 8, 20), 2027),
        ("verano", date(2026, 12, 30), 2027),
        ("verano", date(2027, 2, 10), 2027),
        ("invierno", date(2027, 2, 20), 2028),
        ("invierno", date(2027, 8, 10), 2028),
    ],
)
def test_anio_de_cosecha(campana, hoy, anio):
    assert m.anio_de_cosecha(campana, hoy) == anio


def test_el_precio_a_cosecha_de_otra_campana_no_se_usa():
    assert m.precio_a_cosecha("soja_primera", "verano", VERANO)["entrega"] == "2027-05"
    assert m.precio_a_cosecha("cebada", "invierno", date(2026, 6, 1))["entrega"] == "2027-01"
    assert m.precio_a_cosecha("cebada", "invierno", INVIERNO) is None


def test_margen_con_los_dos_precios_y_los_datos_del_alquiler():
    r = m.margen_de_cultivo("soja_segunda", ROSARIO, RINDE, "verano", VERANO, _precios(soja=353.0))
    assert r["a_cosecha"]["precio"]["fecha"] == date(2026, 9, 30)
    assert r["a_cosecha"]["precio_soja_usd_t"] == 360.0 and r["hoy"]["precio_soja_usd_t"] == 353.0
    assert r["hoy"]["esperado_usd_ha"] < r["a_cosecha"]["esperado_usd_ha"]
    assert (r["alquiler_referencia_qq_soja_ha"], r["alquiler_proporcion"]) == (18.0, 0.6)
    assert r["motivo_sin_dato"] is None


@pytest.mark.parametrize(
    ("cultivo", "rinde", "motivo"),
    [
        ("vicia_cobertura", None, m.MOTIVO_COBERTURA),
        ("trigo", {"esperado": None, "motivo_sin_dato": "Pocas campañas."}, "Pocas campañas."),
        ("trigo", None, m.MOTIVO_SIN_RINDE),
        ("trigo", RINDE, m.MOTIVO_SIN_PRECIO),
    ],
)
def test_sin_margen_dice_el_motivo(cultivo, rinde, motivo):
    r = m.margen_de_cultivo(cultivo, ROSARIO, rinde, "invierno", INVIERNO, {})
    assert r["motivo_sin_dato"] == motivo
    assert not r.get("a_cosecha") and not r.get("hoy")


def test_compara_a_cosecha_si_todos_tienen_ese_precio():
    items = [_item(c, "verano", VERANO, _precios(soja=353.0, maiz=180.0)) for c in ("soja_primera", "maiz_tardio")]
    assert m.precio_para_comparar(items) == "a_cosecha"


def test_si_a_uno_le_falta_el_precio_a_cosecha_se_comparan_con_el_de_hoy():
    precios = _precios(soja=353.0, trigo=204.5, cebada=179.5)
    trigo, cebada = (_item(c, "invierno", INVIERNO, precios) for c in ("trigo", "cebada"))
    trigo["margen"]["a_cosecha"] = trigo["margen"]["hoy"]  # como si A3 publicara el del trigo
    assert m.precio_para_comparar([trigo, cebada]) == "hoy"


def test_un_cultivo_que_no_se_puede_sembrar_o_sin_margen_no_define_la_comparacion():
    precios = _precios(soja=353.0, maiz=180.0)
    soja = _item("soja_primera", "verano", VERANO, precios)
    maiz = _item("maiz_temprano", "verano", VERANO, precios, motivo_no_sembrable="Ya pasó la fecha.")
    maiz["margen"]["a_cosecha"] = None
    vicia = _item("vicia_cobertura", "invierno", INVIERNO, precios)
    assert m.precio_para_comparar([soja, maiz, vicia]) == "a_cosecha"
    assert m.precio_para_comparar([vicia]) is None


def test_agregar_margen_no_cambia_el_orden_ni_el_puntaje():
    ranking = [{"cultivo": c, "score_final": s, "rinde_kg_ha": RINDE} for c, s in (("sorgo", 60.0), ("soja_primera", 70.0))]
    respuesta = {"departamento_referencia": {"codigo": ROSARIO}, "ranking_cultivos": ranking}
    m.agregar_margen(respuesta, "verano", VERANO, _precios(soja=353.0))
    assert [(i["cultivo"], i["score_final"]) for i in ranking] == [("sorgo", 60.0), ("soja_primera", 70.0)]


def test_fuera_de_la_zona_ningun_cultivo_tiene_margen():
    respuesta = {"departamento_referencia": None, "ranking_cultivos": [{"cultivo": "sorgo", "rinde_kg_ha": None}]}
    m.agregar_margen(respuesta, "verano", VERANO, {})
    assert respuesta["ranking_cultivos"][0]["margen"] == {"motivo_sin_dato": m.MOTIVO_FUERA_DE_ZONA}
    assert respuesta["precio_para_comparar"] is None
