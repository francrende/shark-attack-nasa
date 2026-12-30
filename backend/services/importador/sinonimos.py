"""Sinónimos de encabezados y de valores, por tipo de dato y campo destino.

Son datos: para reconocer una variante nueva de encabezado alcanza con sumarla acá.
Los sinónimos se escriben en minúsculas y sin tildes; igual se normalizan al cargar.
"""

from __future__ import annotations

import re
import unicodedata
from dataclasses import dataclass, field
from typing import Any


def normalizar_texto(texto: Any) -> str:
    """Minúsculas, sin tildes y sin espacios de más."""
    s = unicodedata.normalize("NFKD", str(texto))
    s = "".join(c for c in s if not unicodedata.combining(c))
    return re.sub(r"\s+", " ", s.lower()).strip()


def normalizar_nombre(texto: Any) -> str:
    """Forma comparable de un encabezado o un sinónimo: sin puntos, guiones ni símbolos."""
    s = normalizar_texto(texto).replace(".", "")
    s = re.sub(r"[^a-z0-9]+", " ", s)
    return re.sub(r"\s+", " ", s).strip()


@dataclass(frozen=True)
class Campo:
    etiqueta: str
    # fecha | numero | texto | categoria | si_no | rango (profundidad "0-20")
    clase: str
    sinonimos: tuple[str, ...] = ()
    requerido: bool = False
    # Para las categorías: valor guardado -> sinónimos.
    categorias: dict[str, tuple[str, ...]] = field(default_factory=dict)
    # Unidad del encabezado -> factor para llevar el valor a la unidad del campo (solo conversiones exactas).
    conversiones: dict[str, float] = field(default_factory=dict)
    ejemplo: Any = None
    ayuda: str = ""


# --- Valores por categoría -------------------------------------------------

CATEGORIAS_GASTO: dict[str, tuple[str, ...]] = {
    "semilla": ("semilla", "semillas", "simiente"),
    "fertilizante": ("fertilizante", "fertilizantes", "fertilizacion", "abono", "nutricion"),
    "agroquimicos": (
        "agroquimicos", "agroquimico", "fitosanitarios", "fitosanitario", "herbicida", "herbicidas",
        "insecticida", "insecticidas", "fungicida", "fungicidas", "curasemilla", "defensivos",
    ),
    "labores": (
        "labores", "labor", "siembra", "pulverizacion", "laboreo", "contratista", "servicios",
        "servicio de siembra", "aplicacion", "fumigacion",
    ),
    "cosecha": ("cosecha", "trilla", "cosechadora"),
    "flete": ("flete", "fletes", "transporte", "acarreo"),
    "comercializacion": ("comercializacion", "comision", "comisiones", "acopio", "secada", "paritaria"),
    "arrendamiento": ("arrendamiento", "alquiler", "arriendo", "renta"),
    "seguro": ("seguro", "seguros", "seguro agricola", "granizo"),
    "estructura": ("estructura", "administracion", "gastos generales", "impuestos", "honorarios"),
    "otros": ("otros", "otro", "varios", "general"),
}

TIPOS_LABOR: dict[str, tuple[str, ...]] = {
    "siembra": ("siembra", "sembrado", "sembradora", "implantacion"),
    "fertilizacion": (
        "fertilizacion", "fertilizado", "fertilizante", "abonado", "refertilizacion", "fertilizacion base",
    ),
    "pulverizacion": (
        "pulverizacion", "aplicacion", "fumigacion", "barbecho quimico", "herbicida", "insecticida",
        "fungicida", "pulverizado",
    ),
    "labranza": ("labranza", "rastra", "disco", "rastreada", "cincel", "arado", "laboreo", "rolo"),
    "riego": ("riego", "regado"),
    "cosecha": ("cosecha", "trilla", "cosechado"),
    "otra": ("otra", "otro", "otros"),
}

UNIDADES_LABOR: dict[str, tuple[str, ...]] = {
    "kg_ha": ("kg ha", "kg", "kilos", "kg por ha", "kilos por ha", "kgha"),
    "l_ha": ("l ha", "lt ha", "lts ha", "litros", "l", "lt", "lts", "cc ha", "litros por ha", "lha"),
    "t_ha": ("t ha", "tn ha", "toneladas", "tha"),
    "mm": ("mm", "milimetros"),
    "otra": ("otra", "otro"),
}

MONEDAS: dict[str, tuple[str, ...]] = {
    "ARS": ("ars", "pesos", "peso", "ar", "ars$", "$"),
    "USD": ("usd", "us", "u s", "u d", "dolares", "dolar", "u$s", "us$", "u$d", "uss"),
}

METODOS_P: dict[str, tuple[str, ...]] = {
    "bray_1": ("bray", "bray 1", "bray i", "bray kurtz", "bray 1 kurtz"),
    "olsen": ("olsen",),
    "mehlich_3": ("mehlich", "mehlich 3", "mehlich iii"),
    "otro": ("otro",),
}

TIPOS_HUMEDAD: dict[str, tuple[str, ...]] = {
    "volumetrica": ("volumetrica", "vol", "v v", "volumen"),
    "gravimetrica": ("gravimetrica", "grav", "p p", "peso"),
}

SI_NO: dict[bool, tuple[str, ...]] = {
    True: ("si", "s", "x", "true", "verdadero", "1", "yes"),
    False: ("no", "n", "false", "falso", "0"),
}

# --- Campos comunes ---------------------------------------------------------

FECHA = Campo(
    "Fecha", "fecha", (
        "fecha", "fecha de muestreo", "fecha muestreo", "fecha de extraccion", "fecha extraccion",
        "fecha de toma", "fecha toma", "fecha de aplicacion", "fecha labor", "fecha de la labor",
        "fecha de pago", "fecha factura", "fecha de medicion", "fecha medicion", "dia", "date",
    ),
    requerido=True, ejemplo="15/08/2025", ayuda="Día, mes y año. Por ejemplo, 15/08/2025.",
)
NOTAS = Campo(
    "Observaciones", "texto",
    ("notas", "nota", "observaciones", "observacion", "obs", "comentarios", "comentario"),
    ejemplo="", ayuda="Texto libre.",
)
# Columna con el nombre del lote: sirve para repartir las filas entre los lotes del usuario.
LOTE = Campo(
    "Lote", "texto", ("lote", "campo", "potrero", "parcela", "cuadro", "nombre del lote", "lote campo"),
    ejemplo="La Loma", ayuda="Nombre del lote tal como está cargado en Ereia.",
)
# "0-20" en una sola columna: se reparte en profundidad desde y hasta.
PROFUNDIDAD = Campo(
    "Profundidad (cm)", "rango",
    ("profundidad", "prof", "estrato", "capa", "horizonte muestreado", "profundidad de muestreo"),
    ejemplo="0-20", ayuda="Desde y hasta en centímetros, por ejemplo 0-20.",
)
PROFUNDIDAD_DESDE = Campo(
    "Profundidad desde (cm)", "numero",
    ("profundidad desde", "prof desde", "desde", "desde cm", "profundidad inicial"),
    conversiones={"m": 100.0}, ejemplo=0,
)
PROFUNDIDAD_HASTA = Campo(
    "Profundidad hasta (cm)", "numero",
    ("profundidad hasta", "prof hasta", "hasta", "hasta cm", "profundidad final"),
    conversiones={"m": 100.0}, ejemplo=20,
)

_COMUNES: dict[str, Campo] = {"fecha": FECHA, "notas": NOTAS}
_PROFUNDIDADES: dict[str, Campo] = {
    "profundidad": PROFUNDIDAD,
    "profundidad_desde_cm": PROFUNDIDAD_DESDE,
    "profundidad_hasta_cm": PROFUNDIDAD_HASTA,
}

# Campos que no distinguen un tipo de otro: no suman al decidir de qué es la planilla.
CAMPOS_NEUTROS = frozenset({"fecha", "notas", "lote", "profundidad", "profundidad_desde_cm", "profundidad_hasta_cm"})

_PPM = {"ppm": 1.0, "mg/kg": 1.0, "mg kg": 1.0, "mgkg": 1.0}
_PCT_DESDE_G_KG = {"%": 1.0, "g/kg": 0.1, "gkg": 0.1, "g kg": 0.1}

# --- Campos por tipo ----------------------------------------------------------

CAMPOS: dict[str, dict[str, Campo]] = {
    "analisis_suelo": {
        **_COMUNES,
        **_PROFUNDIDADES,
        "laboratorio": Campo("Laboratorio", "texto", ("laboratorio", "lab"), ejemplo="Laboratorio de suelos"),
        "p_ppm": Campo(
            "Fósforo (ppm)", "numero",
            ("p", "fosforo", "p extractable", "fosforo extractable", "p disponible", "fosforo disponible",
             "p bray", "fosforo bray", "p bray 1", "p olsen", "fosforo olsen", "pe"),
            conversiones=_PPM, ejemplo=12.5,
        ),
        "p_metodo": Campo(
            "Método del fósforo", "categoria", ("metodo p", "metodo fosforo", "metodo de fosforo", "metodo"),
            categorias=METODOS_P, ejemplo="Bray 1",
        ),
        "n_nitratos_ppm": Campo(
            "Nitratos (ppm de N)", "numero",
            ("n nitratos", "nitratos", "n no3", "nno3", "no3", "n de nitratos", "nitrogeno de nitratos",
             "n nitrato", "nitrogeno nitratos", "nitrato"),
            conversiones=_PPM, ejemplo=18,
        ),
        "materia_organica_pct": Campo(
            "Materia orgánica (%)", "numero", ("mo", "materia organica", "mat organica", "m org"),
            conversiones=_PCT_DESDE_G_KG, ejemplo=3.1,
        ),
        "carbono_organico_pct": Campo(
            "Carbono orgánico (%)", "numero",
            ("co", "carbono organico", "c organico", "carbono", "cot", "carbono organico total"),
            conversiones=_PCT_DESDE_G_KG, ejemplo=1.8,
        ),
        "ph": Campo("pH", "numero", ("ph", "ph actual", "ph agua", "ph en agua", "ph 1 2 5", "reaccion"), ejemplo=6.2),
        "k_ppm": Campo(
            "Potasio (ppm)", "numero", ("k", "potasio", "k intercambiable", "potasio intercambiable"),
            conversiones=_PPM, ejemplo=650,
        ),
        "s_sulfatos_ppm": Campo(
            "Azufre de sulfatos (ppm)", "numero",
            ("s", "azufre", "s sulfatos", "sulfatos", "s so4", "sso4", "azufre de sulfatos", "s de sulfatos"),
            conversiones=_PPM, ejemplo=8,
        ),
        "zn_ppm": Campo("Zinc (ppm)", "numero", ("zn", "zinc", "cinc"), conversiones=_PPM, ejemplo=0.9),
        "cic_cmol_kg": Campo(
            "Capacidad de intercambio (cmol/kg)", "numero",
            ("cic", "capacidad de intercambio cationico", "capacidad de intercambio"),
            ejemplo=18,
        ),
        "conductividad_ds_m": Campo(
            "Conductividad (dS/m)", "numero",
            ("ce", "conductividad", "conductividad electrica", "salinidad"),
            conversiones={"ds/m": 1.0, "ms/cm": 1.0, "dsm": 1.0, "mmhos/cm": 1.0}, ejemplo=0.4,
        ),
    },
    "mediciones_humedad": {
        **_COMUNES,
        **_PROFUNDIDADES,
        "humedad_pct": Campo(
            "Humedad (%)", "numero",
            ("humedad", "hum", "contenido de agua", "humedad del suelo", "humedad suelo", "humedad gravimetrica",
             "humedad volumetrica", "contenido hidrico"),
            ejemplo=24,
        ),
        "tipo_humedad": Campo(
            "Tipo de humedad", "categoria", ("tipo de humedad", "tipo humedad", "base"),
            categorias=TIPOS_HUMEDAD, ejemplo="Volumétrica",
        ),
        "agua_util_mm": Campo(
            "Agua útil (mm)", "numero",
            ("agua util", "au", "agua disponible", "lamina de agua util", "agua util total", "lamina",
             "agua util disponible", "aut"),
            ejemplo=110,
        ),
        "metodo": Campo("Método", "texto", ("metodo", "metodo de medicion", "instrumento", "sensor"), ejemplo="Barreno"),
    },
    "lluvias": {
        **_COMUNES,
        "mm": Campo(
            "Lluvia (mm)", "numero",
            ("lluvia", "lluvias", "precipitacion", "precipitaciones", "pp", "mm", "milimetros", "lluvia caida",
             "agua caida", "pluviometro mm"),
            requerido=True, ejemplo=32,
        ),
        "fuente": Campo(
            "Medición", "texto", ("medicion", "periodo", "fuente", "pluviometro", "estacion", "origen"),
            ejemplo="Por día",
            ayuda="Por día, semanal (total de los 7 días que terminan en la fecha) o mensual (total del mes de la "
                  "fecha). Si no se indica, se toma como la lluvia de ese día.",
        ),
    },
    "gastos": {
        **_COMUNES,
        "categoria": Campo(
            "Categoría", "categoria", ("categoria", "rubro", "tipo de gasto", "tipo gasto", "clase"),
            requerido=True, categorias=CATEGORIAS_GASTO, ejemplo="Semilla",
            ayuda="Semilla, fertilizante, agroquímicos, labores, cosecha, flete, comercialización, "
                  "arrendamiento, seguro, estructura u otros.",
        ),
        "descripcion": Campo(
            "Descripción", "texto", ("descripcion", "detalle", "concepto", "item", "producto", "insumo"),
            ejemplo="Semilla de soja",
        ),
        "monto": Campo(
            "Monto", "numero",
            ("monto", "importe", "total", "costo", "valor", "gasto", "precio", "importe total", "monto total",
             "costo total"),
            requerido=True, ejemplo=85,
        ),
        "moneda": Campo(
            "Moneda", "categoria", ("moneda", "divisa"), requerido=True, categorias=MONEDAS, ejemplo="USD",
            ayuda="Pesos (ARS) o dólares (USD).",
        ),
        "por_hectarea": Campo(
            "¿Es por hectárea?", "si_no", ("por hectarea", "por ha", "es por ha", "por hectarea si no"),
            categorias={"si": SI_NO[True], "no": SI_NO[False]}, ejemplo="Sí",
            ayuda="Sí si el monto es por hectárea; No si es el total del lote.",
        ),
        "proveedor": Campo(
            "Proveedor", "texto", ("proveedor", "comercio", "empresa", "contratista", "razon social", "vendedor"),
            ejemplo="Agronomía del pueblo",
        ),
    },
    "labores": {
        **_COMUNES,
        "tipo": Campo(
            "Labor", "categoria",
            ("labor", "tipo de labor", "tipo labor", "tarea", "actividad", "operacion", "tipo"),
            requerido=True, categorias=TIPOS_LABOR, ejemplo="Fertilización",
            ayuda="Siembra, fertilización, pulverización, labranza, riego, cosecha u otra.",
        ),
        "producto": Campo(
            "Producto", "texto",
            ("producto", "insumo", "fertilizante", "principio activo", "formulado", "hibrido", "variedad"),
            ejemplo="Urea",
        ),
        "dosis": Campo(
            "Dosis", "numero", ("dosis", "dosis ha", "cantidad", "cantidad por ha", "dosis por ha", "kg ha", "l ha"),
            ejemplo=120,
        ),
        "unidad": Campo(
            "Unidad", "categoria", ("unidad", "unidad de dosis", "unid", "um"), categorias=UNIDADES_LABOR,
            ejemplo="kg/ha",
        ),
        "n_kg_ha": Campo(
            "Nitrógeno aplicado (kg/ha)", "numero",
            ("n", "nitrogeno", "n aplicado", "nitrogeno aplicado", "kg n", "unidades de n", "n kg ha"),
            ejemplo="",
        ),
        "p_kg_ha": Campo(
            "Fósforo aplicado (kg/ha)", "numero",
            ("p", "fosforo", "p aplicado", "fosforo aplicado", "kg p", "unidades de p", "p kg ha"),
            ejemplo="",
        ),
        "k_kg_ha": Campo("Potasio aplicado (kg/ha)", "numero", ("k", "potasio", "k aplicado", "kg k"), ejemplo=""),
        "s_kg_ha": Campo("Azufre aplicado (kg/ha)", "numero", ("s", "azufre", "s aplicado", "kg s"), ejemplo=""),
    },
    "registros": {
        **_COMUNES,
        "tipo": Campo(
            "Tipo de registro", "texto", ("tipo", "tipo de registro", "categoria"), requerido=True,
            ejemplo="Monitoreo de plagas", ayuda="Qué se registró. Si no hay columna, se usa el nombre de la hoja.",
        ),
        "titulo": Campo("Título", "texto", ("titulo", "asunto", "nombre"), ejemplo="Monitoreo R3"),
    },
}

ETIQUETAS_TIPO: dict[str, str] = {
    "analisis_suelo": "Análisis de suelo",
    "mediciones_humedad": "Humedad del suelo",
    "lluvias": "Lluvias",
    "gastos": "Gastos",
    "labores": "Labores y fertilización",
    "registros": "Otros registros",
}

TIPOS = tuple(ETIQUETAS_TIPO)

# Campo extra que solo existe en las planillas de lluvia con un mes por columna.
ANIO = Campo(
    "Año", "numero", ("anio", "ano", "year", "campana"), requerido=True, ejemplo=2025,
    ayuda="Año de la planilla, si no figura en el nombre de la hoja ni en el título.",
)

MESES: dict[str, int] = {
    "ene": 1, "enero": 1, "jan": 1,
    "feb": 2, "febrero": 2,
    "mar": 3, "marzo": 3,
    "abr": 4, "abril": 4, "apr": 4,
    "may": 5, "mayo": 5,
    "jun": 6, "junio": 6,
    "jul": 7, "julio": 7,
    "ago": 8, "agosto": 8, "aug": 8,
    "sep": 9, "sept": 9, "set": 9, "septiembre": 9, "setiembre": 9,
    "oct": 10, "octubre": 10,
    "nov": 11, "noviembre": 11,
    "dic": 12, "diciembre": 12, "dec": 12,
}

NOMBRES_MES = (
    "enero", "febrero", "marzo", "abril", "mayo", "junio",
    "julio", "agosto", "septiembre", "octubre", "noviembre", "diciembre",
)

# Filas de totales que no son datos.
FILAS_DE_TOTAL = frozenset({"total", "totales", "suma", "promedio", "media", "acumulado", "total general", "subtotal"})


def campos_de(tipo: str) -> dict[str, Campo]:
    """Campos destino de un tipo, más la columna de lote."""
    return {**CAMPOS[tipo], "lote": LOTE}


def buscar_categoria(valor: Any, categorias: dict[Any, tuple[str, ...]]) -> Any | None:
    """Valor guardado que corresponde a ``valor`` según los sinónimos, o None."""
    nombre = normalizar_nombre(valor)
    crudo = normalizar_texto(valor).replace(" ", "")
    if not nombre and not crudo:
        return None
    for destino, sinonimos in categorias.items():
        for sinonimo in (str(destino), *sinonimos):
            if nombre == normalizar_nombre(sinonimo) or crudo == normalizar_texto(sinonimo).replace(" ", ""):
                return destino
    # Coincidencia por palabra: "Fertilizante MAP" -> fertilizante.
    palabras = f" {nombre} "
    for destino, sinonimos in categorias.items():
        for sinonimo in sinonimos:
            sin = normalizar_nombre(sinonimo)
            if len(sin) >= 4 and f" {sin} " in palabras:
                return destino
    return None
