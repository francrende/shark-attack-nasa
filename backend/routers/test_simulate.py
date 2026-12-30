"""Tests de BACK-7: ``POST /api/v1/simulate`` (sin red)."""

from __future__ import annotations

import time
from datetime import date

import httpx
import pytest
from fastapi.testclient import TestClient

from main import app
from ml.predictor import THERMAL_RISK_THRESHOLDS, classify_summer_thermal_risk
from providers import nasa_telemetry
from providers.features import FEATURES_FUTURAS, InsumosML, construir_insumos_ml
from providers.nasa_power import NasaPowerUnavailable
from providers.soilgrids import PerfilSueloSatelital, SoilGridsUnavailable
from providers.srtm import SrtmUnavailable, TopografiaSrtm
from providers.test_features import HOY, _estado_limpio, _handler  # noqa: F401 (fixture autouse)
from routers.simulate import get_constructor_insumos, get_hoy
from schemas import CULTIVO_ANTERIOR_NEUTRO, CULTIVOS_VALIDOS, SimulateResponse, TelemetriaNasa
from services.rotation_matrix import ALL_CROPS, NEUTRAL_PREVIOUS_VALUES, compare_rotation_strategies
from services.simulation_service import campana_vigente, proxima_habilitacion

CALOR = [1, 3, 5, 6, 8, 10, 12, 14, 16, 18, 21, 23, 25, 28, 31, 34, 38, 41, 45]
ESCENARIOS = [
    {
        "anio": 2006 + i,
        "frecuencia_tormentas_extremas": i % 3,
        "frecuencia_estres_termico": c,
        "frecuencia_riesgo_helada": 0,
    }
    for i, c in enumerate(CALOR)
]
TELEMETRIA = TelemetriaNasa(
    fecha_ultimo_dato_valido=date(2026, 11, 11),
    indice_humedad_radicular_pct=46.0,
    indice_humedad_superficial_pct=35.0,
    tendencia_humedad_15d_pct=-4.4,
    anomalia_lluvia_90d_pct=-37.38,
    frecuencia_tormentas_extremas_90d=3,
    riesgo_termico_verano="alto",
)
ADV_SUELO = "Suelo tomado de un píxel vecino."
PERFIL = PerfilSueloSatelital(
    arcilla_pct=23.4,
    arena_pct=14.2,
    limo_pct=62.4,
    carbono_organico_g_kg=17.9,
    ph=6.4,
    textura_predominante="franco_limoso",
    fuente="isric_soilgrids_v2_vecino",
    distancia_fuente_km=0.25,
    localidad_fallback=None,
    advertencias=(ADV_SUELO,),
)
TOPO = TopografiaSrtm(
    elevacion_m=69.04,
    pendiente_terreno_pct=9.3,  # por encima del tope del modelo (8.2): la respuesta muestra el real
    fuente="opentopodata_srtm30m",
    fuente_elevacion="srtm30m",
    distancia_fuente_km=0.0,
    localidad_fallback=None,
    advertencias=(ADV_SUELO,),  # duplicada a propósito
)
FEATURES = {
    "gwetroot_saturacion_pct": 46.0,
    "gwettop_saturacion_pct": 35.0,
    "tendencia_humedad_15d_pct": -4.4,
    "anomalia_lluvia_90d_pct": -37.38,
    "indice_aridez_evaporativa": 0.752,
    "pendiente_terreno_pct": 8.2,
    "elevacion_m": 69.0,
    "textura_arcilla_pct": 23.4,
}
BODY = {
    "coordenadas": {"lat": -33.95, "lon": -60.57},
    "campana": "verano",
    "cultivo_anterior": "soja_primera",
}


def _insumos(escenarios=ESCENARIOS) -> InsumosML:
    return InsumosML(
        features_actuales=dict(FEATURES),
        escenarios_historicos=list(escenarios),
        fecha_corte=TELEMETRIA.fecha_ultimo_dato_valido,
        telemetria=TELEMETRIA,
        perfil_suelo=PERFIL,
        topografia=TOPO,
        advertencias=PERFIL.advertencias + TOPO.advertencias,
    )


@pytest.fixture
def cliente():
    llamadas: list[tuple[float, float]] = []
    estado = {"insumos": _insumos(), "error": None}

    async def falso(lat, lon, **_kw):
        llamadas.append((lat, lon))
        if estado["error"] is not None:
            raise estado["error"]
        return estado["insumos"]

    estado["hoy"] = HOY  # noviembre -> verano habilitado
    app.dependency_overrides[get_constructor_insumos] = lambda: falso
    app.dependency_overrides[get_hoy] = lambda: estado["hoy"]
    with TestClient(app) as c:
        c.llamadas = llamadas
        c.estado = estado
        yield c
    app.dependency_overrides.clear()


def test_paridad_cultivos_con_rotation_matrix():
    assert set(CULTIVOS_VALIDOS) == set(ALL_CROPS)
    assert set(CULTIVO_ANTERIOR_NEUTRO) <= NEUTRAL_PREVIOUS_VALUES


def test_paridad_escala_termica_ml_backend():
    assert THERMAL_RISK_THRESHOLDS == (
        nasa_telemetry.RIESGO_BAJO_HASTA,
        nasa_telemetry.RIESGO_MEDIO_HASTA,
        nasa_telemetry.RIESGO_ALTO_HASTA,
    )
    for dias in (0, 14, 15, 21, 25, 40, 41, 60):
        assert classify_summer_thermal_risk(dias) == nasa_telemetry.clasificar_riesgo_termico(dias)


def test_simulate_contrato_completo_con_ensemble(cliente):
    r = cliente.post("/api/v1/simulate", json=BODY)
    assert r.status_code == 200, r.text
    data = r.json()
    SimulateResponse.model_validate(data)
    assert cliente.llamadas == [(-33.95, -60.57)]

    dist = data["recomendacion_principal"]["distribucion_hidroclimatica"]
    assert dist["anios_evaluados"] == len(ESCENARIOS)
    assert dist["umbral_desfavorable"] == 40.0  # ML-8
    assert dist["p10"] <= dist["promedio"] <= dist["p90"]
    for item in data["ranking_cultivos"]:
        assert item["anios_evaluados"] == len(ESCENARIOS)
        assert item["score_hidroclimatico_p10"] is not None
    assert {i["cultivo"] for i in data["ranking_cultivos"]} == {
        "maiz_temprano", "maiz_tardio", "soja_primera", "soja_segunda", "girasol", "sorgo"
    }
    assert "años análogos" in data["recomendacion_principal"]["explicacion"]


def test_analisis_de_los_tres_objetivos(cliente):
    data = cliente.post("/api/v1/simulate", json=BODY).json()
    analisis = data["analisis_objetivos"]
    assert [a["objetivo"] for a in analisis] == ["resiliencia_hidroclimatica", "equilibrio", "conservacion_suelo"]
    equilibrio = analisis[1]
    assert equilibrio["cultivo"] == data["recomendacion_principal"]["cultivo"]
    assert equilibrio["es_recomendado"] is True
    for a in analisis:
        assert a["es_recomendado"] == (a["cultivo"] == equilibrio["cultivo"])
    assert data["resumen_objetivos"]
    for item in data["ranking_cultivos"]:
        assert item["puntaje_por_objetivo"]["equilibrio"] == item["score_final"]


@pytest.mark.parametrize("objetivo", ["resiliencia_hidroclimatica", "equilibrio", "conservacion_suelo"])
def test_objetivo_productor_obsoleto_se_ignora(cliente, objetivo):
    sin = cliente.post("/api/v1/simulate", json=BODY).json()
    r = cliente.post("/api/v1/simulate", json={**BODY, "objetivo_productor": objetivo})
    assert r.status_code == 200, r.text
    con = r.json()
    assert con["ranking_cultivos"] == sin["ranking_cultivos"]
    assert con["analisis_objetivos"] == sin["analisis_objetivos"]


def test_objetivo_productor_figura_obsoleto_en_openapi(cliente):
    esquema = cliente.get("/openapi.json").json()["components"]["schemas"]["SimulateRequest"]
    assert esquema["properties"]["objetivo_productor"].get("deprecated") is True


def test_bloques_descriptivos_muestran_dato_real(cliente):
    data = cliente.post("/api/v1/simulate", json=BODY).json()
    # ML-12: en verano el riesgo térmico sale de los años análogos (misma fase ENSO); el resto
    # del bloque es el dato real del provider.
    esperado = TELEMETRIA.model_dump(mode="json")
    assert {k: v for k, v in data["telemetria_nasa"].items() if k != "riesgo_termico_verano"} == {
        k: v for k, v in esperado.items() if k != "riesgo_termico_verano"
    }
    assert data["telemetria_nasa"]["riesgo_termico_verano"] in ("bajo", "medio", "alto", "critico")
    assert data["topografia_srtm"]["pendiente_terreno_pct"] == 9.3
    assert data["topografia_srtm"]["elevacion_m"] == 69.0
    assert data["perfil_suelo"]["textura_predominante"] == "franco_limoso"
    assert data["perfil_suelo"]["arcilla_pct"] == 23.4
    assert data["perfil_suelo"]["carbono_organico_g_kg"] == 17.9
    assert data["advertencias"] == [ADV_SUELO]
    assert data["ubicacion"] == {"lat": -33.95, "lon": -60.57}


def test_what_if_cambia_scores_pero_no_la_telemetria(cliente):
    base = cliente.post("/api/v1/simulate", json=BODY).json()
    seco = cliente.post(
        "/api/v1/simulate",
        json={**BODY, "simulacion_what_if": {"override_humedad_radicular_pct": 10, "variacion_lluvia_esperada_pct": -50}},
    ).json()
    assert seco["telemetria_nasa"] == base["telemetria_nasa"]
    prom = lambda d: d["recomendacion_principal"]["sub_scores"]["hidroclimatico"]  # noqa: E731
    finales = lambda d: {i["cultivo"]: i["score_final"] for i in d["ranking_cultivos"]}  # noqa: E731
    assert finales(seco) != finales(base) or prom(seco) != prom(base)


def test_campana_invierno(cliente):
    cliente.estado["hoy"] = date(2026, 5, 1)
    data = cliente.post("/api/v1/simulate", json={**BODY, "campana": "invierno", "cultivo_anterior": "maiz_tardio"}).json()
    assert {i["cultivo"] for i in data["ranking_cultivos"]} == {
        "trigo", "cebada", "vicia_cobertura", "avena_cobertura", "camelina"
    }
    testigo = data["comparacion_estrategias"][0]
    assert testigo["secuencia_anual"] == "maiz_tardio (verano) -> trigo (invierno)"
    assert "Convencional" in testigo["titulo"]


@pytest.mark.parametrize(
    "hoy, pedida, habilita",
    [(HOY, "invierno", date(2027, 2, 15)), (date(2026, 5, 1), "verano", date(2026, 8, 17))],
)
def test_campana_no_vigente_422_sin_consultar_providers(cliente, hoy, pedida, habilita):
    cliente.estado["hoy"] = hoy
    r = cliente.post("/api/v1/simulate", json={**BODY, "campana": pedida})
    assert r.status_code == 422
    detalle = r.json()["detail"]
    assert f"La de {pedida} se habilita el {habilita:%d/%m/%Y}" in detalle
    assert cliente.llamadas == []


def test_regla_campana_vigente_bordes():
    # mes de (hoy + 45 días) en abril..septiembre -> invierno
    assert campana_vigente(date(2026, 2, 13)) == "verano"  # +45 = 30/03
    assert campana_vigente(date(2026, 2, 15)) == "invierno"  # +45 = 01/04
    assert campana_vigente(date(2026, 8, 16)) == "invierno"  # +45 = 30/09
    assert campana_vigente(date(2026, 8, 17)) == "verano"  # +45 = 01/10
    assert proxima_habilitacion("verano", date(2026, 11, 14)) == date(2026, 11, 14)


def test_testigo_segun_cultivo_anterior():
    misma, = [s for s in compare_rotation_strategies("verano", "soja_primera")[:1]]
    assert misma.secuencia_anual == "barbecho_desnudo (invierno) -> soja_primera (repetido)"
    inv = compare_rotation_strategies("invierno", "trigo")[0]
    assert inv.secuencia_anual == "trigo (invierno, repetido) -> barbecho_desnudo (verano)"
    # ML-11: tras un cultivo de invierno de cosecha el testigo es el doble cultivo (soja de segunda)
    cruzado = compare_rotation_strategies("verano", "trigo")[0]
    assert cruzado.cultivo_evaluado == "soja_segunda"
    assert cruzado.secuencia_anual == "trigo (invierno) -> soja_segunda (verano)"
    tras_cobertura = compare_rotation_strategies("verano", "vicia_cobertura")[0]
    assert tras_cobertura.cultivo_evaluado == "soja_primera"
    sin = compare_rotation_strategies("invierno", None)[0]
    assert sin.cultivo_evaluado == "trigo" and "repetido" in sin.secuencia_anual


@pytest.mark.parametrize("valor", [None, "barbecho", "  Soja_Primera "])
def test_cultivo_anterior_aceptados(cliente, valor):
    assert cliente.post("/api/v1/simulate", json={**BODY, "cultivo_anterior": valor}).status_code == 200


@pytest.mark.parametrize(
    "cambio",
    [
        {"campana": "otono"},
        {"cultivo_anterior": "soja"},
        {"objetivo_productor": "maximo_rinde"},
        {"coordenadas": {"lat": -95, "lon": -60.57}},
        {"simulacion_what_if": {"variacion_lluvia_esperada_pct": 80}},
        {"simulacion_what_if": {"override_humedad_radicular_pct": 120}},
        {"campo_extra": 1},
    ],
)
def test_validaciones_422(cliente, cambio):
    r = cliente.post("/api/v1/simulate", json={**BODY, **cambio})
    assert r.status_code == 422
    assert cliente.llamadas == []


@pytest.mark.parametrize(
    ("error", "fuente"),
    [
        (NasaPowerUnavailable("NASA caída"), "nasa_power"),
        (SoilGridsUnavailable("ISRIC caído"), "soilgrids"),
        (SrtmUnavailable("SRTM caído"), "srtm"),
    ],
)
def test_provider_caido_503(cliente, error, fuente):
    cliente.estado["error"] = error
    r = cliente.post("/api/v1/simulate", json=BODY)
    assert r.status_code == 503
    assert str(error) in r.json()["detail"]
    assert r.json()["fuente"] == fuente


def test_sin_escenarios_503(cliente):
    cliente.estado["insumos"] = _insumos(escenarios=[])
    r = cliente.post("/api/v1/simulate", json=BODY)
    assert r.status_code == 503
    assert r.json()["fuente"] == "nasa_power"


def test_latencia_post_insumos(cliente):
    cliente.post("/api/v1/simulate", json=BODY)  # calentamiento
    tiempos = []
    for _ in range(15):
        t0 = time.perf_counter()
        assert cliente.post("/api/v1/simulate", json=BODY).status_code == 200
        tiempos.append(time.perf_counter() - t0)
    tiempos.sort()
    assert tiempos[int(0.95 * (len(tiempos) - 1))] < 0.25


def test_health():
    with TestClient(app) as c:
        assert c.get("/health").json().get("status") == "ok"


def test_punta_a_punta_con_providers_mockeados():
    """Providers reales (BACK-6) con HTTP mockeado → ensemble ML → contrato §5."""
    registro: list[str] = []

    async def construir(lat, lon, **_kw):
        async with httpx.AsyncClient(transport=httpx.MockTransport(_handler(registro))) as client:
            return await construir_insumos_ml(lat, lon, client=client, today=HOY)

    app.dependency_overrides[get_constructor_insumos] = lambda: construir
    app.dependency_overrides[get_hoy] = lambda: HOY
    try:
        with TestClient(app) as c:
            r = c.post("/api/v1/simulate", json=BODY)
    finally:
        app.dependency_overrides.clear()

    assert r.status_code == 200, r.text
    data = r.json()
    SimulateResponse.model_validate(data)
    assert {"nasa_reciente", "nasa_hist", "suelo", "srtm"} <= set(registro)
    dist = data["recomendacion_principal"]["distribucion_hidroclimatica"]
    assert 4 <= dist["anios_evaluados"] <= 20  # ML-12: solo los años de la misma fase ENSO
    assert set(FEATURES_FUTURAS) <= set(dist["peor_escenario"])


# ---------- BACK-24: regresión del ensemble (respuesta idéntica antes y después) ----------

import json as _json  # noqa: E402
import os as _os  # noqa: E402
from pathlib import Path as _Path  # noqa: E402

RUTA_GOLDEN_BACK24 = _Path(__file__).parent / "data" / "simulate_golden_back24.json"


def _sin_margen(data: dict) -> dict:
    """La respuesta sin el margen: sus números cambian con cada edición del informe de costos."""
    data = {k: v for k, v in data.items() if k != "precio_para_comparar"}
    data["ranking_cultivos"] = [{k: v for k, v in i.items() if k != "margen"} for i in data["ranking_cultivos"]]
    return data


def _simular_con_providers_mockeados(body, **kw_construir):
    async def construir(lat, lon, **kw):
        async with httpx.AsyncClient(transport=httpx.MockTransport(_handler([]))) as client:
            kw.pop("today", None)
            return await construir_insumos_ml(lat, lon, client=client, today=HOY, **{**kw, **kw_construir})

    app.dependency_overrides[get_constructor_insumos] = lambda: construir
    app.dependency_overrides[get_hoy] = lambda: HOY
    try:
        with TestClient(app) as c:
            return c.post("/api/v1/simulate", json=body)
    finally:
        app.dependency_overrides.clear()


def test_regresion_ensemble_back24():
    """Ranking, scores, P10/P90 y años análogos por cultivo idénticos a los de antes de BACK-24.

    La referencia se generó con el código previo a la refactorización
    (``GENERAR_GOLDEN_BACK24=1 pytest -k regresion_ensemble``).
    """
    r = _simular_con_providers_mockeados(BODY)
    assert r.status_code == 200, r.text
    data = _sin_margen(r.json())
    if _os.environ.get("GENERAR_GOLDEN_BACK24") == "1":
        RUTA_GOLDEN_BACK24.parent.mkdir(exist_ok=True)
        RUTA_GOLDEN_BACK24.write_text(_json.dumps(data, ensure_ascii=False, indent=1, sort_keys=True), encoding="utf-8")
    golden = _json.loads(RUTA_GOLDEN_BACK24.read_text(encoding="utf-8"))
    assert data == golden


# ---------- BACK-24: field_id en /simulate ----------

from routers.telemetry import get_field_store  # noqa: E402
from services.field_enrichment_service import (  # noqa: E402
    departamento_a_columnas_field,
    suelo_a_columnas_field,
    topografia_a_columnas_field,
)

FIELD_ID = "33333333-3333-3333-3333-333333333333"
AUTH = {"Authorization": "Bearer fake-token"}


class _StoreFalso:
    def __init__(self, fila):
        self.fila = fila
        self.actualizaciones: list[dict] = []

    def get_field(self, fid, _token):
        return self.fila if self.fila is not None and str(fid) == FIELD_ID else None

    def update_field(self, _fid, _token, cambios):
        self.actualizaciones.append(cambios)


def _fila_con_datos_del_mock(**extra) -> dict:
    """Fila de public.fields con el suelo y la topografía que dan los providers mockeados."""
    import asyncio as _asyncio

    async def _go():
        async with httpx.AsyncClient(transport=httpx.MockTransport(_handler([]))) as client:
            return await construir_insumos_ml(BODY["coordenadas"]["lat"], BODY["coordenadas"]["lon"], client=client, today=HOY)

    insumos = _asyncio.run(_go())
    fila = {"id": FIELD_ID, "lat": BODY["coordenadas"]["lat"], "lon": BODY["coordenadas"]["lon"]}
    fila.update(suelo_a_columnas_field(insumos.perfil_suelo))
    fila.update(topografia_a_columnas_field(insumos.topografia))
    # BACK-28: los campos nuevos guardan su departamento MAGyP al crearse.
    fila.update(departamento_a_columnas_field(fila["lat"], fila["lon"]))
    fila.update(extra)
    # Caché vacía: así una consulta a ISRIC/SRTM en el POST queda registrada por el handler.
    from providers.cache import CacheEnCapas, CacheMemoria, configurar_cache

    configurar_cache(CacheEnCapas(CacheMemoria()))
    return fila


def _post_con_campo(fila, *, body=None, headers=AUTH, registro=None):
    registro = [] if registro is None else registro
    store = _StoreFalso(fila)

    async def construir(lat, lon, **kw):
        kw.pop("today", None)
        async with httpx.AsyncClient(transport=httpx.MockTransport(_handler(registro))) as client:
            return await construir_insumos_ml(lat, lon, client=client, today=HOY, **kw)

    app.dependency_overrides[get_constructor_insumos] = lambda: construir
    app.dependency_overrides[get_hoy] = lambda: HOY
    app.dependency_overrides[get_field_store] = lambda: store
    try:
        with TestClient(app) as c:
            r = c.post("/api/v1/simulate", json=body or {**BODY, "field_id": FIELD_ID}, headers=headers)
    finally:
        app.dependency_overrides.clear()
    return r, store, registro


def test_field_id_con_datos_reales_no_llama_isric_ni_srtm_y_da_lo_mismo():
    fila = _fila_con_datos_del_mock()
    r, store, registro = _post_con_campo(fila)
    assert r.status_code == 200, r.text
    assert "suelo" not in registro and "srtm" not in registro
    assert store.actualizaciones == []
    golden = _json.loads(RUTA_GOLDEN_BACK24.read_text(encoding="utf-8"))
    assert _sin_margen(r.json()) == golden  # mismo ranking, P10/P90 y años análogos que sin field_id


def test_field_id_con_suelo_aproximado_busca_isric_y_persiste():
    fila = _fila_con_datos_del_mock(suelo_fuente="grilla_isric", reintentar_soilgrids=True)
    r, store, registro = _post_con_campo(fila)
    assert r.status_code == 200, r.text
    assert "suelo" in registro and "srtm" not in registro
    assert len(store.actualizaciones) == 1
    assert store.actualizaciones[0]["reintentar_soilgrids"] is False


def test_field_id_sin_token_401():
    r, _, _ = _post_con_campo(_fila_con_datos_del_mock(), headers={})
    assert r.status_code == 401


def test_field_id_inexistente_404():
    r, _, _ = _post_con_campo(None)
    assert r.status_code == 404


def test_field_id_coordenadas_distintas_422():
    body = {**BODY, "field_id": FIELD_ID, "coordenadas": {"lat": -33.90, "lon": -60.57}}
    r, _, registro = _post_con_campo(_fila_con_datos_del_mock(), body=body)
    assert r.status_code == 422
    assert registro == []  # se rechaza antes de consultar providers


def test_sin_field_id_no_cambia_el_contrato():
    r, store, _ = _post_con_campo(None, body=BODY, headers={})
    assert r.status_code == 200
    assert store.actualizaciones == []


# ---------------------------------------------------------------------------
# BACK-27: probabilidad de año malo, rinde en kg/ha, departamento y fase ENSO (ML-16 / ML-17)
# ---------------------------------------------------------------------------

CAMPOS_ML16 = ("prob_anio_malo", "prob_anio_malo_tipica", "anticipa_diferencias", "puntaje_anio_malo", "puntaje_anio_bueno")


def test_campos_nuevos_en_ranking_y_recomendacion(cliente):
    data = cliente.post("/api/v1/simulate", json=BODY).json()
    SimulateResponse.model_validate(data)
    assert data["departamento_referencia"]["nombre"] == "Pergamino"
    for item in data["ranking_cultivos"]:
        for campo in CAMPOS_ML16:
            assert campo in item, campo
        assert item["prob_anio_malo_tipica"] is not None
        r = item["rinde_kg_ha"]
        assert r["normal"] is not None and r["anio_malo"] < r["anio_bueno"]
        if item["anticipa_diferencias"]:
            assert 0.0 <= item["prob_anio_malo"] <= 1.0
        else:
            assert item["prob_anio_malo"] is None
            assert r["esperado"] == r["normal"]
    rec = data["recomendacion_principal"]
    ganador = next(i for i in data["ranking_cultivos"] if i["cultivo"] == rec["cultivo"])
    assert rec["rinde_kg_ha"] == ganador["rinde_kg_ha"]
    assert rec["distribucion_hidroclimatica"]["prob_anio_malo_tipica"] == ganador["prob_anio_malo_tipica"]


def test_what_if_seco_no_baja_la_probabilidad(cliente):
    base = cliente.post("/api/v1/simulate", json=BODY).json()
    seco = cliente.post(
        "/api/v1/simulate",
        json={**BODY, "simulacion_what_if": {"override_humedad_radicular_pct": 10, "variacion_lluvia_esperada_pct": -50}},
    ).json()
    prob = lambda d: {i["cultivo"]: i["prob_anio_malo"] for i in d["ranking_cultivos"] if i["anticipa_diferencias"]}  # noqa: E731
    assert prob(base)
    for crop, p in prob(base).items():
        assert prob(seco)[crop] >= p, crop


def test_trigo_sin_probabilidad_pero_con_frecuencia_habitual(cliente):
    cliente.estado["hoy"] = date(2026, 5, 1)
    data = cliente.post("/api/v1/simulate", json={**BODY, "campana": "invierno", "cultivo_anterior": "maiz_tardio"}).json()
    trigo = next(i for i in data["ranking_cultivos"] if i["cultivo"] == "trigo")
    assert trigo["prob_anio_malo"] is None
    assert trigo["prob_anio_malo_tipica"] is not None
    assert trigo["anticipa_diferencias"] is False
    vicia = next(i for i in data["ranking_cultivos"] if i["cultivo"] == "vicia_cobertura")
    assert vicia["prob_anio_malo_tipica"] is None
    assert vicia["rinde_kg_ha"]["esperado"] is None and vicia["rinde_kg_ha"]["motivo_sin_dato"]


def test_fuera_de_cobertura_sin_departamento(cliente):
    data = cliente.post("/api/v1/simulate", json={**BODY, "coordenadas": {"lat": -32.89, "lon": -68.83}}).json()
    assert data["departamento_referencia"] is None
    assert all(i["rinde_kg_ha"]["esperado"] is None for i in data["ranking_cultivos"])


def test_fase_enso(cliente):
    cliente.estado["insumos"] = InsumosML(**{**_insumos().__dict__, "oni_actual": -1.2})
    data = cliente.post("/api/v1/simulate", json=BODY).json()
    assert data["fase_enso"] == {"fase": "nina", "oni": -1.2, "anios_analogos_desde": 1981}


def test_respuesta_vieja_sin_campos_nuevos_sigue_validando(cliente):
    """Las simulaciones guardadas antes de BACK-27 (campaigns.simulacion_json) siguen siendo válidas."""
    data = cliente.post("/api/v1/simulate", json=BODY).json()
    for k in ("departamento_referencia", "fase_enso"):
        data.pop(k, None)
    data["recomendacion_principal"].pop("rinde_kg_ha", None)
    for campo in (*CAMPOS_ML16, "rinde_kg_ha"):
        data["recomendacion_principal"]["distribucion_hidroclimatica"].pop(campo, None)
        for item in data["ranking_cultivos"]:
            item.pop(campo, None)
    SimulateResponse.model_validate(data)


# ---------------------------------------------------------------------------
# BACK-28: departamento MAGyP guardado en el campo (sobre el field_id de BACK-24)
# ---------------------------------------------------------------------------


def test_departamento_guardado_marcos_juarez_existe():
    from ml.departamentos import departamento_por_codigo

    assert departamento_por_codigo("14063")["nombre"] == "Marcos Juárez"


def test_field_id_usa_el_departamento_guardado():
    fila = _fila_con_datos_del_mock(departamento_codigo="14063", departamento_nombre="Marcos Juárez")
    r, store, _ = _post_con_campo(fila)
    assert r.status_code == 200, r.text
    assert r.json()["departamento_referencia"]["codigo"] == "14063"
    assert store.actualizaciones == []


def test_campo_viejo_sin_departamento_lo_calcula_y_lo_guarda():
    fila = _fila_con_datos_del_mock(
        departamento_codigo=None, departamento_nombre=None, departamento_provincia=None, departamento_distancia_km=None
    )
    r, store, _ = _post_con_campo(fila)
    assert r.status_code == 200, r.text
    assert r.json()["departamento_referencia"]["nombre"] == "Pergamino"
    assert [a["departamento_nombre"] for a in store.actualizaciones if "departamento_nombre" in a] == ["Pergamino"]


# ---------- Margen bruto por cultivo ----------

from providers.cache import obtener_cache  # noqa: E402
from providers.precios_granos import ESPACIO_PRECIOS  # noqa: E402

PRECIOS_HOY = {"maiz": 180.0, "sorgo": 184.0, "girasol": 398.0, "soja": 353.0, "trigo": 204.5, "cebada": 179.5}


def _guardar_precios(fecha: date = HOY, **precios: float) -> None:
    for grano, usd_t in precios.items():
        valor = {"usd_t": usd_t, "fecha": fecha.isoformat(), "puerto": "Rosario Norte", "jornadas": 5}
        obtener_cache().set(ESPACIO_PRECIOS, grano, valor)


def test_cada_cultivo_trae_el_margen_con_los_dos_precios():
    _guardar_precios(**PRECIOS_HOY)
    data = _simular_con_providers_mockeados(BODY).json()
    assert data["precio_para_comparar"] == "a_cosecha"
    maiz = next(i for i in data["ranking_cultivos"] if i["cultivo"] == "maiz_tardio")["margen"]
    assert maiz["costos_region"] == "Núcleo Sur"  # el lote está en Pergamino
    assert maiz["a_cosecha"]["precio"]["fuente"] == "informe"
    assert maiz["a_cosecha"]["precio"]["entrega"] == "2027-04"
    assert maiz["hoy"]["precio"] == {
        "usd_t": 180.0, "fecha": HOY.isoformat(), "fuente": "sio", "puerto": "Rosario Norte", "entrega": None,
    }
    for m in (maiz["a_cosecha"], maiz["hoy"]):
        assert m["anio_malo_usd_ha"] < m["esperado_usd_ha"] < m["anio_bueno_usd_ha"]
    assert maiz["hoy"]["esperado_usd_ha"] < maiz["a_cosecha"]["esperado_usd_ha"]  # 180 contra 205,5 USD/t
    assert maiz["alquiler_referencia_qq_soja_ha"] == 16.0 and maiz["hoy"]["precio_soja_usd_t"] == 353.0


def test_sin_precios_guardados_responde_igual_con_el_precio_a_cosecha():
    r = _simular_con_providers_mockeados(BODY)
    assert r.status_code == 200, r.text
    margenes = [i["margen"] for i in r.json()["ranking_cultivos"]]
    assert all(m["hoy"] is None for m in margenes)
    assert any(m["a_cosecha"] for m in margenes)
    assert r.json()["precio_para_comparar"] == "a_cosecha"
