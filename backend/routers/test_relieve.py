"""Tests de ``GET /api/v1/fields/{field_id}/relieve`` y ``/agua`` (sin red ni base real)."""

from unittest.mock import patch
from uuid import uuid4

import numpy as np
import pytest
from fastapi.testclient import TestClient

from main import app
from providers.cache import CacheMemoria, configurar_cache, obtener_cache
from routers.auth import AuthenticatedUser
from routers.fields import get_current_user, get_lector_agua, get_lector_alturas
from routers.test_fields_enrichment import _FakeSupabaseClient

FIELD_ID = str(uuid4())
CONTORNO = [[-33.80, -60.60], [-33.80, -60.592], [-33.807, -60.592], [-33.807, -60.60]]


def _leer(limites):
    sur, oeste, norte, este = limites
    return np.full((round((norte - sur) * 3600), round((este - oeste) * 3600)), 80.0, dtype="float32")


def _leer_agua(limites):
    sur, oeste, norte, este = limites
    return np.full((round((norte - sur) * 4000), round((este - oeste) * 4000)), 3, dtype="uint8")


@pytest.fixture
def cliente():
    anterior = obtener_cache()
    configurar_cache(CacheMemoria())
    app.dependency_overrides[get_current_user] = lambda: AuthenticatedUser(
        id=str(uuid4()), email="test@ereia.ag", nombre="Test", access_token="falso"
    )
    app.dependency_overrides[get_lector_alturas] = lambda: _leer
    app.dependency_overrides[get_lector_agua] = lambda: _leer_agua
    filas = {FIELD_ID: {"id": FIELD_ID, "polygon": CONTORNO}}
    # RLS: la base solo devuelve los campos propios, así que uno ajeno no aparece.
    with patch("routers.fields.get_authenticated_supabase_client", return_value=_FakeSupabaseClient(filas)):
        yield TestClient(app), filas
    app.dependency_overrides.clear()
    configurar_cache(anterior)


def test_devuelve_la_grilla_del_campo(cliente):
    resp = cliente[0].get(f"/api/v1/fields/{FIELD_ID}/relieve")
    assert resp.status_code == 200
    datos = resp.json()
    assert datos["estado"] == "disponible"
    assert len(datos["alturas_m"]) == datos["filas"] * datos["columnas"]


def test_devuelve_el_agua_del_campo(cliente):
    resp = cliente[0].get(f"/api/v1/fields/{FIELD_ID}/agua")
    assert resp.status_code == 200
    datos = resp.json()
    assert datos["superficie_pct"] == 100
    assert len(datos["frecuencia_pct"]) == datos["filas"] * datos["columnas"]


@pytest.mark.parametrize("ruta", ["relieve", "agua"])
def test_campo_ajeno_o_inexistente_da_404(cliente, ruta):
    assert cliente[0].get(f"/api/v1/fields/{uuid4()}/{ruta}").status_code == 404


def test_campo_sin_contorno_da_sin_datos(cliente):
    cliente[1][FIELD_ID]["polygon"] = None
    datos = cliente[0].get(f"/api/v1/fields/{FIELD_ID}/relieve").json()
    assert datos["estado"] == "sin_datos" and datos["advertencias"]


@pytest.mark.parametrize("ruta", ["relieve", "agua"])
def test_sin_sesion_da_401(cliente, ruta):
    del app.dependency_overrides[get_current_user]
    assert cliente[0].get(f"/api/v1/fields/{FIELD_ID}/{ruta}").status_code == 401
