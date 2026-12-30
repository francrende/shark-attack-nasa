"""Tests de los resúmenes de la ficha del lote (funciones puras)."""

from __future__ import annotations

from datetime import date

import pytest

from services.ficha_lote import campana_en_curso, datos_faltantes, items_de_carga, resumir_gastos, resumir_lluvias

HOY = date(2026, 3, 15)


def _lluvia(fecha: str, mm: float) -> dict:
    return {"fecha": fecha, "mm": mm}


def _gasto(monto: float, por_ha: bool, moneda: str = "USD", categoria: str = "semilla", campaign_id: str | None = None) -> dict:
    return {"fecha": "2025-10-01", "monto": monto, "por_hectarea": por_ha, "moneda": moneda, "categoria": categoria, "campaign_id": campaign_id}


def test_campana_en_curso_es_la_abierta_mas_reciente():
    campanas = [
        {"id": "a", "fecha_inicio": "2024-11-01", "fecha_fin": "2025-04-01"},
        {"id": "b", "fecha_inicio": "2025-06-01", "fecha_fin": None},
        {"id": "c", "fecha_inicio": "2025-12-01", "fecha_fin": None},
    ]
    assert campana_en_curso(campanas)["id"] == "c"
    assert campana_en_curso([campanas[0]]) is None


def test_lluvias_recientes_de_campana_y_por_mes():
    lluvias = [
        _lluvia("2025-03-10", 50),  # fuera de los 12 meses
        _lluvia("2025-04-02", 10),
        _lluvia("2026-02-20", 30),
        _lluvia("2026-03-01", 12),
        _lluvia("2026-03-14", 8),
    ]
    r = resumir_lluvias(lluvias, HOY, inicio_campana=date(2026, 2, 1))
    assert r["mm_ultimos_30_dias"] == 50  # 30 + 12 + 8
    assert r["mm_campana_en_curso"] == 50
    assert r["por_mes"] == [{"mes": "2025-04", "mm": 10}, {"mes": "2026-02", "mm": 30}, {"mes": "2026-03", "mm": 20}]
    assert r["fecha_ultimo_registro"] == date(2026, 3, 14)
    assert r["ultimas"][0]["fecha"] == "2026-03-14"


def test_sin_registros_no_es_cero():
    r = resumir_lluvias([_lluvia("2025-06-01", 10)], HOY, inicio_campana=None)
    assert r["mm_ultimos_30_dias"] is None
    assert r["mm_campana_en_curso"] is None


def test_gastos_por_ha_y_total_con_superficie():
    totales, advertencias = resumir_gastos([_gasto(85, True), _gasto(1500, False)], hectareas=50)
    assert totales["totales"] == [
        {"campaign_id": None, "moneda": "USD", "categoria": "semilla", "total_lote": 5750.0, "por_ha": 115.0, "cantidad": 2}
    ]
    assert advertencias == []


def test_gastos_no_mezclan_monedas():
    totales, _ = resumir_gastos([_gasto(85, True, "USD"), _gasto(90000, True, "ARS")], hectareas=10)
    assert {(t["moneda"], t["por_ha"]) for t in totales["totales"]} == {("USD", 85.0), ("ARS", 90000.0)}


def test_gastos_sin_superficie_dejan_vacio_lo_que_no_se_puede_calcular():
    totales, advertencias = resumir_gastos([_gasto(85, True)], hectareas=None)
    t = totales["totales"][0]
    assert t["por_ha"] == 85.0 and t["total_lote"] is None
    assert advertencias


@pytest.mark.parametrize(
    ("cantidades", "esperado"),
    [
        ({}, "análisis de suelo"),
        ({"analisis_suelo": 1}, "lluvias"),
    ],
)
def test_datos_faltantes(cantidades, esperado):
    faltan = datos_faltantes({"hectareas": 100}, [], cantidades)
    assert any(esperado in f for f in faltan)


def test_campana_cosechada_sin_rinde_se_pide():
    faltan = datos_faltantes({"hectareas": 100}, [{"fecha_fin": "2025-04-01", "rinde_kg_ha": None}], {})
    assert any("sin rinde" in f for f in faltan)


def test_items_de_carga_distinguen_pendiente_de_cargado():
    items = {i["codigo"]: i for i in items_de_carga({"hectareas": 100}, [], {"lluvias": 3})}
    assert items["lluvias"]["completo"] and items["lluvias"]["detalle"] is None
    assert not items["gastos"]["completo"] and items["gastos"]["detalle"]
    assert "rindes" not in items  # sin cosechas no se pide el rinde


def test_items_de_carga_incluyen_el_rinde_si_hubo_cosecha():
    cosechada = {"fecha_fin": "2025-04-01", "rinde_kg_ha": 3500}
    items = {i["codigo"]: i["completo"] for i in items_de_carga({}, [cosechada], {})}
    assert items["rindes"] and items["campanas"] and not items["superficie"]
