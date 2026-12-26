"""Período de una lluvia cargada: un día, el total de una semana o el total de un mes.

El período va en ``fuente``, que ya es parte de la clave única (lote, fecha, fuente): así la lluvia
del 31 y el total de ese mes conviven sin pisarse.
"""

from __future__ import annotations

import calendar
import unicodedata
from datetime import date, timedelta
from typing import Any, Iterable, Mapping

FUENTE_TOTAL_SEMANAL = "total_semanal"
FUENTE_TOTAL_MENSUAL = "total_mensual"

_ALIAS = {
    **dict.fromkeys(("semana", "semanal", "por semana", "total semanal", "total de la semana"), FUENTE_TOTAL_SEMANAL),
    **dict.fromkeys(("mes", "mensual", "por mes", "total mensual", "total del mes"), FUENTE_TOTAL_MENSUAL),
    **dict.fromkeys(("dia", "diario", "diaria", "por dia", "pluviometro"), "pluviometro"),
}


def normalizar_fuente(valor: Any) -> Any:
    """Lleva "Mensual" o "total de la semana" al identificador; otro texto (una estación) queda igual."""
    if not isinstance(valor, str):
        return valor
    sin_tildes = "".join(c for c in unicodedata.normalize("NFD", valor) if not unicodedata.combining(c))
    return _ALIAS.get(" ".join(sin_tildes.lower().replace("_", " ").split()), valor)


def fin_de_mes(fecha: date) -> date:
    return fecha.replace(day=calendar.monthrange(fecha.year, fecha.month)[1])


def _completar(por_dia: dict[date, float], desde: date, hasta: date, total: float) -> None:
    """Reparte en los días sin dato lo que le falta al período para llegar a su total."""
    dias = [desde + timedelta(days=i) for i in range((hasta - desde).days + 1)]
    falta = max(0.0, total - sum(por_dia.get(d, 0.0) for d in dias))
    destino = [d for d in dias if d not in por_dia] or dias
    for d in destino:
        por_dia[d] = por_dia.get(d, 0.0) + falta / len(destino)


def lluvia_por_dia(lluvias: Iterable[Mapping[str, Any]], hoy: date) -> dict[date, float]:
    """Milímetros por día, sin contar dos veces un día que también está en un total.

    Un total ya incluye los días cargados de su período: solo suma lo que falta. Si los días suman
    más que el total, valen los días (el total se cargó antes de que terminara el período).
    """
    por_dia: dict[date, float] = {}
    semanas: list[tuple[date, float]] = []
    meses: list[tuple[date, float]] = []
    for l in lluvias:
        valor = l["fecha"]
        fecha = valor if isinstance(valor, date) else date.fromisoformat(str(valor)[:10])
        mm = float(l["mm"])
        if l.get("fuente") == FUENTE_TOTAL_SEMANAL:
            semanas.append((fecha, mm))
        elif l.get("fuente") == FUENTE_TOTAL_MENSUAL:
            meses.append((fecha, mm))
        else:
            por_dia[fecha] = por_dia.get(fecha, 0.0) + mm
    for fecha, mm in sorted(semanas):
        _completar(por_dia, fecha - timedelta(days=6), fecha, mm)
    for fecha, mm in sorted(meses):
        desde = fecha.replace(day=1)
        fin = fin_de_mes(fecha)
        # El total del mes en curso es lo llovido hasta hoy: no se reparte en días que no pasaron.
        hasta = min(fin, hoy) if desde <= hoy else fin
        _completar(por_dia, desde, hasta, mm)
    return por_dia
