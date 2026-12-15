"""Tests del balance de N y P (funciones puras, sin red)."""

from __future__ import annotations

from datetime import date

import pytest

from ml.nutrientes import (
    asignar_labores_a_campanas,
    buscar_fertilizante,
    calcular_balance,
    cargar_coeficientes,
    nutrientes_de_fertilizante,
)

HOY = date(2026, 12, 15)


def _campana(cid: str, cultivo: str, inicio: str, fin: str | None, rinde: float | None, campana: str = "verano") -> dict:
    return {"id": cid, "cultivo": cultivo, "campana": campana, "fecha_inicio": inicio, "fecha_fin": fin, "rinde_kg_ha": rinde}


def _fert(fecha: str, n: float | None, p: float | None, campaign_id: str | None = None) -> dict:
    return {"tipo": "fertilizacion", "fecha": fecha, "n_kg_ha": n, "p_kg_ha": p, "campaign_id": campaign_id}


# --- Catálogo de fertilizantes -------------------------------------------------------------


@pytest.mark.parametrize(
    ("producto", "clave"),
    [
        ("Urea", "urea"),
        ("urea 46%", "urea"),
        ("MAP 11-52-0", "fosfato_monoamonico"),
        ("Fosfato monoamónico", "fosfato_monoamonico"),
        ("DAP", "fosfato_diamonico"),
        ("SA", "sulfato_de_amonio"),
        ("UAN 32", "uan"),
    ],
)
def test_buscar_fertilizante_por_sinonimo(producto, clave):
    encontrado = buscar_fertilizante(producto)
    assert encontrado is not None and encontrado[0] == clave


@pytest.mark.parametrize("producto", ["sales minerales", "fertilizante x", "", None])
def test_buscar_fertilizante_desconocido(producto):
    assert buscar_fertilizante(producto) is None


def test_urea_100_kg_aporta_46_de_n():
    assert nutrientes_de_fertilizante("Urea", 100, "kg_ha") == {"n_kg_ha": 46.0, "p_kg_ha": 0.0, "k_kg_ha": 0.0, "s_kg_ha": 0.0}


def test_map_convierte_p2o5_a_fosforo_elemental():
    r = nutrientes_de_fertilizante("MAP", 100, "kg_ha")
    assert r["n_kg_ha"] == 11.0
    assert r["p_kg_ha"] == 22.7  # 52 % de P2O5 × 0,4364


def test_liquido_en_litros_usa_densidad():
    assert nutrientes_de_fertilizante("UAN", 100, "l_ha")["n_kg_ha"] == 42.2  # 132 kg × 32 %


def test_solido_en_litros_no_se_calcula():
    assert nutrientes_de_fertilizante("Urea", 100, "l_ha") is None


def test_toneladas_por_hectarea():
    assert nutrientes_de_fertilizante("yeso", 0.5, "t_ha")["s_kg_ha"] == 90.0


# --- Asignación de labores ----------------------------------------------------------------


def test_labor_sin_campana_va_a_la_de_siembra_mas_cercana_incluida_presiembra():
    campanas = [_campana("maiz", "maiz_temprano", "2024-09-20", "2025-03-10", 9000)]
    por, sin = asignar_labores_a_campanas(campanas, [_fert("2024-08-01", 69, 0)], HOY)
    assert len(por["maiz"]) == 1 and sin == []


def test_labor_fuera_de_toda_campana_queda_sin_asignar():
    campanas = [_campana("maiz", "maiz_temprano", "2024-09-20", "2025-03-10", 9000)]
    por, sin = asignar_labores_a_campanas(campanas, [_fert("2024-05-01", 69, 0)], HOY)
    assert por == {} and len(sin) == 1


def test_solo_cuentan_las_fertilizaciones():
    campanas = [_campana("maiz", "maiz_temprano", "2024-09-20", "2025-03-10", 9000)]
    pulverizacion = {"tipo": "pulverizacion", "fecha": "2024-10-01", "campaign_id": "maiz"}
    por, sin = asignar_labores_a_campanas(campanas, [pulverizacion], HOY)
    assert por == {} and sin == []


# --- Balance --------------------------------------------------------------------------------


def _lote_ejemplo() -> tuple[list[dict], list[dict]]:
    campanas = [
        _campana("viejo", "maiz_temprano", "2019-09-20", "2020-03-01", 8000),  # fuera del período
        _campana("maiz", "maiz_temprano", "2024-09-20", "2025-03-10", 9000),
        _campana("trigo", "trigo", "2025-06-01", "2025-12-01", None, "invierno"),
        _campana("soja", "soja_segunda", "2025-12-10", "2026-04-25", 3200),
        _campana("camelina", "camelina", "2026-05-20", "2026-11-20", 1200, "invierno"),
    ]
    labores = [
        _fert("2024-08-01", 69.0, 0.0),  # urea 150 kg/ha antes de sembrar, sin campaña
        _fert("2024-09-20", 11.0, 22.7, campaign_id="maiz"),  # MAP 100 kg/ha a la siembra
    ]
    return campanas, labores


def test_balance_coincide_con_calculo_a_mano():
    campanas, labores = _lote_ejemplo()
    r = calcular_balance(campanas, labores, HOY)
    por_id = {c["campaign_id"]: c for c in r["campanas"]}
    assert list(por_id) == ["maiz", "soja"]

    # Maíz 9 t/ha: exporta 9 × 15 = 135 kg N y 9 × 3 = 27 kg P; se aplicaron 80 kg N y 22,7 kg P.
    maiz = por_id["maiz"]
    assert maiz["n_exportado"] == pytest.approx(135.0, abs=0.1)
    assert maiz["n_aplicado"] == pytest.approx(80.0, abs=0.1)
    assert maiz["n_balance"] == pytest.approx(-55.0, abs=0.1)
    assert maiz["p_balance"] == pytest.approx(-4.3, abs=0.1)
    assert maiz["fertilizacion_cargada"] is True

    # Soja 3,2 t/ha: exporta 176 kg N y 17,6 kg P; fija 3,2 × 75 × 0,55 = 132 kg N.
    soja = por_id["soja"]
    assert soja["n_fijado"] == pytest.approx(132.0, abs=0.1)
    assert soja["n_balance"] == pytest.approx(-44.0, abs=0.1)
    assert soja["p_balance"] == pytest.approx(-17.6, abs=0.1)
    assert soja["fertilizacion_cargada"] is False

    assert r["acumulado"]["n_balance"] == pytest.approx(-99.0, abs=0.1)
    assert r["acumulado"]["p_balance"] == pytest.approx(-21.9, abs=0.1)
    assert r["fertilizacion_cargada"] is True
    assert r["desde"] == date(2024, 9, 20)
    assert r["hasta"] == date(2026, 4, 25)


def test_campanas_excluidas_con_motivo():
    campanas, labores = _lote_ejemplo()
    motivos = {e["campaign_id"]: e["motivo"] for e in calcular_balance(campanas, labores, HOY)["campanas_excluidas"]}
    assert motivos == {
        "trigo": "La campaña no tiene rinde cargado.",
        "camelina": "No hay valores de referencia para este cultivo.",
    }


def test_campana_en_curso_se_excluye():
    r = calcular_balance([_campana("soja", "soja_primera", "2026-11-10", None, None)], [], HOY)
    assert r["campanas"] == []
    assert r["campanas_excluidas"][0]["motivo"] == "La campaña sigue en curso."


def test_sin_fertilizacion_cargada_lo_dice():
    campanas = [_campana("maiz", "maiz_temprano", "2024-09-20", "2025-03-10", 9000)]
    r = calcular_balance(campanas, [], HOY)
    assert r["fertilizacion_cargada"] is False
    assert "No hay fertilizaciones cargadas" in r["explicacion"]
    assert r["acumulado"]["n_balance"] == pytest.approx(-135.0)


def test_sin_campanas_explica_que_falta():
    r = calcular_balance([], [], HOY)
    assert r["campanas"] == []
    assert "Todavía no hay campañas cerradas" in r["explicacion"]


def test_vicia_de_cobertura_fija_y_no_exporta():
    campanas = [_campana("vicia", "vicia_cobertura", "2026-04-01", "2026-09-15", None, "invierno")]
    r = calcular_balance(campanas, [], HOY)
    vicia = r["campanas"][0]
    assert vicia["n_exportado"] == 0.0 and vicia["n_fijado"] == 80.0 and vicia["n_balance"] == 80.0


def test_fertilizacion_sin_nutrientes_genera_advertencia():
    campanas = [_campana("maiz", "maiz_temprano", "2024-09-20", "2025-03-10", 9000)]
    r = calcular_balance(campanas, [_fert("2024-09-20", None, None, campaign_id="maiz")], HOY)
    assert any("no tienen cantidad" in a for a in r["advertencias"])


def test_explicacion_en_lenguaje_de_productor():
    campanas, labores = _lote_ejemplo()
    texto = calcular_balance(campanas, labores, HOY)["explicacion"]
    assert "nitrógeno" in texto and "fósforo" in texto and "agrónomo" in texto
    assert " N " not in texto and " P " not in texto


def test_cada_coeficiente_tiene_fuente_citada():
    coef = cargar_coeficientes()
    for cultivo, info in coef["cultivos"].items():
        if "n_exporta_kg_t" in info:
            assert info["fuente"] in coef["fuentes"], cultivo
        if "fraccion_n_fijado" in info or "n_fijado_kg_ha" in info:
            assert info["fuente_fijacion"] in coef["fuentes"], cultivo


def test_coeficientes_cubren_los_cultivos_de_grano_del_sistema():
    from schemas import CULTIVOS_VALIDOS

    coef = cargar_coeficientes()
    sin_coef = {c for c in CULTIVOS_VALIDOS if c not in coef["cultivos"]}
    # Camelina no tiene valores de referencia confiables en las fuentes elegidas.
    assert sin_coef == {"camelina"}
