"""Conversión de celdas crudas a valores de la base y validación de cada fila con los schemas.

Los mensajes de error son para el productor: dicen qué valor no se entendió y cómo corregirlo.
"""

from __future__ import annotations

import re
from datetime import date, timedelta
from typing import Any

from pydantic import BaseModel, ValidationError

from services.importador.sinonimos import NOMBRES_MES, SI_NO, Campo, buscar_categoria, normalizar_texto


class ValorInvalido(ValueError):
    """Una celda que no se pudo convertir; el mensaje va en el error de la fila."""


def _mostrar(valor: Any) -> str:
    texto = str(valor)
    return texto if len(texto) <= 40 else texto[:37] + "…"


# --- Números ------------------------------------------------------------------

_NUMERO_LIMPIO = re.compile(r"^[+-]?[\d.,]+$")


def inferir_decimal(valores: list[Any]) -> str:
    """Separador decimal de una columna de texto: ``","`` (lo habitual en Argentina) o ``"."``."""
    coma = punto = 0
    for v in valores:
        if not isinstance(v, str):
            continue
        s = re.sub(r"[^\d.,]", "", v)
        if re.search(r",\d{1,2}$|,\d{4,}$", s) or (s.count(",") == 1 and "." in s and s.rfind(",") > s.rfind(".")):
            coma += 1
        elif re.search(r"\.\d{1,2}$|\.\d{4,}$", s) or (s.count(".") == 1 and "," in s and s.rfind(".") > s.rfind(",")):
            punto += 1
    return "." if punto > coma else ","


def parsear_numero(valor: Any, decimal: str = ",") -> float:
    if isinstance(valor, bool):
        raise ValorInvalido(f"«{_mostrar(valor)}» no es un número")
    if isinstance(valor, (int, float)):
        return float(valor)
    s = str(valor).strip()
    # Saca símbolos y unidades: "$ 1.500", "12,5 ppm", "US$ 85", "30 mm".
    s = re.sub(r"(?i)u\$s|us\$|usd|ars|\$|%|[a-z]+/?[a-z]*$", "", s).strip().replace(" ", "")
    negativo = s.startswith("(") and s.endswith(")")
    s = s.strip("()")
    if not s or not _NUMERO_LIMPIO.match(s):
        raise ValorInvalido(f"«{_mostrar(valor)}» no es un número")
    miles = "." if decimal == "," else ","
    if s.count(decimal) > 1:
        raise ValorInvalido(f"«{_mostrar(valor)}» no es un número")
    s = s.replace(miles, "").replace(decimal, ".")
    try:
        numero = float(s)
    except ValueError as exc:
        raise ValorInvalido(f"«{_mostrar(valor)}» no es un número") from exc
    return -numero if negativo else numero


# --- Fechas ---------------------------------------------------------------------

_EPOCA_EXCEL = date(1899, 12, 30)
_DMA = re.compile(r"^(\d{1,2})[/\-.](\d{1,2})[/\-.](\d{2}|\d{4})$")
_AMD = re.compile(r"^(\d{4})[/\-.](\d{1,2})[/\-.](\d{1,2})(?:[T ].*)?$")


def _armar_fecha(anio: int, mes: int, dia: int, original: Any) -> date:
    try:
        return date(anio, mes, dia)
    except ValueError as exc:
        raise ValorInvalido(f"la fecha «{_mostrar(original)}» no existe") from exc


def parsear_fecha(valor: Any) -> date:
    if isinstance(valor, bool):
        raise ValorInvalido(f"no se reconoce la fecha «{_mostrar(valor)}». Use día/mes/año, por ejemplo 15/08/2025")
    if isinstance(valor, (int, float)):
        # Fecha guardada como número de serie de Excel (por ejemplo, en un CSV exportado).
        if 20000 <= valor <= 80000:
            return _EPOCA_EXCEL + timedelta(days=int(valor))
        raise ValorInvalido(f"no se reconoce la fecha «{_mostrar(valor)}». Use día/mes/año, por ejemplo 15/08/2025")
    s = str(valor).strip()
    if m := _AMD.match(s):
        return _armar_fecha(int(m[1]), int(m[2]), int(m[3]), valor)
    if m := _DMA.match(s):
        anio = int(m[3])
        if anio < 100:
            anio += 2000 if anio < 70 else 1900
        return _armar_fecha(anio, int(m[2]), int(m[1]), valor)
    if re.fullmatch(r"\d{5}(\.0+)?", s):
        return parsear_fecha(float(s))
    raise ValorInvalido(f"no se reconoce la fecha «{_mostrar(valor)}». Use día/mes/año, por ejemplo 15/08/2025")


def nombre_mes(mes: int) -> str:
    return NOMBRES_MES[mes - 1]


# --- Otros ------------------------------------------------------------------------

def parsear_rango(valor: Any, decimal: str = ",") -> tuple[float | None, float | None]:
    """Profundidad en una celda: "0-20", "0 a 20 cm", "20/40". Un solo número es la profundidad final."""
    if isinstance(valor, (int, float)) and not isinstance(valor, bool):
        return None, float(valor)
    s = normalizar_texto(valor).replace("cm", "").strip()
    partes = [p for p in re.split(r"\s*(?:-|–|—|/|\ba\b|\bal\b)\s*", s) if p]
    try:
        if len(partes) == 2:
            return parsear_numero(partes[0], decimal), parsear_numero(partes[1], decimal)
        if len(partes) == 1:
            return None, parsear_numero(partes[0], decimal)
    except ValorInvalido:
        pass
    raise ValorInvalido(f"no se entiende la profundidad «{_mostrar(valor)}». Escríbala como desde-hasta, por ejemplo 0-20")


def parsear_si_no(valor: Any) -> bool:
    if isinstance(valor, bool):
        return valor
    encontrado = buscar_categoria(valor, SI_NO)
    if encontrado is None:
        raise ValorInvalido(f"«{_mostrar(valor)}» no se entiende como Sí o No")
    return encontrado


def convertir(campo: Campo, valor: Any, decimal: str = ",", factor: float = 1.0) -> Any:
    """Valor de la base para una celda de ``campo``. Lanza ``ValorInvalido``."""
    if campo.clase == "fecha":
        return parsear_fecha(valor).isoformat()
    if campo.clase == "numero":
        return round(parsear_numero(valor, decimal) * factor, 6)
    if campo.clase == "rango":
        return parsear_rango(valor, decimal)
    if campo.clase == "si_no":
        return parsear_si_no(valor)
    if campo.clase == "categoria":
        encontrado = buscar_categoria(valor, campo.categorias)
        if encontrado is None:
            raise ValorInvalido(f"«{_mostrar(valor)}» no es una opción conocida de «{campo.etiqueta}»")
        return encontrado
    if isinstance(valor, float) and valor.is_integer():
        return str(int(valor))  # Excel guarda "1234" como 1234.0
    return str(valor).strip()


# --- Validación con los schemas ------------------------------------------------------

def _limite(valor: Any) -> str:
    if isinstance(valor, float) and valor.is_integer():
        valor = int(valor)
    return f"{valor:,}".replace(",", ".") if isinstance(valor, int) else str(valor).replace(".", ",")


def mensaje_de_validacion(exc: ValidationError, etiquetas: dict[str, str]) -> list[str]:
    """Errores de Pydantic traducidos a lenguaje de productor."""
    mensajes = []
    for err in exc.errors():
        campo = str(err["loc"][0]) if err.get("loc") else ""
        etiqueta = etiquetas.get(campo, campo)
        tipo, ctx = err.get("type", ""), err.get("ctx") or {}
        if tipo == "missing":
            mensajes.append(f"falta el dato de «{etiqueta}»")
        elif tipo in ("greater_than_equal", "greater_than"):
            mensajes.append(f"«{etiqueta}» no puede ser menor que {_limite(ctx.get('ge', ctx.get('gt')))}")
        elif tipo in ("less_than_equal", "less_than"):
            mensajes.append(f"«{etiqueta}» no puede ser mayor que {_limite(ctx.get('le', ctx.get('lt')))}")
        elif tipo == "string_too_long":
            mensajes.append(f"«{etiqueta}» es demasiado largo (máximo {ctx.get('max_length')} letras)")
        elif tipo == "string_too_short":
            mensajes.append(f"«{etiqueta}» está vacío")
        elif tipo == "value_error":
            mensajes.append(str(err.get("msg", "")).removeprefix("Value error, "))
        else:
            mensajes.append(f"«{etiqueta}» no tiene un valor válido")
    return mensajes


def validar(modelo: type[BaseModel], datos: dict[str, Any], etiquetas: dict[str, str]) -> tuple[dict | None, list[str]]:
    """Payload listo para insertar (como lo arma el router) o los errores de la fila."""
    try:
        return modelo(**datos).model_dump(mode="json"), []
    except ValidationError as exc:
        return None, mensaje_de_validacion(exc, etiquetas)
