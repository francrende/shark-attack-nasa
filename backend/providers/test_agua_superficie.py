"""Tests del agua vista por satélite (sin red): el lector se inyecta."""

import numpy as np
import pytest

from providers.agua_superficie import MAX_LADO, SIN_OBSERVACION, _url_agua, obtener_agua
from providers.cache import CacheMemoria, configurar_cache, obtener_cache
from providers.relieve import RelieveNoDisponible

CUADRADO = [[-33.80, -60.60], [-33.80, -60.59], [-33.81, -60.59], [-33.81, -60.60]]


@pytest.fixture(autouse=True)
def cache_limpia():
    anterior = obtener_cache()
    configurar_cache(CacheMemoria())
    yield
    configurar_cache(anterior)


def lector(funcion):
    def leer(limites):
        leer.llamadas += 1
        sur, oeste, norte, este = limites
        f, c = np.indices((round((norte - sur) * 4000), round((este - oeste) * 4000)))
        return funcion(f, c).astype("uint8")

    leer.llamadas = 0
    return leer


def test_mide_la_parte_del_campo_con_agua():
    # El campo ocupa 40 × 40 celdas y el margen, 2: la mitad norte termina en la fila 22.
    r = obtener_agua(CUADRADO, lector(lambda f, c: np.where(f < 22, 5, 0)))
    assert r["superficie_pct"] == pytest.approx(50, abs=3)
    assert r["frecuencia_pct"][0] == 5 and r["frecuencia_pct"][-1] == 0


def test_agua_afuera_del_campo_no_suma():
    assert obtener_agua(CUADRADO, lector(lambda f, c: np.where(f == 0, 90, 0)))["superficie_pct"] == 0


def test_sin_observacion_no_es_agua():
    r = obtener_agua(CUADRADO, lector(lambda f, c: np.full(f.shape, SIN_OBSERVACION)))
    assert r["superficie_pct"] == 0 and max(r["frecuencia_pct"]) == 0


def test_campo_grande_conserva_un_bajo_chico():
    grande = [[-33.6, -60.6], [-33.6, -60.5], [-33.7, -60.5], [-33.7, -60.6]]
    r = obtener_agua(grande, lector(lambda f, c: np.where((f == 201) & (c == 133), 7, 0)))
    assert max(r["filas"], r["columnas"]) <= MAX_LADO
    assert max(r["frecuencia_pct"]) == 7
    # La celda sigue en su lugar aunque la grilla se haya achicado.
    fila, columna = divmod(r["frecuencia_pct"].index(7), r["columnas"])
    sur, oeste, norte, este = r["limites"]
    assert norte - (fila + 0.5) * (norte - sur) / r["filas"] == pytest.approx(-33.6 - 0.05, abs=0.001)
    assert oeste + (columna + 0.5) * (este - oeste) / r["columnas"] == pytest.approx(-60.6 + 0.0328, abs=0.001)


def test_usa_la_cache_y_no_guarda_fallas():
    def falla(_):
        raise RelieveNoDisponible("sin red")

    assert obtener_agua(CUADRADO, falla)["estado"] == "sin_datos"
    leer = lector(lambda f, c: 0 * f)
    obtener_agua(CUADRADO, leer)
    assert obtener_agua(CUADRADO, leer)["estado"] == "disponible"
    assert leer.llamadas == 1


def test_sin_contorno_no_consulta():
    leer = lector(lambda f, c: 0 * f)
    assert obtener_agua(None, leer)["estado"] == "sin_datos" and leer.llamadas == 0


def test_url_por_esquina_noroeste():
    assert "occurrence_70W_30Sv1_4_2021.tif" in _url_agua(-30, -70)
