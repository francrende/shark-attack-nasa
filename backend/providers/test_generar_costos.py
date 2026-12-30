"""Tests del lector del informe de márgenes (sin los PDF)."""

from __future__ import annotations

import pytest

from providers import generar_costos as g

BUENA = {
    "precio": 360.0, "rinde": 3.46, "ingreso_bruto": 1244.6, "comercializacion": 274.4,
    "ingreso_neto": 970.3, "gastos_directos": 333.8, "margen_bruto": 636.5, "alquiler": 648.0,
}


def _letras(texto: str, x: float, y: float, paso: float = 5.0) -> list[dict]:
    return [
        {"text": t, "x0": x + i * paso, "x1": x + i * paso + 4.0, "bottom": y, "size": 8.0}
        for i, t in enumerate(texto)
    ]


def test_agrupa_letras_separadas_en_celdas_y_renglones():
    letras = _letras("749,5", 100, 50) + _letras("Rinde", 10, 50.5) + _letras("3,32", 100, 62)
    assert g.agrupar_celdas(letras) == [["Rinde", "749,5"], ["3,32"]]


def test_leer_tabla_toma_el_primer_margen_bruto_y_saltea_los_combinados():
    def fila(etiqueta, *valores):
        return [etiqueta, "USD/ha", *valores]

    nueve = ["1,0"] * 9
    renglones = [
        fila("Precio a cosecha", "226,0", "205,5", "360,0", "360,0", "400,0", "226/360", "225,0", "198,0", "225/360"),
        fila("Rendimiento", *nueve), fila("INGRESO BRUTO", *nueve),
        fila("Gastos de comercialización y cosecha", *nueve), fila("INGRESO NETO", *nueve),
        fila("Total Gastos Directos", *nueve), fila("MARGEN BRUTO", *["-41,4"] * 9),
        fila("Costo arrendamiento", *nueve), fila("MARGEN BRUTO", *["99,9"] * 9),
    ]
    tabla = g.leer_tabla(renglones)
    assert tabla is not None
    assert tabla["margen_bruto"][0] == -41.4
    assert tabla["precio"][5] is None and tabla["precio"][6] == 225.0
    assert g.leer_tabla(renglones[:4]) is None


def test_controlar_acepta_una_celda_que_cierra():
    assert g.controlar(BUENA) is None


@pytest.mark.parametrize(
    ("cambio", "texto"),
    [
        ({"ingreso_bruto": 1500.0}, "precio × rinde"),
        ({"margen_bruto": 700.0}, "margen publicado"),
        ({"gastos_directos": 0.0}, "no modela"),
    ],
)
def test_controlar_explica_lo_que_no_cierra(cambio, texto):
    assert texto in (g.controlar(BUENA | cambio) or "")


def test_leer_listado_con_abreviaturas_y_numeros_de_pagina():
    filas = g.leer_listado([
        "N° REGION PROVINCIA Departamento",
        "2 Zona Núcleo Sur BUENOS AIRES SAN NICOLAS 6",
        "3 Oeste Bs. As. -N. La Pampa BUENOS AIRES 9 DE JULIO",
        "7 Cuenca del Salado BUENOS AIRES GRAL. MADARIAGA",
        "15 NOA JUJUY SANTA BARBARA",
    ])
    assert [(n, d) for n, _, _, d in filas] == [
        (2, "san nicolas"), (3, "9 de julio"), (7, "general juan madariaga"),
    ]


def test_asignar_regiones_usa_el_numero_y_marca_la_contradiccion():
    filas = [
        (4, "so bs as", "buenos aires", "bahia blanca"),
        (4, "so bs as", "buenos aires", "puan"),
        (4, "oeste bs as", "buenos aires", "adolfo alsina"),
    ]
    departamentos = {
        "1": {"nombre": "Adolfo Alsina", "provincia": "Buenos Aires"},
        "2": {"nombre": "Bahía Blanca", "provincia": "Buenos Aires"},
    }
    r = g.asignar_regiones(filas, departamentos)
    assert r["departamentos"] == {"1": "sudoeste_ba_sur_lp", "2": "sudoeste_ba_sur_lp"}
    assert list(r["a_revisar"]) == ["1"]


def test_asignar_regiones_falla_si_falta_un_departamento():
    with pytest.raises(ValueError, match="Rosario"):
        g.asignar_regiones(
            [(1, "zona nucleo norte", "santa fe", "caseros")],
            {"1": {"nombre": "Rosario", "provincia": "Santa Fe"}},
        )
