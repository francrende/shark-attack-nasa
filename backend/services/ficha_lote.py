"""Ficha del lote: junta todos los datos cargados y arma los resúmenes (funciones puras)."""

from __future__ import annotations

from collections import Counter, defaultdict
from datetime import date, timedelta
from typing import Any, Iterable, Mapping

from ml.nutrientes import calcular_balance
from services.periodo_lluvia import lluvia_por_dia

Fila = Mapping[str, Any]

ULTIMOS = 10
ULTIMAS_LABORES = 20
DIAS_LLUVIA_RECIENTE = 30
MESES_LLUVIA = 12


def _fecha(valor: Any) -> date | None:
    if valor is None or valor == "":
        return None
    if isinstance(valor, date):
        return valor
    return date.fromisoformat(str(valor)[:10])


def _ordenar_desc(filas: Iterable[Fila], clave: str = "fecha") -> list[Fila]:
    return sorted(filas, key=lambda f: str(f.get(clave) or ""), reverse=True)


def campana_en_curso(campanas: Iterable[Fila]) -> Fila | None:
    """La campaña sin cosecha con la siembra más reciente."""
    abiertas = [c for c in campanas if not c.get("fecha_fin")]
    return _ordenar_desc(abiertas, "fecha_inicio")[0] if abiertas else None


def resumir_lluvias(lluvias: Iterable[Fila], hoy: date, inicio_campana: date | None) -> dict[str, Any]:
    """Lluvia de los últimos 30 días, de la campaña en curso y por mes (últimos 12 meses).

    Sin registros en un período devuelve ``None`` y no 0: no es lo mismo no medir que no llover.
    Los totales por semana o por mes se reparten entre sus días para ubicarlos en cada período.
    """
    lluvias = _ordenar_desc(lluvias)
    desde_reciente = hoy - timedelta(days=DIAS_LLUVIA_RECIENTE)
    por_dia = lluvia_por_dia(lluvias, hoy)
    recientes = [mm for dia, mm in por_dia.items() if dia > desde_reciente]
    de_campana = [mm for dia, mm in por_dia.items() if dia >= inicio_campana] if inicio_campana else []
    # Los 12 meses que terminan en el mes actual (incluido).
    anio, mes = divmod(hoy.year * 12 + hoy.month - 1 - (MESES_LLUVIA - 1), 12)
    primer_mes = date(anio, mes + 1, 1)
    por_mes: dict[str, float] = defaultdict(float)
    for dia, mm in por_dia.items():
        if dia >= primer_mes:
            por_mes[dia.strftime("%Y-%m")] += mm
    return {
        "mm_ultimos_30_dias": round(sum(recientes), 1) if recientes else None,
        "mm_campana_en_curso": round(sum(de_campana), 1) if de_campana else None,
        "por_mes": [{"mes": mes, "mm": round(mm, 1)} for mes, mm in sorted(por_mes.items())],
        "fecha_ultimo_registro": max(por_dia) if por_dia else None,
        "ultimas": lluvias[:ULTIMOS],
    }


def resumir_gastos(gastos: Iterable[Fila], hectareas: float | None) -> tuple[dict[str, Any], list[str]]:
    """Totales por campaña, moneda y categoría, como total del lote y por hectárea.

    Pesos y dólares no se mezclan ni se convierten. Sin hectáreas no se puede pasar de un
    monto por hectárea a uno total (ni al revés): ese total queda en ``None``.
    """
    gastos = _ordenar_desc(gastos)
    grupos: dict[tuple[str | None, str, str], list[Fila]] = defaultdict(list)
    for g in gastos:
        grupos[(g.get("campaign_id"), g["moneda"], g["categoria"])].append(g)

    totales = []
    falta_superficie = False
    for (campaign_id, moneda, categoria), filas in grupos.items():
        total_lote: float | None = 0.0
        por_ha: float | None = 0.0
        for g in filas:
            monto = float(g["monto"])
            if g.get("por_hectarea"):
                por_ha = por_ha + monto if por_ha is not None else None
                total_lote = total_lote + monto * hectareas if (total_lote is not None and hectareas) else None
            else:
                total_lote = total_lote + monto if total_lote is not None else None
                por_ha = por_ha + monto / hectareas if (por_ha is not None and hectareas) else None
        falta_superficie |= total_lote is None or por_ha is None
        totales.append(
            {
                "campaign_id": campaign_id,
                "moneda": moneda,
                "categoria": categoria,
                "total_lote": round(total_lote, 2) if total_lote is not None else None,
                "por_ha": round(por_ha, 2) if por_ha is not None else None,
                "cantidad": len(filas),
            }
        )
    totales.sort(key=lambda t: (str(t["campaign_id"] or ""), t["moneda"], t["categoria"]))
    advertencias = (
        ["El lote no tiene la superficie cargada: algunos gastos no se pueden mostrar como total y por hectárea a la vez."]
        if falta_superficie
        else []
    )
    return {"totales": totales, "ultimos": gastos[:ULTIMOS]}, advertencias


def items_de_carga(
    lote: Fila,
    campanas: list[Fila],
    cantidades: Mapping[str, int],
) -> list[dict[str, Any]]:
    """Los datos que conviene tener cargados y si ya están, en lenguaje de productor."""
    cosechadas = [c for c in campanas if c.get("fecha_fin")]
    sin_rinde = sum(1 for c in cosechadas if c.get("rinde_kg_ha") is None)
    items = [
        ("superficie", "Superficie del lote", bool(lote.get("hectareas")),
         "Falta la superficie del lote en hectáreas."),
        ("analisis_suelo", "Análisis de suelo", bool(cantidades.get("analisis_suelo")),
         "No hay análisis de suelo cargados: el suelo que se muestra es una estimación regional."),
        ("campanas", "Campañas", bool(campanas), "No hay campañas cargadas."),
        ("labores", "Labores", bool(cantidades.get("labores")),
         "No hay labores cargadas (siembra, fertilización, pulverizaciones)."),
        ("lluvias", "Lluvias", bool(cantidades.get("lluvias")), "No hay lluvias registradas."),
        ("gastos", "Gastos", bool(cantidades.get("gastos")), "No hay gastos cargados."),
    ]
    if cosechadas:  # sin cosechas todavía no hay rinde que pedir
        items.insert(3, (
            "rindes", "Rindes de las cosechas", sin_rinde == 0,
            f"{sin_rinde} campaña(s) cosechada(s) sin rinde: cárguelo para calcular el balance de nutrientes.",
        ))
    return [
        {"codigo": codigo, "titulo": titulo, "completo": completo, "detalle": None if completo else detalle}
        for codigo, titulo, completo, detalle in items
    ]


def datos_faltantes(
    lote: Fila,
    campanas: list[Fila],
    cantidades: Mapping[str, int],
) -> list[str]:
    """Qué conviene cargar: las frases de los ítems pendientes."""
    return [i["detalle"] for i in items_de_carga(lote, campanas, cantidades) if not i["completo"]]


def armar_ficha(
    *,
    lote: Fila,
    campanas: list[Fila],
    labores: list[Fila],
    analisis_suelo: list[Fila],
    mediciones_humedad: list[Fila],
    lluvias: list[Fila],
    gastos: list[Fila],
    registros: list[Fila],
    hoy: date,
) -> dict[str, Any]:
    """Arma la ficha completa del lote (la forma de ``FichaLoteResponse``, sin ``lote``)."""
    en_curso = campana_en_curso(campanas)
    cantidades = {
        "campanas": len(campanas),
        "labores": len(labores),
        "analisis_suelo": len(analisis_suelo),
        "mediciones_humedad": len(mediciones_humedad),
        "lluvias": len(lluvias),
        "gastos": len(gastos),
        "registros": len(registros),
    }
    analisis = _ordenar_desc(analisis_suelo)
    resumen_gastos, advertencias = resumir_gastos(gastos, lote.get("hectareas"))
    registros = _ordenar_desc(registros)
    return {
        "campanas": _ordenar_desc(campanas, "fecha_inicio"),
        "campana_en_curso": en_curso,
        "labores": _ordenar_desc(labores)[:ULTIMAS_LABORES],
        "balance_nutrientes": calcular_balance(campanas, labores, hoy),
        "suelo": {"ultimo_analisis": analisis[0] if analisis else None, "analisis": analisis[:ULTIMOS]},
        "humedad": _ordenar_desc(mediciones_humedad)[:ULTIMOS],
        "lluvias": resumir_lluvias(lluvias, hoy, _fecha(en_curso["fecha_inicio"]) if en_curso else None),
        "gastos": resumen_gastos,
        "registros": {
            "por_tipo": dict(Counter(r["tipo"] for r in registros)),
            "ultimos": registros[:ULTIMOS],
        },
        "cantidades": cantidades,
        "datos_faltantes": datos_faltantes(lote, campanas, cantidades),
        "carga": items_de_carga(lote, campanas, cantidades),
        "advertencias": advertencias,
    }
