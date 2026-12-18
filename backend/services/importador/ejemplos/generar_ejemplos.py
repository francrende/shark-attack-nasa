"""Genera las planillas de ejemplo que usan los tests del importador.

Imitan formatos reales y anonimizados: títulos arriba del encabezado, unidades en el encabezado,
coma decimal, fechas día/mes/año y columnas que no son nuestras. Uso: ``python generar_ejemplos.py``.
"""

from __future__ import annotations

from datetime import datetime
from pathlib import Path

from openpyxl import Workbook

CARPETA = Path(__file__).parent


def laboratorio() -> None:
    libro = Workbook()
    hoja = libro.active
    hoja.title = "Informe"
    hoja.append(["Laboratorio de Suelos Ejemplo"])
    hoja.append(["Informe de análisis de suelo", None, None, "Cliente: Productor Ejemplo"])
    hoja.append([])
    hoja.append([
        "Lote", "N° muestra", "Fecha de muestreo", "Profundidad (cm)", "pH", "MO (%)", "P Bray I (ppm)",
        "N-Nitratos (ppm)", "S-Sulfatos (ppm)", "Zn (ppm)", "CE (dS/m)", "Textura",
    ])
    hoja.append(["La Loma", "M-101", datetime(2025, 8, 12), "0-20", 6.1, 3.2, 14.5, 18, 7.5, 0.9, 0.35, "Franco limoso"])
    hoja.append(["La Loma", "M-102", datetime(2025, 8, 12), "20-40", 6.4, 1.9, 6.0, 9, 5.1, 0.5, 0.31, "Franco limoso"])
    hoja.append(["El Bajo", "M-103", "13/08/2025", "0-20", "5,9", "4,1", "12,5", "22", "8,2", "1,1", "0,42", "Franco"])
    hoja.append(["El Bajo", "M-104", "31/02/2025", "20-40", 6.0, 2.4, 5.5, 11, 6.0, 0.6, 0.38, "Franco"])
    libro.save(CARPETA / "laboratorio_suelo.xlsx")


def lluvias() -> None:
    libro = Workbook()
    diaria = libro.active
    diaria.title = "2024"
    diaria.append(["Registro de lluvias - Establecimiento Ejemplo"])
    diaria.append(["Día", "Ene", "Feb", "Mar", "Abr", "May", "Jun", "Jul", "Ago", "Sep", "Oct", "Nov", "Dic"])
    valores = {(3, 1): 25, (15, 1): 12.5, (2, 2): 40, (30, 2): 8, (10, 3): 18, (22, 4): 5, (5, 10): 33, (28, 11): 51, (31, 12): 14}
    for dia in range(1, 32):
        fila = [dia] + [valores.get((dia, mes)) for mes in range(1, 13)]
        diaria.append(fila)
    diaria.append(["Total"] + [sum(v for (d, m), v in valores.items() if m == mes) for mes in range(1, 13)])

    mensual = libro.create_sheet("Resumen")
    mensual.append(["Año", "Enero", "Febrero", "Marzo", "Abril", "Mayo", "Junio", "Julio", "Agosto",
                    "Septiembre", "Octubre", "Noviembre", "Diciembre", "Total"])
    mensual.append([2022, 110, 95, 130, 60, 25, 12, 8, 15, 40, 85, 120, 140, 840])
    mensual.append([2023, 45, 30, 80, 70, 20, 10, 5, 18, 55, 110, 160, 125, 728])
    mensual.append(["Promedio", 77.5, 62.5, 105, 65, 22.5, 11, 6.5, 16.5, 47.5, 97.5, 140, 132.5, 784])
    libro.save(CARPETA / "lluvias_por_mes.xlsx")


def gastos() -> None:
    lineas = [
        "Fecha;Rubro;Concepto;Proveedor;Importe (US$/ha);Observaciones;Comprobante",
        "15/10/2024;Semillas;Soja grupo 4 tratada;Semillería Ejemplo;85,50;;FC-0001",
        "20/10/2024;Fertilizantes;Superfosfato simple;Agronomía Ejemplo;62,00;Base;FC-0002",
        "02/11/2024;Contratista;Siembra directa;Servicios Ejemplo;45,00;;FC-0003",
        "15/12/2024;Herbicidas;Glifosato + 2,4D;Agronomía Ejemplo;18,75;Barbecho;FC-0004",
        "10/04/2025;Cosecha;Trilla;Servicios Ejemplo;1.250,00;Revisar: total y no por ha;FC-0005",
        "12/04/2025;Varios de campo;Combustible;Estación Ejemplo;12,30;;FC-0006",
        "15/04/2025;Flete;Flete a puerto;Transporte Ejemplo;abc;;FC-0007",
    ]
    (CARPETA / "gastos.csv").write_bytes(("\r\n".join(lineas) + "\r\n").encode("cp1252"))


def labores() -> None:
    libro = Workbook()
    hoja = libro.active
    hoja.title = "Labores 24-25"
    hoja.append(["Fecha", "Lote", "Labor", "Producto", "Dosis", "Unidad", "Maquinaria", "Observaciones"])
    hoja.append([datetime(2024, 9, 20), "La Loma", "Barbecho químico", "Glifosato 66%", 2, "l/ha", "Autopropulsada", None])
    hoja.append([datetime(2024, 10, 25), "La Loma", "Fertilización", "Superfosfato simple", 100, "kg/ha", "Fertilizadora", "Al voleo"])
    hoja.append([datetime(2024, 11, 2), "La Loma", "Siembra", "Soja DM 46", 70, "kg/ha", "Sembradora 52 cuerpos", None])
    hoja.append([datetime(2024, 11, 5), "Lote Sur", "Siembra", "Maíz", 80000, "otra", None, "Lote que no existe"])
    libro.save(CARPETA / "labores.xlsx")


def humedad() -> None:
    libro = Workbook()
    hoja = libro.active
    hoja.title = "Humedad"
    hoja.append(["Fecha", "Profundidad", "Humedad (%)", "Agua útil (mm)", "Método"])
    hoja.append(["01/09/2025", "0 a 100", "24,5", 110, "Barreno"])
    hoja.append(["01/10/2025", "0 a 100", "21,0", 92, "Barreno"])
    libro.save(CARPETA / "humedad.xlsx")


if __name__ == "__main__":
    laboratorio()
    lluvias()
    gastos()
    labores()
    humedad()
    print("Ejemplos generados en", CARPETA)
