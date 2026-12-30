"""Margen bruto por cultivo, en dólares por hectárea.

    margen = rinde × (precio − comercialización por tonelada) − gastos directos

El rinde es el del departamento (``ml/rinde.py``) y los costos son los de su región en el informe de
la Secretaría de Agricultura (``providers/data/costos_regionales.json``). La comercialización y
cosecha se toma fija por tonelada: dentro de una región el informe la mantiene casi constante aunque
cambie el rinde.

Se calcula con dos precios: el de cosecha y el de hoy. El de cosecha sale del mismo informe y solo vale
si corresponde a la cosecha de la campaña que se planifica.

Funciones puras, sin red: los precios de hoy llegan como parámetro. El margen no incluye alquiler,
gastos de estructura ni impuestos; para el alquiler se devuelven los datos y la cuenta la hace el
frontend, porque el productor puede cambiar los quintales.
"""

from __future__ import annotations

import calendar
import json
from dataclasses import dataclass
from datetime import date
from functools import lru_cache
from pathlib import Path
from typing import Any, Mapping

from ml.rinde import tendencias
from providers.precios_granos import PrecioGrano, grano_de

DATA = Path(__file__).resolve().parents[1] / "providers" / "data"
COSTOS_JSON = DATA / "costos_regionales.json"
REGIONES_JSON = DATA / "departamento_a_region_costos.json"

REDONDEO_USD = 5.0
DESVIO_RINDE_AVISO = 0.30
ESCENARIOS = ("anio_malo", "esperado", "anio_bueno")
CULTIVOS_DE_COBERTURA = frozenset({"vicia_cobertura", "avena_cobertura"})
CULTIVOS_COSTO_COMPARTIDO = frozenset({"maiz_temprano", "maiz_tardio"})

MOTIVO_COBERTURA = "Es un cultivo de cobertura: no se cosecha para vender."
MOTIVO_SIN_COSTOS = "No hay costos de referencia para este cultivo."
MOTIVO_SIN_COSTOS_ZONA = "No hay costos de referencia para este cultivo en la zona."
MOTIVO_FUERA_DE_ZONA = "El lote está fuera de la zona con costos de referencia."
MOTIVO_SIN_PRECIO = "Todavía no hay un precio de referencia para este cultivo."
MOTIVO_SIN_RINDE = "No hay un rinde de referencia para este cultivo en la zona."
AVISO_MAIZ = "Se usa el mismo costo para maíz temprano y tardío."
AVISO_RINDE = "El rinde de la zona es muy distinto al que se usó para calcular los costos."


@dataclass(frozen=True)
class CostosCultivo:
    region: str
    region_nombre: str
    edicion: str
    rinde_t_ha: float
    comercializacion_usd_t: float
    gastos_directos_usd_ha: float
    alquiler_qq_soja_ha: float  # de la región, por el año completo
    alquiler_proporcion: float  # parte del alquiler anual que paga este cultivo


@lru_cache(maxsize=1)
def cargar_costos() -> dict[str, Any]:
    return json.loads(COSTOS_JSON.read_text(encoding="utf-8"))


@lru_cache(maxsize=1)
def cargar_regiones() -> dict[str, str]:
    return json.loads(REGIONES_JSON.read_text(encoding="utf-8"))["departamentos"]


def nombre_en_informe(cultivo: str) -> str | None:
    """Nombre del cultivo en MAGyP, el mismo que usa el informe. Los dos maíces son ``maiz``."""
    return tendencias()["cultivo_modelo_a_magyp"].get(cultivo)


def costos_de(cultivo: str, departamento: str | None) -> CostosCultivo | str:
    """Costos del cultivo en la región del departamento, o el motivo por el que no hay."""
    if cultivo in CULTIVOS_DE_COBERTURA:
        return MOTIVO_COBERTURA
    nombre_informe = nombre_en_informe(cultivo)
    if nombre_informe is None:
        return MOTIVO_SIN_COSTOS
    region = cargar_regiones().get(departamento or "")
    if region is None:
        return MOTIVO_FUERA_DE_ZONA
    datos = cargar_costos()
    datos_region = datos["regiones"][region]
    fila = datos_region["cultivos"].get(nombre_informe)
    if fila is None:
        return MOTIVO_SIN_COSTOS_ZONA
    return CostosCultivo(
        region=region,
        region_nombre=datos_region["nombre"],
        edicion=datos["edicion"],
        rinde_t_ha=fila["rinde_t_ha"],
        comercializacion_usd_t=fila["comercializacion_usd_ha"] / fila["rinde_t_ha"],
        gastos_directos_usd_ha=fila["gastos_directos_usd_ha"],
        alquiler_qq_soja_ha=datos_region["alquiler_qq_soja_ha"],
        alquiler_proporcion=fila["alquiler_proporcion"],
    )


def margen_bruto_usd_ha(rinde_kg_ha: float, precio_usd_t: float, costos: CostosCultivo) -> float:
    """Margen sin redondear. Puede ser negativo."""
    rinde_t = rinde_kg_ha / 1000.0
    return rinde_t * (precio_usd_t - costos.comercializacion_usd_t) - costos.gastos_directos_usd_ha


def margen_por_escenario(
    rinde: Mapping[str, float | None], precio_usd_t: float, costos: CostosCultivo
) -> dict[str, float | None]:
    """Margen en año malo, esperado y bueno, redondeado a 5 USD/ha. ``None`` donde no hay rinde."""

    def calcular(kg: float | None) -> float | None:
        if kg is None:
            return None
        # `+ 0.0` evita devolver -0.0.
        return round(margen_bruto_usd_ha(kg, precio_usd_t, costos) / REDONDEO_USD) * REDONDEO_USD + 0.0

    return {e: calcular(rinde.get(e)) for e in ESCENARIOS}


def advertencias(cultivo: str, rinde_esperado_kg_ha: float | None, costos: CostosCultivo) -> list[str]:
    avisos = []
    if cultivo in CULTIVOS_COSTO_COMPARTIDO:
        avisos.append(AVISO_MAIZ)
    if rinde_esperado_kg_ha is not None:
        desvio = rinde_esperado_kg_ha / 1000.0 / costos.rinde_t_ha - 1.0
        if abs(desvio) > DESVIO_RINDE_AVISO:
            avisos.append(AVISO_RINDE)
    return avisos


# --- Precios y respuesta de la API --------------------------------------------------------------


def anio_de_cosecha(campana: str, hoy: date) -> int:
    """Año en que se cosecha la campaña que se planifica en ``hoy``.

    La de invierno termina en diciembre y enero: se toma enero, como en el informe. La de verano se
    cosecha entre febrero y mayo; en enero y febrero todavía se planifica la de ese mismo año.
    """
    if campana == "invierno":
        return hoy.year + 1
    return hoy.year + 1 if hoy.month > 6 else hoy.year


def precio_a_cosecha(nombre_informe: str, campana: str, hoy: date) -> dict[str, Any] | None:
    """Precio a cosecha del informe, solo si es de la campaña que se planifica."""
    datos = cargar_costos()
    precio = datos["precios_cosecha"].get(nombre_informe)
    if precio is None or int(precio["entrega"][:4]) != anio_de_cosecha(campana, hoy):
        return None
    anio, mes = map(int, datos["edicion"].split("-"))
    return {
        "usd_t": precio["usd_t"],
        "fecha": date(anio, mes, calendar.monthrange(anio, mes)[1]),  # el informe usa la última semana del mes
        "fuente": "informe",
        "puerto": None,
        "entrega": precio["entrega"],
    }


def precio_actual(precio: PrecioGrano) -> dict[str, Any]:
    return {"usd_t": precio.usd_t, "fecha": precio.fecha, "fuente": "sio", "puerto": precio.puerto, "entrega": None}


def precio_hoy_de_cultivo(cultivo: str, precios_hoy: Mapping[str, PrecioGrano]) -> dict[str, Any] | None:
    nombre_informe = nombre_en_informe(cultivo)
    precio = precios_hoy.get(grano_de(nombre_informe)) if nombre_informe else None
    return precio_actual(precio) if precio else None


def margen_de_cultivo(
    cultivo: str,
    departamento: str | None,
    rinde: Mapping[str, Any] | None,
    campana: str,
    hoy: date,
    precios_hoy: Mapping[str, PrecioGrano],
) -> dict[str, Any]:
    """``MargenOut`` de un cultivo. Sin margen, solo trae ``motivo_sin_dato``."""
    costos = costos_de(cultivo, departamento)
    if isinstance(costos, str):
        return {"motivo_sin_dato": costos}
    if not rinde or rinde.get("esperado") is None:
        return {"motivo_sin_dato": (rinde or {}).get("motivo_sin_dato") or MOTIVO_SIN_RINDE}

    nombre_informe = nombre_en_informe(cultivo)
    assert nombre_informe is not None  # ya lo controló `costos_de`
    soja_hoy = precios_hoy.get("soja")
    soja_cosecha = precio_a_cosecha("soja_primera", campana, hoy)

    def con_precio(precio: dict[str, Any] | None, soja_usd_t: float | None) -> dict[str, Any] | None:
        if precio is None:
            return None
        margen = margen_por_escenario(rinde, precio["usd_t"], costos)
        return {"precio": precio, "precio_soja_usd_t": soja_usd_t} | {f"{e}_usd_ha": v for e, v in margen.items()}

    soja_hoy_usd_t = soja_hoy.usd_t if soja_hoy else None
    a_cosecha = con_precio(
        precio_a_cosecha(nombre_informe, campana, hoy), soja_cosecha["usd_t"] if soja_cosecha else soja_hoy_usd_t
    )
    actual = con_precio(precio_hoy_de_cultivo(cultivo, precios_hoy), soja_hoy_usd_t)
    return {
        "a_cosecha": a_cosecha,
        "hoy": actual,
        "alquiler_referencia_qq_soja_ha": costos.alquiler_qq_soja_ha,
        "alquiler_proporcion": costos.alquiler_proporcion,
        "comercializacion_usd_t": round(costos.comercializacion_usd_t, 1),
        "gastos_directos_usd_ha": costos.gastos_directos_usd_ha,
        "costos_region": costos.region_nombre,
        "costos_edicion": costos.edicion,
        "motivo_sin_dato": None if a_cosecha or actual else MOTIVO_SIN_PRECIO,
        "advertencias": advertencias(cultivo, rinde["esperado"], costos),
    }


def precio_para_comparar(ranking: list[dict[str, Any]]) -> str | None:
    """Con qué precio se comparan los cultivos: el mismo tipo para todos.

    A cosecha, salvo que a alguno de los que se pueden sembrar le falte; en ese caso, el de hoy.
    """
    margenes = [
        i["margen"] for i in ranking
        if not i.get("motivo_no_sembrable") and i["margen"].get("motivo_sin_dato") is None
    ]
    if not margenes:
        return None
    if all(m["a_cosecha"] for m in margenes) or not any(m["hoy"] for m in margenes):
        return "a_cosecha"
    return "hoy"


def agregar_margen(
    respuesta: dict[str, Any], campana: str, hoy: date, precios_hoy: Mapping[str, PrecioGrano]
) -> None:
    """Suma el margen a cada cultivo del ranking, sin cambiar su puntaje ni su orden."""
    departamento = (respuesta.get("departamento_referencia") or {}).get("codigo")
    for item in respuesta["ranking_cultivos"]:
        item["margen"] = margen_de_cultivo(
            item["cultivo"], departamento, item.get("rinde_kg_ha"), campana, hoy, precios_hoy
        )
    respuesta["precio_para_comparar"] = precio_para_comparar(respuesta["ranking_cultivos"])
