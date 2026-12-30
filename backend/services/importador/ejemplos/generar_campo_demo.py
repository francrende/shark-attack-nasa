"""Genera planillas de un campo ficticio para probar el importador a mano desde la pantalla de Gestión.

A diferencia de ``generar_ejemplos.py`` (casos chicos para los tests), estas traen datos completos y
verosímiles de dos lotes, «La Loma» y «El Bajo», durante dos campañas. La última planilla junta errores
típicos a propósito. Uso: ``python generar_campo_demo.py`` (deja todo en ``campo_demo/``).
"""

from __future__ import annotations

import calendar
import random
from datetime import date, timedelta
from pathlib import Path

from openpyxl import Workbook
from openpyxl.styles import Font

CARPETA = Path(__file__).parent / "campo_demo"
NEGRITA = Font(bold=True)
MESES = ["Ene", "Feb", "Mar", "Abr", "May", "Jun", "Jul", "Ago", "Sep", "Oct", "Nov", "Dic"]
# Lluvia media mensual (mm) de la zona núcleo: sirve de base para que los totales sean creíbles.
LLUVIA_MEDIA = [115, 105, 120, 85, 45, 25, 22, 30, 55, 105, 110, 120]


def _encabezado(hoja, columnas: list[str]) -> None:
    hoja.append(columnas)
    for celda in hoja[hoja.max_row]:
        celda.font = NEGRITA


def _ancho(hoja, ancho: int = 16) -> None:
    for columna in hoja.columns:
        hoja.column_dimensions[columna[0].column_letter].width = ancho


def analisis_suelo() -> None:
    libro = Workbook()
    hoja = libro.active
    hoja.title = "Resultados"
    hoja.append(["Laboratorio de Suelos del Oeste (ficticio)"])
    hoja["A1"].font = Font(bold=True, size=14)
    hoja.append(["Informe de análisis de suelo", None, None, None, "Solicitante: Establecimiento La Esperanza"])
    hoja.append(["Método de fósforo: Bray I"])
    hoja.append([])
    _encabezado(hoja, [
        "Lote", "N° muestra", "Fecha de extracción", "Profundidad (cm)", "pH", "MO (%)", "P Bray I (ppm)",
        "N-Nitratos (ppm)", "S-Sulfatos (ppm)", "Zn (ppm)", "CE (dS/m)", "Textura",
    ])
    filas = [
        ("La Loma", "25-0811", date(2025, 8, 5), "0-20", 6.2, 2.9, 13.8, 21, 8.1, 0.85, 0.32, "Franco limoso"),
        ("La Loma", "25-0812", date(2025, 8, 5), "20-40", 6.5, 1.8, 5.9, 10, 5.4, 0.52, 0.29, "Franco limoso"),
        ("El Bajo", "25-0813", date(2025, 8, 5), "0-20", 5.9, 3.6, 18.4, 26, 9.6, 1.12, 0.41, "Franco"),
        ("El Bajo", "25-0814", date(2025, 8, 5), "20-40", 6.1, 2.3, 7.2, 13, 6.3, 0.61, 0.37, "Franco"),
        ("La Loma", "26-0907", date(2026, 8, 11), "0-20", 6.1, 2.8, 11.2, 17, 7.4, 0.78, 0.33, "Franco limoso"),
        ("La Loma", "26-0908", date(2026, 8, 11), "20-40", 6.4, 1.7, 5.1, 9, 5.0, 0.49, 0.30, "Franco limoso"),
        ("El Bajo", "26-0909", date(2026, 8, 11), "0-20", 5.8, 3.5, 15.9, 24, 9.1, 1.05, 0.44, "Franco"),
        ("El Bajo", "26-0910", date(2026, 8, 11), "20-40", 6.0, 2.2, 6.6, 12, 6.0, 0.58, 0.39, "Franco"),
    ]
    for fila in filas:
        hoja.append(list(fila))
        hoja.cell(hoja.max_row, 3).number_format = "DD/MM/YYYY"
    hoja.append([])
    hoja.append(["Los valores informados corresponden únicamente a las muestras recibidas."])
    _ancho(hoja)
    libro.save(CARPETA / "1_analisis_suelo_laboratorio.xlsx")


def _lluvias_diarias(anio: int, hasta: date, azar: random.Random) -> dict[tuple[int, int], float]:
    """Reparte la lluvia media de cada mes en unos pocos eventos, con un poco de variación entre años."""
    valores: dict[tuple[int, int], float] = {}
    for mes in range(1, 13):
        total = LLUVIA_MEDIA[mes - 1] * azar.uniform(0.5, 1.5)
        eventos = max(1, round(total / 22))
        dias = azar.sample(range(1, calendar.monthrange(anio, mes)[1] + 1), eventos)
        pesos = [azar.uniform(0.3, 1.0) for _ in dias]
        for dia, peso in zip(dias, pesos):
            if date(anio, mes, dia) > hasta:
                continue
            mm = round(total * peso / sum(pesos) * 2) / 2  # el pluviómetro se lee de a medio milímetro
            if mm >= 1:
                valores[(dia, mes)] = mm
    return valores


def _hoja_lluvia_diaria(libro: Workbook, anio: int, hasta: date, azar: random.Random, primera: bool) -> None:
    hoja = libro.active if primera else libro.create_sheet()
    hoja.title = str(anio)
    hoja.append([f"Pluviómetro casa - Establecimiento La Esperanza - Año {anio}"])
    hoja["A1"].font = NEGRITA
    _encabezado(hoja, ["Día", *MESES])
    valores = _lluvias_diarias(anio, hasta, azar)
    for dia in range(1, 32):
        hoja.append([dia, *[valores.get((dia, mes)) for mes in range(1, 13)]])
    totales = [sum(v for (_, m), v in valores.items() if m == mes) for mes in range(1, 13)]
    hoja.append(["Total", *totales])
    hoja.append(["Total anual", sum(totales)])
    _ancho(hoja, 8)


def lluvias() -> None:
    azar = random.Random(2026)
    libro = Workbook()
    _hoja_lluvia_diaria(libro, 2025, date(2025, 12, 31), azar, primera=True)
    _hoja_lluvia_diaria(libro, 2026, date(2026, 12, 15), azar, primera=False)

    # Años anteriores solo con el total del mes: no se superponen con las hojas diarias.
    historico = libro.create_sheet("Histórico")
    _encabezado(historico, ["Año", "Enero", "Febrero", "Marzo", "Abril", "Mayo", "Junio", "Julio", "Agosto",
                            "Septiembre", "Octubre", "Noviembre", "Diciembre", "Total"])
    for anio in range(2020, 2025):
        meses = [round(m * azar.uniform(0.4, 1.6)) for m in LLUVIA_MEDIA]
        historico.append([anio, *meses, sum(meses)])
    historico.append(["Promedio"] + [None] * 13)
    _ancho(historico, 11)
    libro.save(CARPETA / "2_lluvias_pluviometro.xlsx")


def gastos() -> None:
    lineas = [
        "Fecha;Rubro;Concepto;Proveedor;Importe (US$/ha);Comprobante;Observaciones",
        "10/04/2025;Arrendamiento;Alquiler campaña 25/26 (1ra cuota);Propietario;180,00;REC-0101;",
        "05/09/2025;Agroquímicos;Barbecho largo: glifosato + 2,4D + atrazina;Agronomía San Martín;24,60;FC-A-1520;",
        "02/10/2025;Agroquímicos;Barbecho corto: glifosato + flumioxazin;Agronomía San Martín;19,80;FC-A-1588;",
        "02/10/2025;Labores;Pulverización terrestre (2 pasadas);Servicios Rurales Díaz;12,00;FC-B-0341;",
        "28/10/2025;Semillas;Soja DM 46i20 STS tratada e inoculada;Semillería del Sur;72,50;FC-A-0912;80 kg/ha",
        "28/10/2025;Fertilizantes;Superfosfato simple 100 kg/ha;Agronomía San Martín;43,00;FC-A-1610;",
        "05/11/2025;Labores;Siembra directa;Servicios Rurales Díaz;48,00;FC-B-0355;",
        "10/12/2025;Agroquímicos;Postemergente: glifosato + cletodim;Agronomía San Martín;14,20;FC-A-1702;",
        "10/12/2025;Labores;Pulverización terrestre;Servicios Rurales Díaz;6,00;FC-B-0379;",
        "20/01/2026;Agroquímicos;Insecticida + fungicida R3;Agronomía San Martín;28,40;FC-A-1777;Chinche y mancha marrón",
        "20/01/2026;Labores;Pulverización aérea;Aeroaplicaciones Norte;9,50;FC-C-0045;",
        "15/02/2026;Seguro;Seguro de granizo;Aseguradora Rural;11,30;POL-5521;",
        "10/04/2026;Arrendamiento;Alquiler campaña 25/26 (2da cuota);Propietario;180,00;REC-0102;",
        "18/04/2026;Cosecha;Cosecha soja (8% del rinde);Contratista Gómez;52,00;FC-B-0410;",
        "20/04/2026;Flete;Flete corto a acopio (35 km);Transportes La Ruta;21,40;FC-A-2001;",
        "25/04/2026;Comercialización;Comisión y paritarias de acopio;Acopio Cooperativo;16,80;LIQ-3310;",
        "30/04/2026;Estructura;Administración y honorarios;Estudio Contable;14,00;FC-C-0088;",
    ]
    (CARPETA / "3_gastos_soja_2025-26.csv").write_bytes(("\r\n".join(lineas) + "\r\n").encode("cp1252"))


def labores() -> None:
    libro = Workbook()
    hoja = libro.active
    hoja.title = "Labores 25-26"
    _encabezado(hoja, ["Fecha", "Lote", "Labor", "Producto", "Dosis", "Unidad", "Maquinaria", "Observaciones"])
    filas = [
        (date(2025, 9, 5), "La Loma", "Pulverización", "Glifosato 66% + 2,4D + Atrazina", 2.5, "l/ha", "Autopropulsada", "Barbecho largo"),
        (date(2025, 9, 8), "El Bajo", "Pulverización", "Glifosato 66% + Atrazina", 2.2, "l/ha", "Autopropulsada", "Barbecho para maíz"),
        (date(2025, 9, 18), "El Bajo", "Fertilización", "Fosfato monoamónico (MAP)", 110, "kg/ha", "Sembradora", "En la línea"),
        (date(2025, 9, 18), "El Bajo", "Siembra", "Maíz DK 72-70 VT3P", 80000, "otra", "Sembradora 16 surcos a 52 cm", "80.000 semillas por ha"),
        (date(2025, 10, 2), "La Loma", "Pulverización", "Glifosato 66% + Flumioxazin", 2.0, "l/ha", "Autopropulsada", "Barbecho corto"),
        (date(2025, 10, 20), "El Bajo", "Fertilización", "Urea", 180, "kg/ha", "Fertilizadora al voleo", "Estado V6"),
        (date(2025, 10, 28), "La Loma", "Fertilización", "Superfosfato simple", 100, "kg/ha", "Fertilizadora al voleo", None),
        (date(2025, 11, 5), "La Loma", "Siembra", "Soja DM 46i20 STS", 80, "kg/ha", "Sembradora 35 cuerpos", "Inoculada"),
        (date(2025, 11, 25), "El Bajo", "Pulverización", "Clorantraniliprole", 0.05, "l/ha", "Autopropulsada", "Cogollero"),
        (date(2025, 12, 10), "La Loma", "Pulverización", "Glifosato + Cletodim", 2.0, "l/ha", "Autopropulsada", "Postemergente"),
        (date(2026, 1, 20), "La Loma", "Pulverización", "Insecticida + fungicida", 0.8, "l/ha", "Avión", "R3"),
        (date(2026, 3, 25), "El Bajo", "Cosecha", "Maíz", 10.4, "t/ha", "Cosechadora", "Humedad 16%"),
        (date(2026, 4, 18), "La Loma", "Cosecha", "Soja", 3.6, "t/ha", "Cosechadora", None),
        (date(2026, 5, 28), "La Loma", "Fertilización", "Fosfato monoamónico (MAP)", 90, "kg/ha", "Sembradora", None),
        (date(2026, 5, 28), "La Loma", "Siembra", "Trigo Baguette 750", 120, "kg/ha", "Sembradora 35 cuerpos", None),
        (date(2026, 6, 2), "El Bajo", "Siembra", "Vicia villosa (cultivo de servicio)", 25, "kg/ha", "Sembradora", "Cobertura"),
        (date(2026, 7, 30), "La Loma", "Fertilización", "Urea", 150, "kg/ha", "Fertilizadora al voleo", "Macollaje"),
        (date(2026, 9, 15), "El Bajo", "Pulverización", "Glifosato 66%", 2.5, "l/ha", "Autopropulsada", "Secado de la vicia"),
        (date(2026, 9, 22), "El Bajo", "Fertilización", "Fosfato monoamónico (MAP)", 100, "kg/ha", "Sembradora", None),
        (date(2026, 9, 22), "El Bajo", "Siembra", "Maíz DK 72-70 VT3P", 78000, "otra", "Sembradora 16 surcos a 52 cm", None),
        (date(2026, 10, 15), "El Bajo", "Fertilización", "UAN", 150, "l/ha", "Autopropulsada con chorreadores", "V6"),
        (date(2026, 12, 2), "La Loma", "Cosecha", "Trigo", 4.1, "t/ha", "Cosechadora", None),
        (date(2026, 12, 6), "La Loma", "Siembra", "Soja DM 40R16 (segunda)", 75, "kg/ha", "Sembradora 35 cuerpos", "Soja de segunda"),
    ]
    for fila in filas:
        hoja.append(list(fila))
        hoja.cell(hoja.max_row, 1).number_format = "DD/MM/YYYY"
    _ancho(hoja, 20)
    libro.save(CARPETA / "4_labores_2025-26.xlsx")


def humedad() -> None:
    azar = random.Random(7)
    libro = Workbook()
    hoja = libro.active
    hoja.title = "Humedad"
    hoja.append(["Monitoreo de humedad con barreno - perfil 0 a 100 cm"])
    hoja.append([])
    _encabezado(hoja, ["Fecha", "Lote", "Profundidad", "Humedad (%)", "Agua útil (mm)", "Método", "Observaciones"])
    # Agua útil de base por mes: se recarga en otoño y cae con el cultivo en pleno verano.
    base = {1: 70, 2: 85, 3: 110, 4: 130, 5: 135, 6: 130, 7: 120, 8: 110, 9: 100, 10: 95, 11: 90, 12: 75}
    fecha = date(2025, 8, 1)
    while fecha <= date(2026, 12, 1):
        for lote, ajuste in (("La Loma", 0), ("El Bajo", 18)):
            agua = round(base[fecha.month] + ajuste + azar.uniform(-12, 12))
            hum = round(14 + agua / 9 + azar.uniform(-1, 1), 1)
            hoja.append([fecha.strftime("%d/%m/%Y"), lote, "0-100", str(hum).replace(".", ","), agua, "Barreno", None])
        fecha = (fecha.replace(day=28) + timedelta(days=5)).replace(day=1)
    _ancho(hoja)
    libro.save(CARPETA / "5_humedad_suelo.xlsx")


def monitoreos() -> None:
    libro = Workbook()
    hoja = libro.active
    hoja.title = "Monitoreo de plagas"
    _encabezado(hoja, ["Fecha", "Lote", "Cultivo", "Estado del cultivo", "Plaga o enfermedad", "Nivel", "Observaciones"])
    filas = [
        ("12/12/2025", "La Loma", "Soja", "V4", "Isoca medidora", "2 por metro", "Bajo umbral"),
        ("08/01/2026", "La Loma", "Soja", "R2", "Chinche verde", "0,5 por metro", "Seguir mirando"),
        ("18/01/2026", "La Loma", "Soja", "R3", "Chinche verde", "1,2 por metro", "Supera umbral: aplicar"),
        ("18/01/2026", "La Loma", "Soja", "R3", "Mancha marrón", "Tercio inferior", "Aplicar fungicida con el insecticida"),
        ("20/11/2025", "El Bajo", "Maíz", "V8", "Cogollero", "25% plantas con daño", "Aplicar"),
        ("10/01/2026", "El Bajo", "Maíz", "R2", "Tizón", "Hojas inferiores", "Sin aplicación"),
        ("05/09/2026", "La Loma", "Trigo", "Encañazón", "Roya amarilla", "Focos aislados", "Revisar en 7 días"),
    ]
    for fila in filas:
        hoja.append(list(fila))
    _ancho(hoja, 20)
    libro.save(CARPETA / "6_monitoreo_plagas.xlsx")


def con_errores() -> None:
    """Junta, hoja por hoja, los problemas que suelen tener las planillas reales."""
    libro = Workbook()
    gastos = libro.active
    gastos.title = "Gastos sin moneda"
    _encabezado(gastos, ["Fecha", "Rubro", "Detalle", "Importe"])
    gastos.append(["15/03/2026", "Fertilizante", "Urea 2 toneladas", "1.200.000"])
    gastos.append(["31/04/2026", "Semilla", "Trigo", "850.000"])  # 31 de abril no existe
    gastos.append(["20/05/2026", "Combustible", "Gasoil", "450.000"])  # rubro que no conocemos: va a "otros"
    gastos.append(["22/05/2026", "Flete", "Flete fertilizante", "a confirmar"])  # monto que no es número
    gastos.append(["Total", None, None, "2.500.000"])  # fila de total: se ignora

    suelo = libro.create_sheet("Suelo con lote mal escrito")
    _encabezado(suelo, ["Lote", "Fecha", "Prof.", "pH", "MO (g/kg)", "Fósforo (ppm)"])
    suelo.append(["La Loma", "10/08/2026", "0-20", "6,2", 29, 12])  # materia orgánica en g/kg: pasa a %
    suelo.append(["Loma Norte", "10/08/2026", "0-20", "6,0", 31, 10])  # lote que no existe
    suelo.append(["El Bajo", "10/08/2026", "0-20", "15", 34, 16])  # pH imposible
    suelo.append(["El Bajo", "2026-08-10", "veinte", "6,1", 33, 15])  # profundidad ilegible

    lluvias = libro.create_sheet("Lluvias en fila")
    _encabezado(lluvias, ["Fecha", "Lluvia (mm)", "Observaciones"])
    lluvias.append(["03/11/2026", 25, None])
    lluvias.append(["03/11/2026", 25, "Repetida en la misma planilla"])
    lluvias.append(["12/11/2026", "-5", "Número negativo"])
    lluvias.append(["ayer", 10, "Fecha que no es fecha"])

    libro.save(CARPETA / "7_planilla_con_errores.xlsx")


if __name__ == "__main__":
    CARPETA.mkdir(exist_ok=True)
    analisis_suelo()
    lluvias()
    gastos()
    labores()
    humedad()
    monitoreos()
    con_errores()
    print("Planillas generadas en", CARPETA)
