"""Tests del importador de planillas: lectura, detección, normalización, análisis y plantillas (sin red)."""

from __future__ import annotations

import io
import zipfile
from pathlib import Path

import pytest
from openpyxl import Workbook, load_workbook

from services.importador.analisis import ErrorMapeo, analizar_hoja
from services.importador.deteccion import detectar_tipo, columnas_de, es_fila_de_nota, leer_anio, separar_unidad, ubicar_encabezado
from services.importador.lectura import ErrorLectura, leer_archivo
from services.importador.normalizacion import (
    ValorInvalido,
    inferir_decimal,
    parsear_fecha,
    parsear_numero,
    parsear_rango,
)
from services.importador.plantillas import generar_plantilla
from services.importador.sinonimos import TIPOS, buscar_categoria, CATEGORIAS_GASTO

EJEMPLOS = Path(__file__).parent / "ejemplos"
LOTES = [{"id": "lote-loma", "nombre": "La Loma"}, {"id": "lote-bajo", "nombre": "El Bajo"}]


def _hojas(nombre: str):
    return leer_archivo(nombre, (EJEMPLOS / nombre).read_bytes())


def _xlsx(filas: list[list], titulo: str = "Hoja1") -> bytes:
    libro = Workbook()
    hoja = libro.active
    hoja.title = titulo
    for fila in filas:
        hoja.append(fila)
    salida = io.BytesIO()
    libro.save(salida)
    return salida.getvalue()


def _mapeo(resultado) -> dict[str, str | None]:
    return {c["encabezado"]: c["campo"] for c in resultado.columnas}


# --- Números, fechas y rangos -------------------------------------------------------

@pytest.mark.parametrize("valor, decimal, esperado", [
    ("12,5", ",", 12.5),
    ("1.250,00", ",", 1250.0),
    ("1.500", ",", 1500.0),
    ("6.2", ".", 6.2),
    ("1,250.75", ".", 1250.75),
    ("$ 85,50", ",", 85.5),
    ("US$ 1.000", ",", 1000.0),
    ("30 mm", ",", 30.0),
    ("12,5 ppm", ",", 12.5),
    (7, ",", 7.0),
    ("(15,0)", ",", -15.0),
])
def test_parsear_numero(valor, decimal, esperado):
    assert parsear_numero(valor, decimal) == pytest.approx(esperado)


@pytest.mark.parametrize("valor", ["abc", "", "1,2,3", True])
def test_parsear_numero_invalido(valor):
    with pytest.raises(ValorInvalido):
        parsear_numero(valor, ",")


def test_inferir_decimal_por_columna():
    assert inferir_decimal(["12,5", "3,1", "8"]) == ","
    assert inferir_decimal(["6.2", "5.9", "7"]) == "."
    # Sin evidencia se usa la coma, lo habitual en Argentina: "1.500" son mil quinientos.
    assert inferir_decimal(["1.500", "2.000"]) == ","


@pytest.mark.parametrize("valor, esperado", [
    ("15/08/2025", "2025-08-15"),
    ("5-3-2024", "2024-03-05"),
    ("15/08/25", "2025-08-15"),
    ("2025-08-15", "2025-08-15"),
    ("2025-08-15T00:00:00", "2025-08-15"),
    (45884, "2025-08-15"),
    ("45884", "2025-08-15"),
])
def test_parsear_fecha(valor, esperado):
    assert parsear_fecha(valor).isoformat() == esperado


def test_fecha_que_no_existe_dice_por_que():
    with pytest.raises(ValorInvalido, match="la fecha «31/02/2024» no existe"):
        parsear_fecha("31/02/2024")


def test_fecha_irreconocible_sugiere_formato():
    with pytest.raises(ValorInvalido, match="día/mes/año"):
        parsear_fecha("agosto")


@pytest.mark.parametrize("valor, esperado", [
    ("0-20", (0.0, 20.0)),
    ("0 a 100", (0.0, 100.0)),
    ("20/40 cm", (20.0, 40.0)),
    (20, (None, 20.0)),
])
def test_parsear_rango(valor, esperado):
    assert parsear_rango(valor) == esperado


def test_categorias_por_sinonimo():
    assert buscar_categoria("Fertilizantes", CATEGORIAS_GASTO) == "fertilizante"
    assert buscar_categoria("Herbicidas", CATEGORIAS_GASTO) == "agroquimicos"
    assert buscar_categoria("Varios de campo", CATEGORIAS_GASTO) == "otros"
    assert buscar_categoria("Combustible", CATEGORIAS_GASTO) is None


# --- Detección ------------------------------------------------------------------------

def test_separar_unidad():
    assert separar_unidad("P Bray (ppm)") == ("p bray", "ppm")
    assert separar_unidad("Lluvia mm") == ("lluvia", "mm")
    assert separar_unidad("MO %") == ("mo", "%")
    assert separar_unidad("Importe US$/ha") == ("importe", "us$/ha")
    assert separar_unidad("N-Nitratos") == ("n nitratos", None)
    assert separar_unidad("mm") == ("mm", None)


def test_encabezado_que_no_esta_en_la_primera_fila():
    filas = [["Informe de laboratorio"], [], ["Lote", "pH", "MO (%)", "P (ppm)"], ["La Loma", 6, 3, 12]]
    assert ubicar_encabezado(filas) == 2


def test_tipo_desconocido_va_a_registros():
    columnas = columnas_de(["Insecto", "Cantidad por metro", "Estado"], 3)
    assert detectar_tipo(columnas)[0] == "registros"


def test_leer_anio():
    assert leer_anio("Lluvias 2024") == (2024, None)
    assert leer_anio("Campaña 2023/24") == (2023, 2024)
    assert leer_anio(2022) == (2022, None)
    assert leer_anio("sin año") is None


# --- Ejemplos: tipo correcto y columnas mapeadas sin intervención -------------------------

ESPERADOS = {
    "laboratorio_suelo.xlsx": ("analisis_suelo", {
        "Lote": "lote", "N° muestra": None, "Fecha de muestreo": "fecha", "Profundidad (cm)": "profundidad",
        "pH": "ph", "MO (%)": "materia_organica_pct", "P Bray I (ppm)": "p_ppm", "N-Nitratos (ppm)": "n_nitratos_ppm",
        "S-Sulfatos (ppm)": "s_sulfatos_ppm", "Zn (ppm)": "zn_ppm", "CE (dS/m)": "conductividad_ds_m", "Textura": None,
    }),
    "gastos.csv": ("gastos", {
        "Fecha": "fecha", "Rubro": "categoria", "Concepto": "descripcion", "Proveedor": "proveedor",
        "Importe (US$/ha)": "monto", "Observaciones": "notas", "Comprobante": None,
    }),
    "labores.xlsx": ("labores", {
        "Fecha": "fecha", "Lote": "lote", "Labor": "tipo", "Producto": "producto", "Dosis": "dosis",
        "Unidad": "unidad", "Maquinaria": None, "Observaciones": "notas",
    }),
    "humedad.xlsx": ("mediciones_humedad", {
        "Fecha": "fecha", "Profundidad": "profundidad", "Humedad (%)": "humedad_pct",
        "Agua útil (mm)": "agua_util_mm", "Método": "metodo",
    }),
}


@pytest.mark.parametrize("archivo", list(ESPERADOS))
def test_ejemplos_detectan_tipo_y_columnas(archivo):
    tipo, mapeo = ESPERADOS[archivo]
    hoja = _hojas(archivo)[0]
    resultado = analizar_hoja(hoja.nombre, hoja.filas, lotes=LOTES)
    assert resultado.tipo == tipo
    obtenido = _mapeo(resultado)
    aciertos = sum(1 for enc, campo in mapeo.items() if obtenido.get(enc) == campo)
    assert aciertos / len(mapeo) >= 0.9, obtenido


def test_laboratorio_normaliza_coma_decimal_y_avisa_fecha_inexistente():
    hoja = _hojas("laboratorio_suelo.xlsx")[0]
    r = analizar_hoja(hoja.nombre, hoja.filas, lotes=LOTES)
    assert r.fila_encabezado == 4
    assert len(r.filas) == 3
    bajo = next(f for f in r.filas if f["field_id"] == "lote-bajo")
    assert bajo["datos"]["p_ppm"] == 12.5 and bajo["datos"]["ph"] == 5.9
    assert bajo["datos"]["fecha"] == "2025-08-13"
    assert bajo["datos"]["profundidad_desde_cm"] == 0 and bajo["datos"]["profundidad_hasta_cm"] == 20
    assert bajo["datos"]["p_metodo"] == "bray_1"  # sale del encabezado "P Bray I"
    # Ninguna columna se pierde: lo que no tiene campo va a los datos adicionales.
    assert bajo["datos"]["extra"] == {"N° muestra": "M-103", "Textura": "Franco"}
    assert [e["mensaje"] for e in r.errores] == ["Fila 8: la fecha «31/02/2025» no existe."]


def test_aclaraciones_al_pie_no_son_filas_de_datos():
    filas = [
        ["Lote", "Fecha", "Profundidad", "pH", "P (ppm)"],
        ["La Loma", "05/08/2025", "0-20", "6,2", 14],
        [None, None, None, None, None],
        ["Los valores informados corresponden únicamente a las muestras recibidas.", None, None, None, None],
        ["Firma del responsable técnico", None, None, None, None],
    ]
    r = analizar_hoja("Informe", filas, lotes=LOTES)
    assert len(r.filas) == 1 and r.errores == []
    assert "Las filas 4, 5 parecen aclaraciones y no datos: no se importan." in r.avisos


def test_fila_de_nota_solo_con_una_frase_en_una_tabla_ancha():
    assert es_fila_de_nota(["Muestras tomadas con barreno", None, None], 3)
    assert not es_fila_de_nota(["La Loma", None, None], 3)  # un nombre suelto puede ser un dato
    assert not es_fila_de_nota(["Lluvia de la tarde fuerte", 12, None], 3)  # tiene otro dato
    assert not es_fila_de_nota(["Muestras tomadas con barreno"], 2)  # en una tabla de dos columnas, no
    assert not es_fila_de_nota([45000, None, None], 3)


def test_lluvias_diarias_con_un_mes_por_columna():
    hoja = next(h for h in _hojas("lluvias_por_mes.xlsx") if h.nombre == "2024")
    r = analizar_hoja(hoja.nombre, hoja.filas, field_id="lote-loma")
    assert (r.tipo, r.formato) == ("lluvias", "lluvia_diaria")
    fechas = {f["datos"]["fecha"]: f["datos"]["mm"] for f in r.filas}
    assert fechas["2024-01-03"] == 25 and fechas["2024-01-15"] == 12.5 and fechas["2024-12-31"] == 14
    assert len(fechas) == 8  # la fila de totales no es un día
    assert r.errores[0]["mensaje"] == "Fila 32: el 30 de febrero de 2024 no existe."


def test_lluvias_por_anio_son_totales_mensuales():
    hoja = next(h for h in _hojas("lluvias_por_mes.xlsx") if h.nombre == "Resumen")
    r = analizar_hoja(hoja.nombre, hoja.filas, field_id="lote-loma")
    assert r.formato == "lluvia_mensual"
    assert len(r.filas) == 24  # 2 años x 12 meses; sin la fila de promedio ni la columna de total
    enero = next(f["datos"] for f in r.filas if f["datos"]["fecha"] == "2022-01-31")
    assert enero["mm"] == 110 and enero["fuente"] == "total_mensual"


def test_lluvia_diaria_sin_anio_lo_pide():
    filas = [["Día", "Ene", "Feb", "Mar", "Abr"], [1, 10, None, None, 5], [2, None, 8, None, None]]
    r = analizar_hoja("Hoja1", filas, field_id="lote-loma")
    assert r.faltantes == ["anio"] and r.filas == []
    r = analizar_hoja("Hoja1", filas, field_id="lote-loma", valores_fijos={"anio": 2025})
    assert {f["datos"]["fecha"] for f in r.filas} == {"2025-01-01", "2025-04-01", "2025-02-02"}


def test_lluvia_de_campania_reparte_los_anios():
    filas = [["Campaña 2023/24"], ["Día", "Jul", "Ago", "Ene", "Feb"], [10, 5, None, 20, None]]
    r = analizar_hoja("Lluvias", filas, field_id="lote-loma")
    assert {f["datos"]["fecha"] for f in r.filas} == {"2023-07-10", "2024-01-10"}


def test_gastos_toma_moneda_y_por_hectarea_del_encabezado():
    hoja = _hojas("gastos.csv")[0]
    r = analizar_hoja(hoja.nombre, hoja.filas, field_id="lote-loma")
    assert r.valores_fijos == {"moneda": "USD", "por_hectarea": True}
    assert len(r.filas) == 6
    datos = [f["datos"] for f in r.filas]
    assert datos[0]["monto"] == 85.5 and datos[0]["categoria"] == "semilla" and datos[0]["moneda"] == "USD"
    assert datos[4]["monto"] == 1250.0  # "1.250,00"
    assert datos[2]["categoria"] == "labores"  # "Contratista"
    assert datos[3]["categoria"] == "agroquimicos"
    assert datos[0]["extra"] == {"Comprobante": "FC-0001"}
    assert r.errores == [{"fila": 8, "mensaje": "Fila 8: «abc» no es un número en la columna «Importe (US$/ha)»."}]


def test_categoria_desconocida_va_a_otros_sin_perder_el_texto():
    filas = [["Fecha", "Rubro", "Importe ($)"], ["01/05/2025", "Combustible", "1000"]]
    r = analizar_hoja("Gastos", filas, field_id="lote-loma")
    datos = r.filas[0]["datos"]
    assert datos["categoria"] == "otros" and datos["moneda"] == "ARS"
    assert datos["extra"] == {"Categoría original": "Combustible"}


def test_gastos_sin_moneda_la_pide():
    filas = [["Fecha", "Rubro", "Importe"], ["01/05/2025", "Semilla", "1000"]]
    r = analizar_hoja("Gastos", filas, field_id="lote-loma")
    assert r.faltantes == ["moneda"] and r.filas == []
    r = analizar_hoja("Gastos", filas, field_id="lote-loma", valores_fijos={"moneda": "ARS"})
    assert r.filas[0]["datos"]["moneda"] == "ARS"


def test_labores_reparte_por_lote_y_avisa_lote_desconocido():
    hoja = _hojas("labores.xlsx")[0]
    r = analizar_hoja(hoja.nombre, hoja.filas, lotes=LOTES)
    assert [f["datos"]["tipo"] for f in r.filas] == ["pulverizacion", "fertilizacion", "siembra"]
    assert {f["field_id"] for f in r.filas} == {"lote-loma"}
    assert r.filas[1]["datos"]["unidad"] == "kg_ha"
    assert r.filas[0]["datos"]["extra"] == {"Maquinaria": "Autopropulsada"}
    assert "no hay ningún lote llamado «Lote Sur»" in r.errores[0]["mensaje"]


def test_sin_lote_ni_columna_de_lote_lo_pide():
    hoja = _hojas("humedad.xlsx")[0]
    r = analizar_hoja(hoja.nombre, hoja.filas, lotes=LOTES)
    assert r.faltantes == ["lote"]


def test_hoja_sin_tipo_reconocible_es_registro_con_nombre_de_hoja():
    filas = [["Fecha", "Insecto", "Cantidad por metro"], ["10/01/2025", "Chinche", "2"]]
    r = analizar_hoja("Monitoreo de plagas", filas, field_id="lote-loma")
    assert r.tipo == "registros"
    datos = r.filas[0]["datos"]
    assert datos["tipo"] == "Monitoreo de plagas"
    assert datos["datos"] == {"Insecto": "Chinche", "Cantidad por metro": "2"}


def test_mapeo_corregido_por_el_usuario():
    filas = [["Fecha", "Valor"], ["01/03/2025", "18,5"]]
    r = analizar_hoja("Hoja1", filas, tipo="lluvias", field_id="lote-loma")
    assert r.filas == [] or r.filas[0]["datos"].get("mm") is None
    r = analizar_hoja("Hoja1", filas, tipo="lluvias", mapeo={"0": "fecha", "1": "mm"}, field_id="lote-loma")
    assert r.filas[0]["datos"]["mm"] == 18.5


def test_mapeo_invalido():
    filas = [["Fecha", "Valor"], ["01/03/2025", "18"]]
    with pytest.raises(ErrorMapeo, match="no es un dato"):
        analizar_hoja("Hoja1", filas, tipo="lluvias", mapeo={"1": "p_ppm"}, field_id="x")
    with pytest.raises(ErrorMapeo, match="dos columnas"):
        analizar_hoja("Hoja1", filas, tipo="lluvias", mapeo={"0": "mm", "1": "mm"}, field_id="x")


def test_fuera_de_rango_en_lenguaje_de_productor():
    filas = [["Fecha", "pH", "P (ppm)"], ["01/03/2025", "19", "10"]]
    r = analizar_hoja("Suelo", filas, field_id="lote-loma")
    assert r.errores[0]["mensaje"] == "Fila 2: «pH» no puede ser mayor que 14."


def test_materia_organica_en_g_kg_se_convierte_a_porcentaje():
    filas = [["Fecha", "MO (g/kg)", "pH"], ["01/03/2025", "32", "6"]]
    r = analizar_hoja("Suelo", filas, field_id="lote-loma")
    assert r.filas[0]["datos"]["materia_organica_pct"] == pytest.approx(3.2)


# --- Lectura ---------------------------------------------------------------------------

def test_csv_con_punto_y_coma_y_latin1():
    hojas = _hojas("gastos.csv")
    assert hojas[0].nombre == "gastos"
    assert hojas[0].filas[1][2] == "Soja grupo 4 tratada"
    assert hojas[0].filas[2][3] == "Agronomía Ejemplo"


def test_xlsx_varias_hojas_y_fechas_iso():
    hojas = _hojas("lluvias_por_mes.xlsx")
    assert [h.nombre for h in hojas] == ["2024", "Resumen"]
    lab = _hojas("laboratorio_suelo.xlsx")[0]
    assert lab.filas[4][2] == "2025-08-12"


def test_rechaza_xls_viejo_y_macros():
    with pytest.raises(ErrorLectura, match=r"\.xls"):
        leer_archivo("viejo.xls", b"\xd0\xcf\x11\xe0" + b"0" * 100)
    with pytest.raises(ErrorLectura, match="macros"):
        leer_archivo("con_macros.xlsm", _xlsx([["a"]]))
    # Un .xlsm renombrado a .xlsx igual trae las macros adentro.
    original = zipfile.ZipFile(io.BytesIO(_xlsx([["Fecha"]])))
    con_vba = io.BytesIO()
    with zipfile.ZipFile(con_vba, "w") as destino:
        for info in original.infolist():
            destino.writestr(info, original.read(info.filename))
        destino.writestr("xl/vbaProject.bin", b"macro")
    with pytest.raises(ErrorLectura, match="macros"):
        leer_archivo("renombrado.xlsx", con_vba.getvalue())


def test_rechaza_archivos_grandes_vacios_y_otros_formatos():
    with pytest.raises(ErrorLectura, match="5 MB"):
        leer_archivo("grande.csv", b"a" * (5 * 1024 * 1024 + 1))
    with pytest.raises(ErrorLectura, match="vacío"):
        leer_archivo("vacio.csv", b"")
    with pytest.raises(ErrorLectura, match="Solo se pueden"):
        leer_archivo("informe.pdf", b"%PDF-1.4")


def test_rechaza_hojas_de_mas_de_5000_filas():
    filas = [["Fecha", "Lluvia"]] + [["01/01/2025", 1]] * 5100
    with pytest.raises(ErrorLectura, match="5.000 filas"):
        leer_archivo("enorme.xlsx", _xlsx(filas))


# --- Plantillas -------------------------------------------------------------------------

@pytest.mark.parametrize("tipo", TIPOS)
def test_plantilla_se_reconoce_a_si_misma(tipo):
    contenido = generar_plantilla(tipo)
    libro = load_workbook(io.BytesIO(contenido))
    assert libro.sheetnames == ["Datos", "Instrucciones"]
    hoja = leer_archivo(f"plantilla-{tipo}.xlsx", contenido)[0]
    r = analizar_hoja(hoja.nombre, hoja.filas, tipo=None if tipo != "registros" else "registros", lotes=LOTES)
    assert r.tipo == tipo
    assert r.errores == [], r.errores
    assert len(r.filas) == 1
    assert all(c["campo"] is not None for c in r.columnas if c["encabezado"] != "Chinches por metro")
