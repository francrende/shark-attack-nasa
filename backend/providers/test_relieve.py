"""Tests del relieve de la vista 3D (sin red): el lector de alturas se inyecta."""

import numpy as np
import pytest

from providers.cache import CacheMemoria, configurar_cache, obtener_cache
from providers import relieve
from providers.relieve import (
    INTENTOS,
    MAX_LADO,
    RelieveNoDisponible,
    _url_copernicus,
    calcular_relieve,
    dentro_del_poligono,
    limites_con_margen,
    obtener_relieve,
)

CUADRADO = [[-33.80, -60.60], [-33.80, -60.592], [-33.807, -60.592], [-33.807, -60.60]]


@pytest.fixture(autouse=True)
def cache_limpia():
    anterior = obtener_cache()
    configurar_cache(CacheMemoria())
    yield
    configurar_cache(anterior)


class Lector:
    def __init__(self, funcion=lambda f, c: 0.0 * f + 80.0, falla=False):
        self.llamadas, self.funcion, self.falla = 0, funcion, falla

    def __call__(self, limites):
        self.llamadas += 1
        if self.falla:
            raise RelieveNoDisponible("sin red")
        sur, oeste, norte, este = limites
        f, c = np.indices((round((norte - sur) * 3600), round((este - oeste) * 3600)))
        return self.funcion(f, c).astype("float32")


def test_limites_contienen_el_campo_con_margen_y_quedan_alineados():
    sur, oeste, norte, este = limites_con_margen(CUADRADO)
    assert sur < -33.807 - 0.0005 and norte > -33.80 + 0.0005
    assert oeste < -60.60 - 0.0006 and este > -60.592 + 0.0006
    for v in (sur, oeste, norte, este):
        assert (v * 3600 - 0.5) == pytest.approx(round(v * 3600 - 0.5), abs=1e-6)


def test_mascara_va_de_norte_a_sur():
    # Triángulo con toda su superficie al norte y al oeste.
    dentro = dentro_del_poligono([[1, 0], [1, 1], [0, 0]], (0, 0, 1, 1), (10, 10))
    assert dentro[0, 0] and not dentro[9, 9]
    assert dentro.mean() == pytest.approx(0.5, abs=0.1)


def test_plano_no_inventa_desnivel():
    relieve = obtener_relieve(CUADRADO, Lector())
    assert relieve["estado"] == "disponible"
    assert relieve["desnivel_m"] == 0
    assert len(relieve["alturas_m"]) == relieve["filas"] * relieve["columnas"]


def test_primera_fila_es_el_norte():
    r = obtener_relieve(CUADRADO, Lector(lambda f, c: 100.0 - f))
    z = np.array(r["alturas_m"]).reshape(r["filas"], r["columnas"])
    assert z[0].mean() > z[-1].mean() + 10


def test_desnivel_ignora_lo_que_queda_fuera_del_campo():
    limites = limites_con_margen(CUADRADO)
    z = Lector()(limites)
    z[0, 0] = 100.0  # un árbol en la esquina del margen
    assert calcular_relieve(z, CUADRADO, limites)["desnivel_m"] == 0


def test_una_arboleda_no_parece_un_cerro_pero_un_bajo_se_conserva():
    def terreno(f, c, alto):
        return np.where((abs(f - 16) < 2) & (abs(c - 16) < 2), 80.0 + alto, 80.0)

    assert obtener_relieve(CUADRADO, Lector(lambda f, c: terreno(f, c, 10)))["desnivel_m"] == 0
    configurar_cache(CacheMemoria())
    assert obtener_relieve(CUADRADO, Lector(lambda f, c: terreno(f, c, -2)))["desnivel_m"] > 0.8


def test_en_la_sierra_no_se_recortan_los_picos():
    def cerro(f, c):
        return 200 + 60 * np.exp(-((f - 16) ** 2 + (c - 16) ** 2) / 40)

    assert obtener_relieve(CUADRADO, Lector(cerro))["desnivel_m"] > 45


def test_campo_grande_se_simplifica():
    grande = [[-33.6, -60.6], [-33.6, -60.4], [-33.7, -60.4], [-33.7, -60.6]]
    r = obtener_relieve(grande, Lector(lambda f, c: 50 + f * 0.01))
    assert max(r["filas"], r["columnas"]) == MAX_LADO


def test_usa_la_cache_y_la_renueva_si_cambia_el_contorno():
    lector = Lector()
    primero = obtener_relieve(CUADRADO, lector)
    assert obtener_relieve(CUADRADO, lector) == primero
    assert lector.llamadas == 1
    obtener_relieve([[-33.801, -60.60], *CUADRADO[1:]], lector)
    assert lector.llamadas == 2


def test_una_falla_no_se_guarda():
    assert obtener_relieve(CUADRADO, Lector(falla=True))["estado"] == "sin_datos"
    assert obtener_relieve(CUADRADO, Lector())["estado"] == "disponible"


@pytest.mark.parametrize("cortes,llega", [(2, True), (INTENTOS, False)])
def test_reintenta_una_descarga_cortada(monkeypatch, cortes, llega):
    intentos = []

    def leer_una_vez(*_):
        intentos.append(1)
        if len(intentos) <= cortes:
            raise RelieveNoDisponible("descarga cortada")
        return np.zeros((3, 3))

    monkeypatch.setattr(relieve, "_leer_una_vez", leer_una_vez)
    monkeypatch.setattr(relieve, "ESPERA_REINTENTO_S", 0)
    if llega:
        assert relieve.leer_recorte([], (0, 0, 1, 1), "float32", 0).shape == (3, 3)
        assert len(intentos) == cortes + 1
    else:
        with pytest.raises(RelieveNoDisponible):
            relieve.leer_recorte([], (0, 0, 1, 1), "float32", 0)
        assert len(intentos) == INTENTOS


def test_grilla_con_huecos_es_sin_datos():
    assert obtener_relieve(CUADRADO, Lector(lambda f, c: np.where(f == 0, np.nan, 80.0)))["estado"] == "sin_datos"


@pytest.mark.parametrize("poligono", [None, [], [[-33.8, -60.6], [-33.0, -60.6], [-33.0, -59.0]]])
def test_sin_contorno_o_desmedido_no_consulta(poligono):
    lector = Lector()
    assert obtener_relieve(poligono, lector)["estado"] == "sin_datos"
    assert lector.llamadas == 0


def test_url_del_archivo_de_pergamino():
    assert "S34_00_W061_00_DEM.tif" in _url_copernicus(-34, -61)
