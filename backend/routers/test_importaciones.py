"""Tests del router del importador de planillas (sin red ni Supabase)."""

from __future__ import annotations

import copy
from datetime import datetime, timezone
from pathlib import Path
from unittest.mock import patch

import pytest
from fastapi.testclient import TestClient

from main import app
from routers.auth import AuthenticatedUser, get_current_user
from routers.supabase_falso import ClienteFalso

USER_ID = "22222222-2222-2222-2222-222222222222"
LOMA = "11111111-1111-1111-1111-111111111111"
BAJO = "11111111-1111-1111-1111-111111111112"
AJENO = "99999999-9999-9999-9999-999999999999"
BASE = "/api/v1/importaciones"
EJEMPLOS = Path(__file__).resolve().parent.parent / "services" / "importador" / "ejemplos"
TABLAS = ("analisis_suelo", "mediciones_humedad", "lluvias", "gastos", "labores", "registros")
XLSX = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"


def _lote(field_id, nombre):
    return {"id": field_id, "user_id": USER_ID, "nombre": nombre, "lat": -33.0, "lon": -61.0}


@pytest.fixture
def cliente():
    db = {
        "fields": [_lote(LOMA, "La Loma"), _lote(BAJO, "El Bajo")],
        "importaciones": [],
        **{t: [] for t in TABLAS},
    }
    app.dependency_overrides[get_current_user] = lambda: AuthenticatedUser(
        id=USER_ID, email="test@ereia.ag", nombre="Test", access_token="jwt"
    )
    fabrica = lambda _t: ClienteFalso(db)  # noqa: E731
    with (
        patch("routers.importaciones.get_authenticated_supabase_client", fabrica),
        patch("routers.importaciones._ahora", lambda: datetime(2026, 12, 15, 12, tzinfo=timezone.utc)),
    ):
        c = TestClient(app)
        c.db = db
        yield c
    app.dependency_overrides.clear()


def _subir(cliente, archivo, **form):
    contenido = (EJEMPLOS / archivo).read_bytes() if isinstance(archivo, str) else archivo[1]
    nombre = archivo if isinstance(archivo, str) else archivo[0]
    return cliente.post(f"{BASE}/vista-previa", files={"archivo": (nombre, contenido)}, data=form)


def _registros(db):
    return {t: copy.deepcopy(db[t]) for t in TABLAS}


def test_vista_previa_no_guarda_registros(cliente):
    r = _subir(cliente, "laboratorio_suelo.xlsx")
    assert r.status_code == 201, r.text
    cuerpo = r.json()
    assert cuerpo["estado"] == "vista_previa"
    hoja = cuerpo["hojas"][0]
    assert hoja["tipo"] == "analisis_suelo" and hoja["filas_validas"] == 3
    assert hoja["errores"] == [{"fila": 8, "mensaje": "Fila 8: la fecha «31/02/2025» no existe."}]
    assert hoja["muestra"][0]["lote"] == "La Loma"
    assert {c["campo"] for c in hoja["campos_disponibles"]} >= {"fecha", "p_ppm", "lote", "profundidad"}
    assert {t["tipo"] for t in cuerpo["tipos_disponibles"]} == set(TABLAS)
    assert all(cliente.db[t] == [] for t in TABLAS)
    assert len(cliente.db["importaciones"]) == 1


def test_confirmar_guarda_con_importacion_y_deshacer_deja_todo_como_estaba(cliente):
    previa = {"id": "previa", "field_id": LOMA, "user_id": USER_ID, "fecha": "2025-01-01", "p_ppm": 9.0}
    cliente.db["analisis_suelo"].append(previa)
    antes = _registros(cliente.db)

    importacion = _subir(cliente, "laboratorio_suelo.xlsx").json()
    r = cliente.post(f"{BASE}/{importacion['id']}/confirmar")
    assert r.status_code == 200, r.text
    cuerpo = r.json()
    assert cuerpo["estado"] == "confirmada"
    assert (cuerpo["filas_ok"], cuerpo["filas_error"]) == (3, 1)
    assert cuerpo["insertados"] == {"analisis_suelo": 3}
    nuevos = [f for f in cliente.db["analisis_suelo"] if f.get("importacion_id") == importacion["id"]]
    assert len(nuevos) == 3
    assert {f["field_id"] for f in nuevos} == {LOMA, BAJO}
    assert all(f["user_id"] == USER_ID for f in nuevos)
    guardada = cliente.db["importaciones"][0]
    assert guardada["hojas"] == [] and guardada["errores"][0]["hoja"] == "Informe"

    r = cliente.delete(f"{BASE}/{importacion['id']}")
    assert r.status_code == 200, r.text
    assert r.json()["estado"] == "deshecha"
    assert _registros(cliente.db) == antes


def test_confirmar_dos_veces_es_conflicto(cliente):
    importacion = _subir(cliente, "humedad.xlsx", field_id=LOMA).json()
    assert cliente.post(f"{BASE}/{importacion['id']}/confirmar").status_code == 200
    r = cliente.post(f"{BASE}/{importacion['id']}/confirmar")
    assert r.status_code == 409


def test_lluvias_repetidas_no_se_pisan(cliente):
    existente = {"id": "ya", "field_id": LOMA, "user_id": USER_ID, "fecha": "2024-01-03", "mm": 30.0,
                 "fuente": "pluviometro", "importacion_id": None}
    cliente.db["lluvias"].append(existente)
    antes = _registros(cliente.db)
    importacion = _subir(cliente, "lluvias_por_mes.xlsx", field_id=LOMA).json()
    assert [h["formato"] for h in importacion["hojas"]] == ["lluvia_diaria", "lluvia_mensual"]
    r = cliente.post(f"{BASE}/{importacion['id']}/confirmar")
    assert r.status_code == 200, r.text
    cuerpo = r.json()
    assert cuerpo["insertados"] == {"lluvias": 7 + 24}
    assert cuerpo["avisos"] == ["1 lluvia ya estaba cargada para esa fecha y no se importó de nuevo."]
    assert next(l for l in cliente.db["lluvias"] if l["id"] == "ya")["mm"] == 30.0
    cliente.delete(f"{BASE}/{importacion['id']}")
    assert _registros(cliente.db) == antes


def test_revisar_corrige_tipo_mapeo_y_hojas(cliente):
    importacion = _subir(cliente, "lluvias_por_mes.xlsx", field_id=LOMA).json()
    r = cliente.post(f"{BASE}/{importacion['id']}/revisar", json={"hojas": [{"nombre": "Resumen", "incluir": False}]})
    assert r.status_code == 200, r.text
    assert [h["incluir"] for h in r.json()["hojas"]] == [True, False]
    assert all(cliente.db[t] == [] for t in TABLAS)  # revisar no guarda registros

    r = cliente.post(f"{BASE}/{importacion['id']}/confirmar")
    assert r.json()["insertados"] == {"lluvias": 8}


def test_revisar_con_mapeo_manual_y_valores_fijos(cliente):
    csv = "Fecha;Concepto;Valor\n01/05/2025;Semilla de trigo;1500,50\n".encode()
    importacion = _subir(cliente, ("gastos_raros.csv", csv), field_id=LOMA).json()
    hoja = importacion["hojas"][0]
    assert hoja["tipo"] == "gastos"
    assert {f["campo"] for f in hoja["faltantes"]} >= {"categoria", "moneda"}

    revision = {"hojas": [{
        "nombre": hoja["nombre"], "tipo": "gastos",
        "mapeo": {"0": "fecha", "1": "descripcion", "2": "monto"},
        "valores_fijos": {"categoria": "semilla", "moneda": "ARS"},
    }]}
    r = cliente.post(f"{BASE}/{importacion['id']}/revisar", json=revision)
    assert r.status_code == 200, r.text
    hoja = r.json()["hojas"][0]
    assert hoja["faltantes"] == [] and hoja["filas_validas"] == 1
    assert hoja["muestra"][0]["datos"]["monto"] == 1500.5

    r = cliente.post(f"{BASE}/{importacion['id']}/confirmar")
    gasto = cliente.db["gastos"][0]
    assert (gasto["categoria"], gasto["moneda"], gasto["monto"]) == ("semilla", "ARS", 1500.5)


def test_revisar_con_mapeo_invalido_es_422(cliente):
    importacion = _subir(cliente, "humedad.xlsx", field_id=LOMA).json()
    r = cliente.post(
        f"{BASE}/{importacion['id']}/revisar",
        json={"hojas": [{"nombre": "Humedad", "mapeo": {"0": "monto"}}]},
    )
    assert r.status_code == 422
    assert "no es un dato" in r.json()["detail"]
    r = cliente.post(f"{BASE}/{importacion['id']}/revisar", json={"hojas": [{"nombre": "Otra"}]})
    assert r.status_code == 422


def test_confirmar_con_datos_faltantes_es_422(cliente):
    importacion = _subir(cliente, "humedad.xlsx").json()  # sin lote ni columna de lote
    r = cliente.post(f"{BASE}/{importacion['id']}/confirmar")
    assert r.status_code == 422
    assert "Lote" in r.json()["detail"]
    r = cliente.post(f"{BASE}/{importacion['id']}/confirmar", json={"field_id": BAJO})
    assert r.status_code == 200, r.text
    assert {f["field_id"] for f in cliente.db["mediciones_humedad"]} == {BAJO}


def test_labores_importadas_calculan_nutrientes(cliente):
    importacion = _subir(cliente, "labores.xlsx").json()
    r = cliente.post(f"{BASE}/{importacion['id']}/confirmar")
    assert r.status_code == 200, r.text
    fertilizacion = next(l for l in cliente.db["labores"] if l["tipo"] == "fertilizacion")
    assert fertilizacion["nutrientes_origen"] == "catalogo"
    assert fertilizacion["p_kg_ha"] > 0
    assert r.json()["filas_error"] == 1  # "Lote Sur" no existe


def test_lote_ajeno_es_404(cliente):
    r = _subir(cliente, "humedad.xlsx", field_id=AJENO)
    assert r.status_code == 404


def test_archivos_que_no_se_pueden_leer(cliente):
    r = _subir(cliente, ("viejo.xls", b"\xd0\xcf\x11\xe0" + b"0" * 64))
    assert r.status_code == 422 and ".xlsx" in r.json()["detail"]
    r = _subir(cliente, ("grande.csv", b"a" * (5 * 1024 * 1024 + 1)))
    assert r.status_code == 413


def test_historial_sin_vistas_previas_y_limpieza(cliente):
    viejo = {"id": "vieja", "user_id": USER_ID, "estado": "vista_previa", "archivo_nombre": "x.csv",
             "created_at": "2026-12-13T00:00:00+00:00", "field_id": None, "resumen": {}}
    cliente.db["importaciones"].append(viejo)
    confirmada = _subir(cliente, "humedad.xlsx", field_id=LOMA).json()
    assert all(f["id"] != "vieja" for f in cliente.db["importaciones"])  # más de 24 h: se borró
    cliente.post(f"{BASE}/{confirmada['id']}/confirmar")
    _subir(cliente, "gastos.csv", field_id=LOMA)

    r = cliente.get(BASE)
    assert r.status_code == 200
    assert [i["id"] for i in r.json()] == [confirmada["id"]]
    assert r.json()[0]["tipos"] == ["mediciones_humedad"]
    assert r.json()[0]["insertados"] == {"mediciones_humedad": 2}


def test_descartar_vista_previa(cliente):
    importacion = _subir(cliente, "humedad.xlsx", field_id=LOMA).json()
    r = cliente.delete(f"{BASE}/{importacion['id']}")
    assert r.status_code == 200 and r.json()["estado"] == "deshecha"
    assert cliente.post(f"{BASE}/{importacion['id']}/confirmar").status_code == 409


def test_importacion_inexistente_es_404(cliente):
    assert cliente.delete(f"{BASE}/{AJENO}").status_code == 404


def test_plantilla_se_descarga_sin_sesion(cliente):
    app.dependency_overrides.clear()
    r = cliente.get(f"{BASE}/plantillas/gastos")
    assert r.status_code == 200
    assert r.headers["content-type"] == XLSX
    assert "plantilla-gastos.xlsx" in r.headers["content-disposition"]
    assert cliente.get(f"{BASE}/plantillas/otra-cosa").status_code == 422


# --- Planilla libre ---------------------------------------------------------------------------

from routers.importaciones import get_cliente_modelo  # noqa: E402
from services.importador.interpretacion import AVISO_SIN_MODELO, Propuesta  # noqa: E402
from services.importador.test_interpretacion import ClienteModeloFalso, _propuesta  # noqa: E402

GASTOS_LIBRE = (
    "mis_gastos.csv",
    "Mis cuentas de la campaña;;;;\n;;;;\nCuándo;Qué fue;En qué;Plata;A quién\n"
    "15/10/2024;Semillas;Soja grupo 4;850.000;Semillería\n"
    "20/10/2024;Fertilizantes;Superfosfato;1.240.000,50;Agronomía\n"
    "02/11/2024;Combustible;Gasoil siembra;320.000;Estación\n".encode("utf-8"),
)


def _con_modelo(cliente, modelo):
    app.dependency_overrides[get_cliente_modelo] = lambda: modelo
    return modelo


def test_planilla_libre_usa_lo_que_propone_el_modelo_y_se_guarda_en_su_tabla(cliente):
    modelo = _con_modelo(cliente, ClienteModeloFalso(Propuesta(hojas=[_propuesta(nombre="mis_gastos")])))
    r = _subir(cliente, GASTOS_LIBRE, modo="libre", field_id=LOMA)
    assert r.status_code == 201, r.text
    cuerpo = r.json()
    hoja = cuerpo["hojas"][0]
    assert cuerpo["modo"] == "libre" and len(modelo.llamadas) == 1
    assert (hoja["tipo"], hoja["fila_encabezado"], hoja["filas_validas"]) == ("gastos", 3, 3)
    assert hoja["titulo"] == "Gastos de la campaña" and hoja["confianza"] == "alta"
    assert hoja["valores_fijos"]["moneda"] == "ARS"

    confirmada = cliente.post(f"{BASE}/{cuerpo['id']}/confirmar").json()
    assert confirmada["insertados"] == {"gastos": 3}
    assert sorted(g["monto"] for g in cliente.db["gastos"]) == [320000.0, 850000.0, 1240000.5]


def test_planilla_libre_sin_modelo_avisa_y_sigue_con_reglas(cliente):
    r = _subir(cliente, GASTOS_LIBRE, modo="libre", field_id=LOMA)
    assert r.status_code == 201, r.text
    hoja = r.json()["hojas"][0]
    assert hoja["avisos"][0] == AVISO_SIN_MODELO
    assert hoja["titulo"] is None and hoja["confianza"] is None


def test_planilla_estructurada_y_lluvias_por_mes_no_llaman_al_modelo(cliente):
    modelo = _con_modelo(cliente, ClienteModeloFalso(Propuesta(hojas=[])))
    assert _subir(cliente, "laboratorio_suelo.xlsx").json()["modo"] == "estructurada"
    assert _subir(cliente, "lluvias_por_mes.xlsx", modo="libre", field_id=LOMA).status_code == 201
    assert modelo.llamadas == []


def test_revisar_con_otro_tipo_conserva_la_descripcion_y_el_encabezado(cliente):
    _con_modelo(cliente, ClienteModeloFalso(Propuesta(hojas=[_propuesta(nombre="mis_gastos", fila_encabezado=2)])))
    importacion = _subir(cliente, GASTOS_LIBRE, modo="libre", field_id=LOMA).json()
    assert importacion["hojas"][0]["fila_encabezado"] == 2
    r = cliente.post(f"{BASE}/{importacion['id']}/revisar", json={"hojas": [{"nombre": "mis_gastos", "tipo": "registros"}]})
    assert r.status_code == 200, r.text
    hoja = r.json()["hojas"][0]
    assert hoja["tipo"] == "registros" and hoja["titulo"] == "Gastos de la campaña"
    assert hoja["fila_encabezado"] == 2  # dónde está el encabezado no depende del tipo
