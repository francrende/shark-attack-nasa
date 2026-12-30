"""Tests de los registros del lote y de la ficha (sin red ni Supabase)."""

from __future__ import annotations

from datetime import date
from unittest.mock import patch

import pytest
from fastapi.testclient import TestClient

from main import app
from routers.auth import AuthenticatedUser, get_current_user
from routers.labores import get_hoy
from routers.supabase_falso import ClienteFalso

FIELD_ID = "11111111-1111-1111-1111-111111111111"
OTRO_FIELD_ID = "44444444-4444-4444-4444-444444444444"
USER_ID = "22222222-2222-2222-2222-222222222222"
CAMPANA_ID = "33333333-3333-3333-3333-333333333333"
AJENA_ID = "33333333-3333-3333-3333-333333333399"
BASE = f"/api/v1/fields/{FIELD_ID}"

EJEMPLOS = {
    "analisis-suelo": ("analisis_suelo", {"fecha": "2025-08-10", "profundidad_desde_cm": 0, "profundidad_hasta_cm": 20, "p_ppm": 12.5, "materia_organica_pct": 3.1, "ph": 6.2}, {"p_ppm": 15}),
    "humedad": ("mediciones_humedad", {"fecha": "2025-09-01", "profundidad_desde_cm": 0, "profundidad_hasta_cm": 100, "agua_util_mm": 110}, {"agua_util_mm": 95}),
    "lluvias": ("lluvias", {"fecha": "2025-10-05", "mm": 32}, {"mm": 30}),
    "gastos": ("gastos", {"fecha": "2025-10-01", "categoria": "semilla", "monto": 85, "moneda": "USD", "por_hectarea": True}, {"monto": 90}),
    "registros": ("registros", {"fecha": "2025-11-20", "tipo": "monitoreo de plagas", "datos": {"chinches_por_metro": 2}}, {"titulo": "Monitoreo R3"}),
}


def _campana(cid, field_id=FIELD_ID, **cambios):
    c = {
        "id": cid, "field_id": field_id, "user_id": USER_ID, "campana": "verano", "cultivo": "soja_primera",
        "fecha_inicio": "2025-11-10", "fecha_fin": None, "rinde_kg_ha": None, "resultado_notas": None,
        "simulacion_json": None, "cultivar": None, "created_at": "2025-11-10T00:00:00+00:00",
    }
    c.update(cambios)
    return c


def _lote(field_id, hectareas=None):
    return {
        "id": field_id, "user_id": USER_ID, "nombre": "San Martín", "lat": -33.0, "lon": -61.0,
        "hectareas": hectareas, "suelo_advertencias": [], "topo_advertencias": [],
        "created_at": "2024-01-01T00:00:00+00:00",
    }


@pytest.fixture
def cliente():
    db = {
        "fields": [_lote(FIELD_ID, hectareas=100), _lote(OTRO_FIELD_ID)],
        "campaigns": [_campana(CAMPANA_ID), _campana(AJENA_ID, field_id=OTRO_FIELD_ID)],
        **{tabla: [] for tabla, _, _ in EJEMPLOS.values()},
        "labores": [],
    }
    app.dependency_overrides[get_current_user] = lambda: AuthenticatedUser(
        id=USER_ID, email="test@ereia.ag", nombre="Test", access_token="jwt"
    )
    app.dependency_overrides[get_hoy] = lambda: date(2025, 12, 15)
    fabrica = lambda _t: ClienteFalso(db)  # noqa: E731
    with (
        patch("routers.registros.get_authenticated_supabase_client", fabrica),
        patch("routers.campaigns.get_authenticated_supabase_client", fabrica),
        patch("routers.labores.get_authenticated_supabase_client", fabrica),
        patch("routers.ficha.get_authenticated_supabase_client", fabrica),
    ):
        c = TestClient(app)
        c.db = db
        yield c
    app.dependency_overrides.clear()


@pytest.mark.parametrize("ruta", list(EJEMPLOS))
def test_crud_completo(cliente, ruta):
    tabla, cuerpo, cambio = EJEMPLOS[ruta]
    r = cliente.post(f"{BASE}/{ruta}", json=cuerpo)
    assert r.status_code == 201, r.text
    registro = r.json()
    assert registro["field_id"] == FIELD_ID and registro["user_id"] == USER_ID

    assert [x["id"] for x in cliente.get(f"{BASE}/{ruta}").json()] == [registro["id"]]

    r = cliente.patch(f"{BASE}/{ruta}/{registro['id']}", json=cambio)
    assert r.status_code == 200, r.text
    clave, valor = next(iter(cambio.items()))
    assert r.json()[clave] == valor

    assert cliente.delete(f"{BASE}/{ruta}/{registro['id']}").status_code == 204
    assert cliente.db[tabla] == []
    assert cliente.delete(f"{BASE}/{ruta}/{registro['id']}").status_code == 404


@pytest.mark.parametrize("ruta", list(EJEMPLOS))
def test_lote_ajeno_o_inexistente_404(cliente, ruta):
    _, cuerpo, _ = EJEMPLOS[ruta]
    otro = "/api/v1/fields/99999999-9999-9999-9999-999999999999"
    assert cliente.post(f"{otro}/{ruta}", json=cuerpo).status_code == 404
    assert cliente.get(f"{otro}/{ruta}").status_code == 404


@pytest.mark.parametrize("ruta", list(EJEMPLOS))
def test_campana_de_otro_lote_422(cliente, ruta):
    tabla, cuerpo, _ = EJEMPLOS[ruta]
    r = cliente.post(f"{BASE}/{ruta}", json={**cuerpo, "campaign_id": AJENA_ID})
    assert r.status_code == 422
    assert cliente.db[tabla] == []


def test_campana_del_lote_se_acepta(cliente):
    r = cliente.post(f"{BASE}/gastos", json={**EJEMPLOS["gastos"][1], "campaign_id": CAMPANA_ID})
    assert r.status_code == 201 and r.json()["campaign_id"] == CAMPANA_ID


def test_misma_lluvia_no_se_duplica_y_actualiza_el_valor(cliente):
    assert cliente.post(f"{BASE}/lluvias", json={"fecha": "2025-10-05", "mm": 32}).status_code == 201
    r = cliente.post(f"{BASE}/lluvias", json={"fecha": "2025-10-05", "mm": 35})
    assert r.status_code == 200
    assert [l["mm"] for l in cliente.db["lluvias"]] == [35]
    # Otra fuente el mismo día es otro registro.
    assert cliente.post(f"{BASE}/lluvias", json={"fecha": "2025-10-05", "mm": 30, "fuente": "estacion"}).status_code == 201
    assert len(cliente.db["lluvias"]) == 2


def test_total_del_mes_se_reemplaza_y_no_pisa_la_lluvia_del_dia(cliente):
    url = f"{BASE}/lluvias"
    assert cliente.post(url, json={"fecha": "2026-01-31", "mm": 12}).status_code == 201
    total = cliente.post(url, json={"fecha": "2026-01-10", "mm": 90, "fuente": "Mensual"})
    assert total.status_code == 201
    assert (total.json()["fecha"], total.json()["fuente"]) == ("2026-01-31", "total_mensual")
    assert cliente.post(url, json={"fecha": "2026-01-20", "mm": 95, "fuente": "total_mensual"}).status_code == 200
    assert sorted(l["mm"] for l in cliente.get(url).json()) == [12, 95]


def test_campos_desconocidos_van_a_extra(cliente):
    r = cliente.post(f"{BASE}/analisis-suelo", json={"fecha": "2025-08-10", "p_ppm": 12, "Boro (ppm)": 0.4})
    assert r.status_code == 201, r.text
    assert r.json()["extra"] == {"Boro (ppm)": 0.4}


def test_editar_extra_suma_sin_borrar_lo_anterior(cliente):
    registro = cliente.post(f"{BASE}/analisis-suelo", json={"fecha": "2025-08-10", "boro": 0.4}).json()
    r = cliente.patch(f"{BASE}/analisis-suelo/{registro['id']}", json={"cobre": 1.1})
    assert r.json()["extra"] == {"boro": 0.4, "cobre": 1.1}


@pytest.mark.parametrize(
    ("ruta", "cuerpo"),
    [
        ("analisis-suelo", {"fecha": "2025-08-10", "ph": 15}),
        ("analisis-suelo", {"fecha": "2025-08-10", "profundidad_desde_cm": 20, "profundidad_hasta_cm": 0}),
        ("lluvias", {"fecha": "2025-10-05", "mm": -1}),
        ("lluvias", {"fecha": "2025-10-05"}),
        ("gastos", {"fecha": "2025-10-01", "categoria": "viajes", "monto": 10, "moneda": "USD"}),
        ("gastos", {"fecha": "2025-10-01", "categoria": "semilla", "monto": 10, "moneda": "EUR"}),
        ("registros", {"fecha": "2025-11-20", "tipo": ""}),
    ],
)
def test_datos_invalidos_422(cliente, ruta, cuerpo):
    assert cliente.post(f"{BASE}/{ruta}", json=cuerpo).status_code == 422


def test_editar_vacio_400(cliente):
    registro = cliente.post(f"{BASE}/lluvias", json={"fecha": "2025-10-05", "mm": 32}).json()
    assert cliente.patch(f"{BASE}/lluvias/{registro['id']}", json={}).status_code == 400


def test_listar_filtra_por_fechas(cliente):
    for fecha in ("2025-09-01", "2025-10-01", "2025-11-01"):
        cliente.post(f"{BASE}/lluvias", json={"fecha": fecha, "mm": 10})
    fechas = [l["fecha"] for l in cliente.get(f"{BASE}/lluvias", params={"desde": "2025-09-15", "hasta": "2025-10-15"}).json()]
    assert fechas == ["2025-10-01"]


# --- Ficha del lote --------------------------------------------------------------------------


def test_ficha_junta_todo_en_una_respuesta(cliente):
    for ruta, (_, cuerpo, _) in EJEMPLOS.items():
        assert cliente.post(f"{BASE}/{ruta}", json=cuerpo).status_code == 201
    cliente.post(f"{BASE}/labores", json={"fecha": "2025-11-10", "tipo": "siembra", "campaign_id": CAMPANA_ID})
    cliente.post(f"{BASE}/lluvias", json={"fecha": "2025-12-01", "mm": 20})

    r = cliente.get(f"{BASE}/ficha")
    assert r.status_code == 200, r.text
    ficha = r.json()
    assert ficha["lote"]["nombre"] == "San Martín"
    assert ficha["campana_en_curso"]["id"] == CAMPANA_ID
    assert ficha["cantidades"] == {
        "campanas": 1, "labores": 1, "analisis_suelo": 1, "mediciones_humedad": 1,
        "lluvias": 2, "gastos": 1, "registros": 1,
    }
    assert ficha["suelo"]["ultimo_analisis"]["p_ppm"] == 12.5
    assert ficha["lluvias"]["mm_ultimos_30_dias"] == 20
    assert ficha["lluvias"]["mm_campana_en_curso"] == 20
    assert ficha["gastos"]["totales"] == [
        {"campaign_id": None, "moneda": "USD", "categoria": "semilla", "total_lote": 8500.0, "por_ha": 85.0, "cantidad": 1}
    ]
    assert ficha["registros"]["por_tipo"] == {"monitoreo de plagas": 1}
    assert ficha["balance_nutrientes"]["field_id"] == FIELD_ID
    assert ficha["datos_faltantes"] == []


def test_ficha_de_lote_vacio_dice_que_falta(cliente):
    cliente.db["campaigns"] = []
    ficha = cliente.get(f"{BASE}/ficha").json()
    assert ficha["campana_en_curso"] is None
    assert any("análisis de suelo" in f for f in ficha["datos_faltantes"])
    assert any("lluvias" in f for f in ficha["datos_faltantes"])
    assert ficha["lluvias"]["mm_ultimos_30_dias"] is None


def test_ficha_de_lote_ajeno_404(cliente):
    assert cliente.get("/api/v1/fields/99999999-9999-9999-9999-999999999999/ficha").status_code == 404
