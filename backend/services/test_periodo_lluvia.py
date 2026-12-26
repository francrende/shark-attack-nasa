"""Tests del período de las lluvias cargadas: día, semana y mes (funciones puras)."""

from __future__ import annotations

from datetime import date

import pytest

from services.ficha_lote import resumir_lluvias
from services.periodo_lluvia import lluvia_por_dia, normalizar_fuente

HOY = date(2026, 3, 15)


def _lluvia(fecha: str, mm: float, fuente: str = "pluviometro") -> dict:
    return {"fecha": fecha, "mm": mm, "fuente": fuente}


def _total(lluvias: list[dict]) -> float:
    return round(sum(lluvia_por_dia(lluvias, HOY).values()), 6)


@pytest.mark.parametrize("texto, esperado", [
    ("Mensual", "total_mensual"),
    ("total de la semana", "total_semanal"),
    ("total_semanal", "total_semanal"),
    ("Por día", "pluviometro"),
    ("Estación INTA", "Estación INTA"),
])
def test_normalizar_fuente(texto, esperado):
    assert normalizar_fuente(texto) == esperado


def test_total_de_la_semana_cubre_los_siete_dias_que_terminan_en_la_fecha():
    por_dia = lluvia_por_dia([_lluvia("2026-03-03", 14, "total_semanal")], HOY)
    assert (min(por_dia), max(por_dia), len(por_dia)) == (date(2026, 2, 25), date(2026, 3, 3), 7)
    assert set(por_dia.values()) == {2.0}


def test_un_total_incluye_los_dias_y_semanas_ya_cargados():
    dia = _lluvia("2026-02-10", 30)
    semana = _lluvia("2026-02-12", 40, "total_semanal")
    mes = _lluvia("2026-02-28", 90, "total_mensual")
    assert _total([dia, semana]) == 40
    assert _total([dia, semana, mes]) == 90
    assert lluvia_por_dia([dia, semana, mes], HOY)[date(2026, 2, 10)] == 30


def test_si_los_dias_suman_mas_que_el_total_valen_los_dias():
    assert _total([_lluvia("2026-02-10", 50), _lluvia("2026-02-20", 40), _lluvia("2026-02-28", 60, "total_mensual")]) == 90


def test_total_del_mes_en_curso_no_llega_al_futuro():
    r = resumir_lluvias([_lluvia("2026-03-31", 30, "total_mensual")], HOY, inicio_campana=date(2026, 3, 6))
    assert r["fecha_ultimo_registro"] == HOY
    assert r["mm_ultimos_30_dias"] == 30
    assert r["mm_campana_en_curso"] == 20  # del 6 al 15: 10 de los 15 días
    assert r["por_mes"] == [{"mes": "2026-03", "mm": 30}]


def test_semana_entre_dos_meses_se_reparte():
    r = resumir_lluvias([_lluvia("2026-03-03", 14, "total_semanal")], HOY, inicio_campana=None)
    assert r["por_mes"] == [{"mes": "2026-02", "mm": 8}, {"mes": "2026-03", "mm": 6}]


def test_mes_sin_lluvia_medido_es_cero_y_no_sin_dato():
    r = resumir_lluvias([_lluvia("2026-02-28", 0, "total_mensual")], HOY, inicio_campana=None)
    assert r["por_mes"] == [{"mes": "2026-02", "mm": 0}]
