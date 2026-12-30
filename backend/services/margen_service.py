"""Margen bruto por cultivo, en dólares por hectárea.

    margen = rinde × (precio − comercialización por tonelada) − gastos directos

El rinde es el del departamento (``ml/rinde.py``) y los costos son los de su región en el informe de
la Secretaría de Agricultura (``providers/data/costos_regionales.json``). La comercialización y
cosecha se toma fija por tonelada: dentro de una región el informe la mantiene casi constante aunque
cambie el rinde.

Funciones puras, sin red: el precio llega como parámetro. No incluye alquiler, gastos de estructura
ni impuestos.
"""

from __future__ import annotations

import json
from dataclasses import dataclass
from functools import lru_cache
from pathlib import Path
from typing import Any, Mapping

from ml.rinde import tendencias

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


def costos_de(cultivo: str, departamento: str | None) -> CostosCultivo | str:
    """Costos del cultivo en la región del departamento, o el motivo por el que no hay."""
    if cultivo in CULTIVOS_DE_COBERTURA:
        return MOTIVO_COBERTURA
    nombre_informe = tendencias()["cultivo_modelo_a_magyp"].get(cultivo)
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
