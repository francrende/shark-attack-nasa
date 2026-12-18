"""Tests de labores del lote y del balance de nutrientes (sin red ni Supabase)."""

from __future__ import annotations

import itertools
from datetime import date
from types import SimpleNamespace
from unittest.mock import patch

import pytest
from fastapi.testclient import TestClient

from main import app
from routers.auth import AuthenticatedUser, get_current_user
from routers.labores import get_hoy

FIELD_ID = "11111111-1111-1111-1111-111111111111"
OTRO_FIELD_ID = "44444444-4444-4444-4444-444444444444"
USER_ID = "22222222-2222-2222-2222-222222222222"
MAIZ_ID = "33333333-3333-3333-3333-333333333333"
SOJA_ID = "33333333-3333-3333-3333-333333333334"
AJENA_ID = "33333333-3333-3333-3333-333333333399"
URL = f"/api/v1/fields/{FIELD_ID}/labores"
URL_BALANCE = f"/api/v1/fields/{FIELD_ID}/balance-nutrientes"

_ids = (f"55555555-5555-5555-5555-{n:012d}" for n in itertools.count(1))


class _Query:
    def __init__(self, db: dict, tabla: str):
        self.db, self.tabla = db, tabla
        self.filtros: list[tuple[str, str, str]] = []
        self.op, self.payload, self.unico = "select", None, False

    def select(self, *_a, **_k):
        return self

    def order(self, *_a, **_k):
        return self

    def eq(self, col, val):
        self.filtros.append(("eq", col, str(val)))
        return self

    def gte(self, col, val):
        self.filtros.append(("gte", col, str(val)))
        return self

    def lte(self, col, val):
        self.filtros.append(("lte", col, str(val)))
        return self

    def maybe_single(self):
        self.unico = True
        return self

    def insert(self, payload):
        self.op, self.payload = "insert", payload
        return self

    def update(self, payload):
        self.op, self.payload = "update", payload
        return self

    def delete(self):
        self.op = "delete"
        return self

    def _cumple(self, fila: dict) -> bool:
        for op, col, val in self.filtros:
            actual = str(fila.get(col))
            if (op == "eq" and actual != val) or (op == "gte" and actual < val) or (op == "lte" and actual > val):
                return False
        return True

    def execute(self):
        filas = self.db[self.tabla]
        match = [f for f in filas if self._cumple(f)]
        if self.op == "insert":
            fila = {"id": next(_ids), "created_at": "2026-12-15T00:00:00+00:00", "importacion_id": None, **self.payload}
            filas.append(fila)
            match = [fila]
        elif self.op == "update":
            for f in match:
                f.update(self.payload)
        elif self.op == "delete":
            self.db[self.tabla] = [f for f in filas if f not in match]
        if self.unico:
            return SimpleNamespace(data=dict(match[0]) if match else None)
        return SimpleNamespace(data=[dict(f) for f in match])


class _Cliente:
    def __init__(self, db: dict):
        self.db = db

    def table(self, nombre: str) -> _Query:
        return _Query(self.db, nombre)


def _campana(cid: str, cultivo: str, inicio: str, fin: str | None, rinde: float | None, field_id: str = FIELD_ID) -> dict:
    return {
        "id": cid, "field_id": field_id, "user_id": USER_ID, "campana": "verano", "cultivo": cultivo,
        "fecha_inicio": inicio, "fecha_fin": fin, "rinde_kg_ha": rinde, "resultado_notas": None,
        "simulacion_json": None, "cultivar": None, "created_at": "2024-09-20T00:00:00+00:00",
    }


@pytest.fixture
def cliente():
    db = {
        "fields": [{"id": FIELD_ID}, {"id": OTRO_FIELD_ID}],
        "campaigns": [
            _campana(MAIZ_ID, "maiz_temprano", "2024-09-20", "2025-03-10", 9000),
            _campana(SOJA_ID, "soja_segunda", "2025-12-10", "2026-04-25", 3200),
            _campana(AJENA_ID, "trigo", "2025-06-01", None, None, field_id=OTRO_FIELD_ID),
        ],
        "labores": [],
    }
    app.dependency_overrides[get_current_user] = lambda: AuthenticatedUser(
        id=USER_ID, email="test@ereia.ag", nombre="Test", access_token="jwt"
    )
    app.dependency_overrides[get_hoy] = lambda: date(2026, 12, 15)
    fabrica = lambda _t: _Cliente(db)  # noqa: E731
    with (
        patch("routers.labores.get_authenticated_supabase_client", fabrica),
        patch("routers.campaigns.get_authenticated_supabase_client", fabrica),
    ):
        c = TestClient(app)
        c.db = db
        yield c
    app.dependency_overrides.clear()


def test_fertilizacion_con_producto_del_catalogo_calcula_nutrientes(cliente):
    r = cliente.post(URL, json={"fecha": "2024-09-20", "tipo": "fertilizacion", "producto": "Urea", "dosis": 100, "unidad": "kg_ha", "campaign_id": MAIZ_ID})
    assert r.status_code == 201, r.text
    data = r.json()
    assert data["n_kg_ha"] == 46.0
    assert data["nutrientes_origen"] == "catalogo"
    assert data["aviso"] is None


def test_nutrientes_cargados_a_mano_no_se_pisan(cliente):
    r = cliente.post(URL, json={"fecha": "2024-09-20", "tipo": "fertilizacion", "producto": "Urea", "dosis": 100, "n_kg_ha": 40})
    assert r.status_code == 201
    assert r.json()["n_kg_ha"] == 40 and r.json()["nutrientes_origen"] == "usuario"


def test_producto_desconocido_avisa(cliente):
    r = cliente.post(URL, json={"fecha": "2024-09-20", "tipo": "fertilizacion", "producto": "Mezcla de la cooperativa", "dosis": 120, "unidad": "kg_ha"})
    assert r.status_code == 201
    assert r.json()["n_kg_ha"] is None
    assert "Mezcla de la cooperativa" in r.json()["aviso"]


def test_labor_que_no_es_fertilizacion_no_calcula_ni_avisa(cliente):
    r = cliente.post(URL, json={"fecha": "2024-10-15", "tipo": "pulverizacion", "producto": "Glifosato", "dosis": 2, "unidad": "l_ha"})
    assert r.status_code == 201
    assert r.json()["aviso"] is None and r.json()["nutrientes_origen"] is None


def test_campana_de_otro_lote_422(cliente):
    r = cliente.post(URL, json={"fecha": "2025-07-01", "tipo": "siembra", "campaign_id": AJENA_ID})
    assert r.status_code == 422
    assert cliente.db["labores"] == []


def test_lote_inexistente_404(cliente):
    r = cliente.post("/api/v1/fields/99999999-9999-9999-9999-999999999999/labores", json={"fecha": "2025-07-01", "tipo": "siembra"})
    assert r.status_code == 404


def test_campos_desconocidos_422(cliente):
    assert cliente.post(URL, json={"fecha": "2025-07-01", "tipo": "siembra", "color": "rojo"}).status_code == 422


def test_listar_filtra_por_campana_y_fechas(cliente):
    cliente.post(URL, json={"fecha": "2024-09-20", "tipo": "siembra", "campaign_id": MAIZ_ID})
    cliente.post(URL, json={"fecha": "2025-12-10", "tipo": "siembra", "campaign_id": SOJA_ID})
    assert len(cliente.get(URL).json()) == 2
    assert [l["fecha"] for l in cliente.get(URL, params={"campaign_id": SOJA_ID}).json()] == ["2025-12-10"]
    assert [l["fecha"] for l in cliente.get(URL, params={"desde": "2025-01-01"}).json()] == ["2025-12-10"]
    assert [l["fecha"] for l in cliente.get(URL, params={"hasta": "2025-01-01"}).json()] == ["2024-09-20"]


def test_editar_dosis_recalcula_nutrientes_del_catalogo(cliente):
    labor = cliente.post(URL, json={"fecha": "2024-09-20", "tipo": "fertilizacion", "producto": "Urea", "dosis": 100}).json()
    r = cliente.patch(f"{URL}/{labor['id']}", json={"dosis": 200})
    assert r.status_code == 200, r.text
    assert r.json()["n_kg_ha"] == 92.0


def test_editar_dosis_no_pisa_nutrientes_del_usuario(cliente):
    labor = cliente.post(URL, json={"fecha": "2024-09-20", "tipo": "fertilizacion", "producto": "Urea", "dosis": 100, "n_kg_ha": 40}).json()
    r = cliente.patch(f"{URL}/{labor['id']}", json={"dosis": 200})
    assert r.json()["n_kg_ha"] == 40


def test_editar_vacio_400_e_inexistente_404(cliente):
    labor = cliente.post(URL, json={"fecha": "2024-09-20", "tipo": "siembra"}).json()
    assert cliente.patch(f"{URL}/{labor['id']}", json={}).status_code == 400
    assert cliente.patch(f"{URL}/55555555-5555-5555-5555-999999999999", json={"notas": "x"}).status_code == 404


def test_borrar_labor(cliente):
    labor = cliente.post(URL, json={"fecha": "2024-09-20", "tipo": "siembra"}).json()
    assert cliente.delete(f"{URL}/{labor['id']}").status_code == 204
    assert cliente.db["labores"] == []
    assert cliente.delete(f"{URL}/{labor['id']}").status_code == 404


def test_balance_con_dos_cosechas_coincide_con_calculo_a_mano(cliente):
    # Urea 150 kg/ha (69 kg N) antes de sembrar, sin campaña, y MAP 100 kg/ha (11 N, 22,7 P) a la siembra.
    cliente.post(URL, json={"fecha": "2024-08-01", "tipo": "fertilizacion", "producto": "Urea", "dosis": 150})
    cliente.post(URL, json={"fecha": "2024-09-20", "tipo": "fertilizacion", "producto": "MAP", "dosis": 100, "campaign_id": MAIZ_ID})
    r = cliente.get(URL_BALANCE)
    assert r.status_code == 200, r.text
    data = r.json()
    # Maíz 9 t/ha: 80 − 135 = −55 N; 22,7 − 27 = −4,3 P. Soja 3,2 t/ha: 132 − 176 = −44 N; −17,6 P.
    assert data["acumulado"]["n_balance"] == pytest.approx(-99.0, abs=0.1)
    assert data["acumulado"]["p_balance"] == pytest.approx(-21.9, abs=0.1)
    assert data["fertilizacion_cargada"] is True
    assert data["field_id"] == FIELD_ID
    assert data["fuentes"]


def test_balance_sin_fertilizacion_lo_dice(cliente):
    data = cliente.get(URL_BALANCE).json()
    assert data["fertilizacion_cargada"] is False
    assert "No hay fertilizaciones cargadas" in data["explicacion"]


def test_balance_lote_ajeno_404(cliente):
    assert cliente.get("/api/v1/fields/99999999-9999-9999-9999-999999999999/balance-nutrientes").status_code == 404
