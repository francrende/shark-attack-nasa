"""Plantillas .xlsx por tipo: encabezados reconocidos, una fila de ejemplo y una hoja de instrucciones."""

from __future__ import annotations

import io

from services.importador.sinonimos import CAMPOS, ETIQUETAS_TIPO, LOTE

# Columnas que van en la plantilla, en orden. Profundidad va en una sola columna ("0-20").
_COLUMNAS: dict[str, tuple[str, ...]] = {
    "analisis_suelo": (
        "lote", "fecha", "profundidad", "laboratorio", "p_ppm", "p_metodo", "n_nitratos_ppm",
        "materia_organica_pct", "ph", "k_ppm", "s_sulfatos_ppm", "zn_ppm", "cic_cmol_kg", "conductividad_ds_m", "notas",
    ),
    "mediciones_humedad": ("lote", "fecha", "profundidad", "humedad_pct", "tipo_humedad", "agua_util_mm", "metodo", "notas"),
    "lluvias": ("lote", "fecha", "mm", "fuente", "notas"),
    "gastos": ("lote", "fecha", "categoria", "descripcion", "monto", "moneda", "por_hectarea", "proveedor", "notas"),
    "labores": ("lote", "fecha", "tipo", "producto", "dosis", "unidad", "n_kg_ha", "p_kg_ha", "notas"),
    "registros": ("lote", "fecha", "tipo", "titulo", "notas"),
}


def nombre_archivo(tipo: str) -> str:
    return f"plantilla-{tipo.replace('_', '-')}.xlsx"


def generar_plantilla(tipo: str) -> bytes:
    from openpyxl import Workbook
    from openpyxl.styles import Font, PatternFill

    campos = {**CAMPOS[tipo], "lote": LOTE}
    libro = Workbook()
    datos = libro.active
    datos.title = "Datos"
    claves = _COLUMNAS[tipo]
    datos.append([campos[c].etiqueta for c in claves])
    ejemplo = []
    for c in claves:
        valor = campos[c].ejemplo
        ejemplo.append(None if valor == "" else valor)
    if tipo == "registros":
        datos.append([*ejemplo, None])
        datos.cell(row=1, column=len(claves) + 1, value="Chinches por metro")
        datos.cell(row=2, column=len(claves) + 1, value=2)
    else:
        datos.append(ejemplo)
    for celda in datos[1]:
        celda.font = Font(bold=True)
        celda.fill = PatternFill("solid", fgColor="E8F0E4")
    for columna in datos.columns:
        datos.column_dimensions[columna[0].column_letter].width = max(14, len(str(columna[0].value or "")) + 4)

    ayuda = libro.create_sheet("Instrucciones")
    ayuda.append([f"Plantilla de {ETIQUETAS_TIPO[tipo].lower()}"])
    ayuda["A1"].font = Font(bold=True, size=13)
    ayuda.append(["Reemplace la fila de ejemplo por sus datos. Puede agregar columnas propias: se guardan igual."])
    ayuda.append(["Si sube la planilla desde la ficha de un lote, la columna «Lote» no hace falta."])
    ayuda.append([])
    ayuda.append(["Columna", "Obligatoria", "Qué va"])
    for celda in ayuda[5]:
        celda.font = Font(bold=True)
    for c in claves:
        campo = campos[c]
        detalle = campo.ayuda
        if not detalle and campo.clase == "numero":
            detalle = "Número. Puede usar coma decimal."
        if not detalle and campo.clase == "fecha":
            detalle = "Día/mes/año."
        if campo.clase == "categoria" and not campo.ayuda:
            detalle = "Opciones: " + ", ".join(campo.categorias)
        ayuda.append([campo.etiqueta, "Sí" if campo.requerido else "No", detalle or "Texto libre."])
    if tipo == "lluvias":
        ayuda.append([])
        ayuda.append(["También se aceptan planillas con un mes por columna y un día (o un año) por fila."])
    ayuda.column_dimensions["A"].width = 34
    ayuda.column_dimensions["B"].width = 12
    ayuda.column_dimensions["C"].width = 90

    salida = io.BytesIO()
    libro.save(salida)
    return salida.getvalue()
