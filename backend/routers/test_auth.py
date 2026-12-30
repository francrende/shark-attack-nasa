"""Tests de ``PATCH /api/v1/auth/me`` (edición de perfil), sin red ni Supabase."""

from __future__ import annotations

from types import SimpleNamespace
from unittest import mock
from unittest.mock import patch

import httpx
import pytest
from fastapi.testclient import TestClient
from supabase_auth.errors import AuthApiError

from main import app
from providers import supabase_client
from routers.auth import AuthenticatedUser, get_current_user

USER_ID = "22222222-2222-2222-2222-222222222222"
URL = "/api/v1/auth/me"


class _Query:
    def __init__(self, db: dict, tabla: str):
        self.db, self.tabla = db, tabla
        self.filtros: dict[str, str] = {}
        self.op, self.payload = "select", None

    def select(self, *_a, **_k):
        return self

    def eq(self, col, val):
        self.filtros[col] = str(val)
        return self

    def maybe_single(self):
        self.op = "single"
        return self

    def update(self, payload):
        self.op, self.payload = "update", payload
        return self

    def execute(self):
        filas = self.db[self.tabla]
        match = [f for f in filas if all(str(f.get(k)) == v for k, v in self.filtros.items())]
        if self.op == "update":
            for f in match:
                f.update(self.payload)
            return SimpleNamespace(data=[dict(f) for f in match])
        if self.op == "single":
            return SimpleNamespace(data=dict(match[0]) if match else None)
        return SimpleNamespace(data=[dict(f) for f in match])


class _ClienteUsuario:
    def __init__(self, db: dict):
        self.db = db

    def table(self, nombre: str) -> _Query:
        return _Query(self.db, nombre)


class _AdminAuth:
    def __init__(self, error: AuthApiError | None = None):
        self.llamadas: list[tuple[str, dict]] = []
        self.error = error

    def update_user_by_id(self, uid: str, atributos: dict):
        self.llamadas.append((uid, atributos))
        if self.error is not None:
            raise self.error
        return SimpleNamespace(user=SimpleNamespace(id=uid))


@pytest.fixture
def db() -> dict:
    return {
        "profiles": [
            {
                "id": USER_ID,
                "email": "productor@ejemplo.com",
                "nombre": "Ana",
                "provincias": ["cordoba"],
                "created_at": "2026-01-01T00:00:00+00:00",
            }
        ]
    }


@pytest.fixture
def admin() -> _AdminAuth:
    return _AdminAuth()


@pytest.fixture
def cambio_password() -> mock.Mock:
    return mock.Mock()


@pytest.fixture
def client(db, admin, cambio_password):
    app.dependency_overrides[get_current_user] = lambda: AuthenticatedUser(
        id=USER_ID, email="productor@ejemplo.com", nombre="Ana", access_token="token-de-prueba"
    )
    cliente_admin = SimpleNamespace(auth=SimpleNamespace(admin=admin), table=_ClienteUsuario(db).table)
    with (
        patch("routers.auth.get_authenticated_supabase_client", lambda _t: _ClienteUsuario(db)),
        patch("routers.auth.get_admin_supabase_client", lambda: cliente_admin),
        patch("routers.auth.cambiar_password", cambio_password),
    ):
        yield TestClient(app)
    app.dependency_overrides.pop(get_current_user, None)


def test_cambiar_nombre_actualiza_perfil_y_get_me_lo_refleja(client, db, admin):
    r = client.patch(URL, json={"nombre": "  Ana María  "})
    assert r.status_code == 200, r.text
    assert r.json()["nombre"] == "Ana María"
    assert r.json()["provincias"] == ["cordoba"]
    assert db["profiles"][0]["nombre"] == "Ana María"
    assert admin.llamadas == [(USER_ID, {"user_metadata": {"nombre": "Ana María"}})]

    r_me = client.get(URL)
    assert r_me.status_code == 200
    assert r_me.json()["nombre"] == "Ana María"


def test_cambiar_email_lo_confirma_sin_mail_y_actualiza_perfil(client, db, admin):
    r = client.patch(URL, json={"email": "nuevo@ejemplo.com"})
    assert r.status_code == 200, r.text
    assert r.json()["email"] == "nuevo@ejemplo.com"
    assert db["profiles"][0]["email"] == "nuevo@ejemplo.com"
    _, atributos = admin.llamadas[0]
    assert atributos == {"email": "nuevo@ejemplo.com", "email_confirm": True}


def test_cambiar_password_usa_el_token_del_usuario(client, db, admin, cambio_password):
    r = client.patch(URL, json={"password": "secreta123"})
    assert r.status_code == 200, r.text
    cambio_password.assert_called_once_with("token-de-prueba", "secreta123")
    assert admin.llamadas == []  # la API admin cerraría la sesión abierta
    assert db["profiles"][0]["nombre"] == "Ana"
    assert "password" not in db["profiles"][0]


@pytest.mark.parametrize("body", [{"nombre": "Otro"}, {"email": "nuevo@ejemplo.com"}, {"password": "secreta123"}])
def test_la_cuenta_demo_no_se_puede_editar(client, db, admin, body):
    app.dependency_overrides[get_current_user] = lambda: AuthenticatedUser(
        id=USER_ID, email="DemoEreia@gmail.com", nombre="Demo", access_token="token-de-prueba"
    )
    r = client.patch(URL, json=body)
    assert r.status_code == 403
    assert admin.llamadas == []
    assert db["profiles"][0]["nombre"] == "Ana"


def test_sin_token_responde_401():
    r = TestClient(app).patch(URL, json={"nombre": "Ana"})
    assert r.status_code == 401


@pytest.mark.parametrize("body", [{}, {"nombre": None, "email": None}])
def test_body_vacio_responde_400(client, body, admin):
    r = client.patch(URL, json=body)
    assert r.status_code == 400
    assert admin.llamadas == []


@pytest.mark.parametrize(
    "body",
    [
        {"password": "corta"},
        {"nombre": "   "},
        {"email": "no-es-un-mail"},
        {"nombre": "Ana", "rol": "admin"},
    ],
)
def test_datos_invalidos_responden_422(client, body, admin):
    r = client.patch(URL, json=body)
    assert r.status_code == 422
    assert admin.llamadas == []


def test_email_en_uso_responde_409_y_no_toca_profiles(client, db, admin):
    admin.error = AuthApiError("A user with this email address has already been registered", 422, "email_exists")
    r = client.patch(URL, json={"email": "otro@ejemplo.com", "nombre": "Ana B"})
    assert r.status_code == 409
    assert "ya está registrado" in r.json()["detail"]
    assert db["profiles"][0]["email"] == "productor@ejemplo.com"
    assert db["profiles"][0]["nombre"] == "Ana"


def test_email_de_otro_perfil_responde_409_sin_cambiar_nada(client, db, admin, cambio_password):
    db["profiles"].append({"id": "otro", "email": "otro@ejemplo.com", "nombre": "Otro"})
    r = client.patch(URL, json={"email": "Otro@ejemplo.com", "password": "secreta123"})
    assert r.status_code == 409
    assert admin.llamadas == [] and not cambio_password.called


@pytest.mark.parametrize("codigo,texto", [("weak_password", "débil"), ("same_password", "distinta")])
def test_password_rechazada_responde_422_y_no_cambia_nada(client, db, admin, cambio_password, codigo, texto):
    cambio_password.side_effect = AuthApiError("rejected", 422, codigo)
    r = client.patch(URL, json={"password": "123456", "nombre": "Ana B"})
    assert r.status_code == 422
    assert texto in r.json()["detail"]
    assert admin.llamadas == [] and db["profiles"][0]["nombre"] == "Ana"


def test_cambiar_password_traduce_los_errores_de_supabase(monkeypatch):
    monkeypatch.setattr(supabase_client, "_ensure_supabase_configured", lambda: ("https://x.test/", "clave"))
    pedidos = []

    def responder(status, cuerpo):
        def put(url, **kw):
            pedidos.append((url, kw))
            return httpx.Response(status, json=cuerpo, request=httpx.Request("PUT", url))
        return put

    monkeypatch.setattr(supabase_client.httpx, "put", responder(200, {}))
    supabase_client.cambiar_password("tok", "secreta123")
    url, kw = pedidos[0]
    assert url == "https://x.test/auth/v1/user"
    assert kw["headers"] == {"apikey": "clave", "Authorization": "Bearer tok"} and kw["json"] == {"password": "secreta123"}

    monkeypatch.setattr(supabase_client.httpx, "put", responder(422, {"error_code": "same_password", "msg": "x"}))
    with pytest.raises(AuthApiError) as exc:
        supabase_client.cambiar_password("tok", "secreta123")
    assert exc.value.code == "same_password"

    monkeypatch.setattr(supabase_client.httpx, "put", responder(500, {}))
    with pytest.raises(httpx.HTTPStatusError):
        supabase_client.cambiar_password("tok", "secreta123")


def test_sin_secret_key_el_nombre_igual_se_guarda(client, db):
    with patch("routers.auth.get_admin_supabase_client", lambda: None):
        r = client.patch(URL, json={"nombre": "Ana B"})
    assert r.status_code == 200, r.text
    assert db["profiles"][0]["nombre"] == "Ana B"


def test_sin_secret_key_el_email_responde_503(client, db):
    with patch("routers.auth.get_admin_supabase_client", lambda: None):
        r = client.patch(URL, json={"email": "nuevo@ejemplo.com"})
    assert r.status_code == 503
    assert "SUPABASE" not in r.json()["detail"]
    assert db["profiles"][0]["email"] == "productor@ejemplo.com"
