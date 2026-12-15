"""Balance estimado de nitrógeno y fósforo del lote a partir de cosechas y fertilizaciones.

Funciones puras: reciben filas de ``campaigns`` y ``labores`` ya leídas y devuelven el balance.
Los coeficientes y el catálogo de fertilizantes viven en ``data/coeficientes_nutrientes.json``
con su fuente, para poder cambiarlos sin tocar código.
"""

from __future__ import annotations

import json
import re
import unicodedata
from datetime import date, timedelta
from functools import lru_cache
from pathlib import Path
from typing import Any, Iterable, Mapping

COEFICIENTES_JSON = Path(__file__).resolve().parent / "data" / "coeficientes_nutrientes.json"

# Conversión de óxido a elemento (masas atómicas): P2O5 → P y K2O → K.
P2O5_A_P = 0.4364
K2O_A_K = 0.8301

# La fertilización de base suele ir antes de sembrar: una labor sin campaña se asigna a la
# campaña cuya siembra cae hasta estos días después.
VENTANA_PRESIEMBRA_DIAS = 60
ANIOS_BALANCE = 4

Fila = Mapping[str, Any]


@lru_cache
def cargar_coeficientes(ruta: str | None = None) -> dict[str, Any]:
    """Lee el archivo de coeficientes (cacheado)."""
    with open(ruta or COEFICIENTES_JSON, encoding="utf-8") as f:
        return json.load(f)


def _normalizar(texto: str) -> str:
    sin_tildes = unicodedata.normalize("NFKD", texto).encode("ascii", "ignore").decode("ascii")
    return " ".join(re.sub(r"[^a-z0-9]+", " ", sin_tildes.lower()).split())


def _fecha(valor: Any) -> date | None:
    if valor is None or valor == "":
        return None
    if isinstance(valor, date):
        return valor
    return date.fromisoformat(str(valor)[:10])


def buscar_fertilizante(producto: str | None, coef: Mapping[str, Any] | None = None) -> tuple[str, dict[str, Any]] | None:
    """Encuentra un producto del catálogo por nombre o sinónimo ("Urea 46%", "MAP 11-52-0")."""
    if not producto:
        return None
    coef = coef or cargar_coeficientes()
    buscado = _normalizar(producto)
    if not buscado:
        return None
    productos = coef["fertilizantes"]["productos"]
    candidatos: list[tuple[str, str, dict[str, Any]]] = []
    for clave, datos in productos.items():
        for nombre in (clave.replace("_", " "), *datos.get("sinonimos", [])):
            candidatos.append((_normalizar(nombre), clave, datos))
    for nombre, clave, datos in candidatos:
        if buscado == nombre:
            return clave, datos
    # Prefijo por palabras ("urea 46", "map 11 52 0"); los nombres de 2 letras solo matchean exacto.
    for nombre, clave, datos in sorted(candidatos, key=lambda c: -len(c[0])):
        if len(nombre) >= 3 and buscado.startswith(nombre + " "):
            return clave, datos
    return None


def nutrientes_de_fertilizante(
    producto: str | None,
    dosis: float | None,
    unidad: str | None,
    coef: Mapping[str, Any] | None = None,
) -> dict[str, float] | None:
    """kg/ha de N, P, K y S puros que aporta una dosis de producto; ``None`` si no se puede calcular."""
    if dosis is None or dosis < 0:
        return None
    encontrado = buscar_fertilizante(producto, coef)
    if encontrado is None:
        return None
    _, datos = encontrado
    if unidad in (None, "kg_ha"):
        kg_producto = dosis
    elif unidad == "t_ha":
        kg_producto = dosis * 1000
    elif unidad == "l_ha" and datos.get("densidad_kg_l"):
        kg_producto = dosis * float(datos["densidad_kg_l"])
    else:
        return None
    return {
        "n_kg_ha": round(kg_producto * datos.get("n", 0) / 100, 1),
        "p_kg_ha": round(kg_producto * datos.get("p2o5", 0) / 100 * P2O5_A_P, 1),
        "k_kg_ha": round(kg_producto * datos.get("k2o", 0) / 100 * K2O_A_K, 1),
        "s_kg_ha": round(kg_producto * datos.get("s", 0) / 100, 1),
    }


def _restar_anios(d: date, anios: int) -> date:
    try:
        return d.replace(year=d.year - anios)
    except ValueError:  # 29 de febrero
        return d.replace(year=d.year - anios, day=28)


def asignar_labores_a_campanas(
    campanas: Iterable[Fila], labores: Iterable[Fila], hoy: date
) -> tuple[dict[str, list[Fila]], list[Fila]]:
    """Agrupa las fertilizaciones por campaña: por ``campaign_id`` o, si no tiene, por fecha.

    Devuelve ``(por_campana, sin_campana)``.
    """
    campanas = list(campanas)
    ids = {str(c["id"]) for c in campanas}
    por_campana: dict[str, list[Fila]] = {}
    sin_campana: list[Fila] = []
    for labor in labores:
        if labor.get("tipo") != "fertilizacion":
            continue
        cid = str(labor.get("campaign_id") or "")
        if cid in ids:
            por_campana.setdefault(cid, []).append(labor)
            continue
        fecha = _fecha(labor.get("fecha"))
        candidatas = []
        for c in campanas:
            inicio = _fecha(c.get("fecha_inicio"))
            fin = _fecha(c.get("fecha_fin")) or hoy
            if fecha and inicio and inicio - timedelta(days=VENTANA_PRESIEMBRA_DIAS) <= fecha <= fin:
                candidatas.append((abs((fecha - inicio).days), str(c["id"])))
        if candidatas:
            por_campana.setdefault(min(candidatas)[1], []).append(labor)
        else:
            sin_campana.append(labor)
    return por_campana, sin_campana


def _kg(valor: Any) -> float:
    return float(valor) if valor is not None else 0.0


def _con_signo(valor: float) -> str:
    redondeado = round(valor)
    if redondeado > 0:
        return f"+{redondeado}"
    if redondeado < 0:
        return f"−{abs(redondeado)}"
    return "0"


def calcular_balance(
    campanas: Iterable[Fila],
    labores: Iterable[Fila],
    hoy: date,
    anios: int = ANIOS_BALANCE,
    coef: Mapping[str, Any] | None = None,
) -> dict[str, Any]:
    """Balance de N y P (kg/ha) por campaña y acumulado de las campañas de los últimos ``anios``.

    ``balance = aplicado + fijado − exportado``. El resultado tiene la forma de
    ``BalanceNutrientesResponse`` (sin ``field_id``).
    """
    coef = coef or cargar_coeficientes()
    campanas = sorted(campanas, key=lambda c: str(c.get("fecha_inicio")))
    labores = list(labores)
    limite = _restar_anios(hoy, anios)
    por_campana, sin_campana = asignar_labores_a_campanas(campanas, labores, hoy)

    consideradas: list[dict[str, Any]] = []
    excluidas: list[dict[str, Any]] = []
    fuentes_usadas: set[str] = set()
    fert_sin_nutrientes = 0

    for c in campanas:
        inicio = _fecha(c.get("fecha_inicio"))
        if inicio is None or inicio < limite:
            continue
        cid, cultivo = str(c["id"]), str(c.get("cultivo") or "")
        info = coef["cultivos"].get(cultivo)
        fin = _fecha(c.get("fecha_fin"))
        rinde = c.get("rinde_kg_ha")

        def excluir(motivo: str) -> None:
            excluidas.append({"campaign_id": cid, "cultivo": cultivo, "motivo": motivo})

        if info is None:
            excluir("No hay valores de referencia para este cultivo.")
            continue
        if fin is None:
            excluir("La campaña sigue en curso.")
            continue

        n_exp = p_exp = n_fij = 0.0
        if info["tipo"] == "grano":
            if rinde is None:
                excluir("La campaña no tiene rinde cargado.")
                continue
            rinde_t = float(rinde) / 1000
            n_exp = rinde_t * info["n_exporta_kg_t"]
            p_exp = rinde_t * info["p_exporta_kg_t"]
            if info.get("fraccion_n_fijado"):
                n_fij = rinde_t * info["n_requerimiento_kg_t"] * info["fraccion_n_fijado"]
            fuentes_usadas.add(info["fuente"])
        else:
            n_fij = float(info.get("n_fijado_kg_ha", 0.0))
        if n_fij:
            fuentes_usadas.add(info["fuente_fijacion"])

        ferts = por_campana.get(cid, [])
        fert_sin_nutrientes += sum(
            1 for f in ferts if f.get("n_kg_ha") is None and f.get("p_kg_ha") is None
        )
        n_apl = sum(_kg(f.get("n_kg_ha")) for f in ferts)
        p_apl = sum(_kg(f.get("p_kg_ha")) for f in ferts)
        consideradas.append(
            {
                "campaign_id": cid,
                "cultivo": cultivo,
                "campana": c.get("campana"),
                "fecha_inicio": inicio,
                "fecha_fin": fin,
                "rinde_kg_ha": float(rinde) if rinde is not None else None,
                "n_exportado": round(n_exp, 1),
                "n_aplicado": round(n_apl, 1),
                "n_fijado": round(n_fij, 1),
                "n_balance": round(n_apl + n_fij - n_exp, 1),
                "p_exportado": round(p_exp, 1),
                "p_aplicado": round(p_apl, 1),
                "p_balance": round(p_apl - p_exp, 1),
                "fertilizacion_cargada": bool(ferts),
            }
        )

    def suma(clave: str) -> float:
        return round(sum(c[clave] for c in consideradas), 1)

    acumulado = {
        clave: suma(clave)
        for clave in ("n_balance", "p_balance", "n_exportado", "p_exportado", "n_aplicado", "p_aplicado", "n_fijado")
    }
    fertilizacion_cargada = any(c["fertilizacion_cargada"] for c in consideradas)

    advertencias: list[str] = []
    if fert_sin_nutrientes:
        advertencias.append(
            f"{fert_sin_nutrientes} fertilización(es) no tienen cantidad de nitrógeno ni de fósforo "
            "(producto desconocido o sin dosis): no se descuentan del balance."
        )
    if sin_campana:
        advertencias.append(
            f"{len(sin_campana)} fertilización(es) no corresponden a ninguna campaña cargada y no entran al balance."
        )
    if coef.get("estado") != "verificado":
        advertencias.append(
            "Los valores de referencia de este cálculo todavía están en revisión: tómelo como una orientación."
        )

    desde = min((c["fecha_inicio"] for c in consideradas), default=limite)
    hasta = max((c["fecha_fin"] for c in consideradas), default=hoy)
    return {
        "desde": desde,
        "hasta": hasta,
        "campanas": consideradas,
        "acumulado": acumulado,
        "fertilizacion_cargada": fertilizacion_cargada,
        "campanas_excluidas": excluidas,
        "explicacion": _explicacion(consideradas, acumulado, fertilizacion_cargada, anios),
        "advertencias": advertencias,
        "fuentes": [coef["fuentes"][f] for f in sorted(fuentes_usadas) if f in coef.get("fuentes", {})],
    }


def _explicacion(
    consideradas: list[dict[str, Any]], acumulado: Mapping[str, float], fertilizacion_cargada: bool, anios: int
) -> str:
    if not consideradas:
        return (
            f"Todavía no hay campañas cerradas con rinde en los últimos {anios} años, así que no se puede "
            "estimar el balance. Cargue la cosecha y el rinde de sus campañas para calcularlo."
        )
    k = len(consideradas)
    partes = [
        f"En {'la última campaña' if k == 1 else f'las últimas {k} campañas'}, las cosechas se llevaron unos "
        f"{acumulado['n_exportado']:.0f} kg de nitrógeno y {acumulado['p_exportado']:.0f} kg de fósforo por hectárea."
    ]
    repuesto = []
    if fertilizacion_cargada:
        repuesto.append(
            f"con fertilizantes se aplicaron {acumulado['n_aplicado']:.0f} kg de nitrógeno y "
            f"{acumulado['p_aplicado']:.0f} kg de fósforo"
        )
    if acumulado["n_fijado"] > 0:
        repuesto.append(f"las leguminosas fijaron unos {acumulado['n_fijado']:.0f} kg de nitrógeno del aire")
    if repuesto:
        texto = " y ".join(repuesto)
        partes.append(texto[0].upper() + texto[1:] + ".")
    falta = acumulado["n_balance"] < 0 or acumulado["p_balance"] < 0
    partes.append(
        f"El saldo estimado es de {_con_signo(acumulado['n_balance'])} kg de nitrógeno y "
        f"{_con_signo(acumulado['p_balance'])} kg de fósforo por hectárea: "
        + ("se está sacando más de lo que se repone." if falta else "lo repuesto cubre lo que se llevaron las cosechas.")
    )
    if not fertilizacion_cargada:
        partes.append(
            "No hay fertilizaciones cargadas, así que el saldo no descuenta lo que se haya aplicado: "
            "cárguelas para tener un balance completo."
        )
    partes.append("Es una estimación con valores promedio; conviene confirmarla con un análisis de suelo y con su agrónomo.")
    return " ".join(partes)
