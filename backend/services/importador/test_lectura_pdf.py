"""Tests de la lectura de tablas de PDF. Los PDF se arman acá mismo, sin archivos ni red."""

from __future__ import annotations

import pytest

from services.importador.analisis import analizar_hoja
from services.importador.lectura import ErrorLectura, leer_archivo

LOTE = "lote-loma"
LOTES = [{"id": LOTE, "nombre": "La Loma"}]


def _pdf(paginas: list[tuple[list[tuple[float, float, str]], list[tuple[float, float, float, float]]]]) -> bytes:
    """PDF mínimo: por página, textos (x, y desde arriba, texto) y líneas (x0, y0, x1, y1)."""
    n = len(paginas)
    hijos = " ".join(f"{4 + 2 * i} 0 R" for i in range(n))
    objetos = [
        b"<< /Type /Catalog /Pages 2 0 R >>",
        f"<< /Type /Pages /Kids [{hijos}] /Count {n} >>".encode(),
        b"<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>",
    ]
    for i, (textos, lineas) in enumerate(paginas):
        ops = [f"{x0} {800 - y0} m {x1} {800 - y1} l S" for x0, y0, x1, y1 in lineas]
        for x, y, texto in textos:
            escapado = texto.replace("(", r"\(").replace(")", r"\)")
            ops.append(f"BT /F1 9 Tf {x} {800 - y} Td ({escapado}) Tj ET")
        flujo = "\n".join(ops).encode("cp1252")
        objetos.append(
            f"<< /Type /Page /Parent 2 0 R /MediaBox [0 0 600 800] /Contents {5 + 2 * i} 0 R "
            "/Resources << /Font << /F1 3 0 R >> >> >>".encode()
        )
        objetos.append(b"<< /Length %d >>\nstream\n%s\nendstream" % (len(flujo), flujo))
    salida, posiciones = b"%PDF-1.4\n", []
    for k, objeto in enumerate(objetos, start=1):
        posiciones.append(len(salida))
        salida += b"%d 0 obj\n%s\nendobj\n" % (k, objeto)
    xref = len(salida)
    salida += b"xref\n0 %d\n0000000000 65535 f \n" % (len(objetos) + 1)
    salida += b"".join(b"%010d 00000 n \n" % p for p in posiciones)
    return salida + b"trailer << /Size %d /Root 1 0 R >>\nstartxref\n%d\n%%%%EOF" % (len(objetos) + 1, xref)


def _tabla(filas: list[list[str]], y: float = 100, con_lineas: bool = True, ancho: float = 100):
    textos = [(44 + j * ancho, y + 14 + i * 20, c) for i, f in enumerate(filas) for j, c in enumerate(f) if c]
    if not con_lineas:
        return textos, []
    alto, largo = len(filas) * 20, len(filas[0]) * ancho
    lineas = [(40, y + i * 20, 40 + largo, y + i * 20) for i in range(len(filas) + 1)]
    lineas += [(40 + j * ancho, y, 40 + j * ancho, y + alto) for j in range(len(filas[0]) + 1)]
    return textos, lineas


HORIZONTAL = [
    ["Lote", "Fecha", "P Bray (ppm)", "MO (%)", "pH"],
    ["La Loma", "12/08/2025", "14,2", "2,9", "6,1"],
    ["La Loma", "13/08/2025", "9,8", "2,4", "5,9"],
]
VERTICAL = [
    ["Determinación", "Resultado", "Unidad", "Valor de referencia"],
    ["Fósforo Bray", "14,2", "ppm", "20"],
    ["Materia orgánica", "2,9", "%", "3"],
    ["pH", "6,1", "", "6,5"],
    ["Nitratos", "38", "ppm", "50"],
]


@pytest.mark.parametrize("con_lineas", [True, False])
def test_tabla_horizontal_con_y_sin_lineas(con_lineas):
    textos, lineas = _tabla(HORIZONTAL, con_lineas=con_lineas)
    textos.append((44, 60, "Laboratorio del Sur"))
    [hoja] = leer_archivo("informe.pdf", _pdf([(textos, lineas)]))
    r = analizar_hoja(hoja.nombre, hoja.filas, field_id=LOTE, lotes=LOTES)
    assert r.tipo == "analisis_suelo" and not r.errores
    assert [(f["datos"]["fecha"], f["datos"]["p_ppm"], f["datos"]["ph"]) for f in r.filas] == [
        ("2025-08-12", 14.2, 6.1), ("2025-08-13", 9.8, 5.9),
    ]


@pytest.mark.parametrize("con_lineas", [True, False])
def test_informe_vertical_se_da_vuelta_con_su_unidad_y_su_fecha(con_lineas):
    textos, lineas = _tabla(VERTICAL, con_lineas=con_lineas)
    textos += [(44, 60, "Fecha de muestreo: 12/08/2025"), (44, 75, "Fecha de informe: 20/08/2025")]
    [hoja] = leer_archivo("informe.pdf", _pdf([(textos, lineas)]))
    r = analizar_hoja(hoja.nombre, hoja.filas, tipo="analisis_suelo", field_id=LOTE, lotes=LOTES)
    assert not r.errores and len(r.filas) == 1
    datos = r.filas[0]["datos"]
    assert datos["fecha"] == "2025-08-12"
    assert (datos["p_ppm"], datos["materia_organica_pct"], datos["ph"], datos["n_nitratos_ppm"]) == (14.2, 2.9, 6.1, 38)


def test_informe_vertical_con_fechas_dudosas_no_elige_una():
    textos, lineas = _tabla(VERTICAL)
    textos += [(44, 60, "Fecha de recepción: 14/08/2025"), (44, 75, "Fecha de informe: 20/08/2025")]
    [hoja] = leer_archivo("informe.pdf", _pdf([(textos, lineas)]))
    r = analizar_hoja(hoja.nombre, hoja.filas, tipo="analisis_suelo", field_id=LOTE, lotes=LOTES)
    assert r.faltantes == ["fecha"]


def test_varias_muestras_por_columna_dan_una_fila_cada_una():
    filas = [["Determinación", "Loma alta", "Bajo"], ["Fósforo (ppm)", "14,2", "8,1"], ["pH", "6,1", "5,7"],
             ["Materia orgánica (%)", "2,9", "3,3"]]
    [hoja] = leer_archivo("informe.pdf", _pdf([_tabla(filas)]))
    assert [f[:3] for f in hoja.filas] == [
        ["Muestra", "Fósforo (ppm)", "pH"], ["Loma alta", "14,2", "6,1"], ["Bajo", "8,1", "5,7"],
    ]


def test_tabla_en_dos_paginas_es_una_sola_sin_encabezado_repetido():
    otra = [HORIZONTAL[0], ["La Loma", "14/08/2025", "11,0", "2,6", "6,0"]]
    [hoja] = leer_archivo("informe.pdf", _pdf([_tabla(HORIZONTAL), _tabla(otra)]))
    assert len(hoja.filas) == 4 and hoja.filas[-1][1] == "14/08/2025"


@pytest.mark.parametrize("contenido, motivo", [
    (_pdf([([], [(10, 10, 50, 50)])]), "escaneada"),
    (_pdf([([(44, 60, "Una carta sin tablas")], [])]), "ninguna tabla"),
    (b"%PDF-1.4 roto", "No se pudo abrir"),
    (_pdf([([(44, 60, "x")], [])] * 31), "30 páginas"),
])
def test_pdf_que_no_se_puede_importar_dice_por_que(contenido, motivo):
    with pytest.raises(ErrorLectura, match=motivo):
        leer_archivo("informe.pdf", contenido)
