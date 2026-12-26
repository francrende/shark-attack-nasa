"""Análisis de una hoja: tipo, mapeo de columnas, filas normalizadas y errores por fila.

Es una función pura: recibe las filas crudas y lo que el usuario corrigió, y devuelve el resultado.
La vista previa, la revisión y la confirmación la llaman igual, así lo que se ve es lo que se guarda.
"""

from __future__ import annotations

import calendar
from dataclasses import dataclass, field
from typing import Any

from pydantic import BaseModel

from schemas import (
    AnalisisSueloCreate,
    GastoCreate,
    LaborCreate,
    LluviaCreate,
    MedicionHumedadCreate,
    RegistroLibreCreate,
)
from services.importador.deteccion import (
    Columna,
    anio_de_hoja,
    anio_para_mes,
    columnas_de,
    detectar_lluvia_ancha,
    detectar_tipo,
    es_fila_de_nota,
    es_fila_de_total,
    leer_anio,
    mapear,
    ubicar_encabezado,
    valores_del_encabezado,
)
from services.importador.normalizacion import ValorInvalido, convertir, inferir_decimal, nombre_mes, validar
from services.importador.sinonimos import ANIO, ETIQUETAS_TIPO, TIPOS, Campo, campos_de, normalizar_texto
from services.periodo_lluvia import FUENTE_TOTAL_MENSUAL

MODELOS: dict[str, type[BaseModel]] = {
    "analisis_suelo": AnalisisSueloCreate,
    "mediciones_humedad": MedicionHumedadCreate,
    "lluvias": LluviaCreate,
    "gastos": GastoCreate,
    "labores": LaborCreate,
    "registros": RegistroLibreCreate,
}

# Si la categoría no se reconoce, la fila no se pierde: va a la categoría general y se guarda el texto original.
_CATEGORIA_GENERAL = {("gastos", "categoria"): "otros", ("labores", "tipo"): "otra"}
MUESTRA = 10
MAX_ERRORES = 100


class ErrorMapeo(ValueError):
    """El mapeo o los valores fijos que mandó el usuario no son válidos para el tipo elegido."""


@dataclass
class ResultadoHoja:
    nombre: str
    tipo: str
    tipo_detectado: str
    formato: str
    fila_encabezado: int | None
    columnas: list[dict[str, Any]]
    valores_fijos: dict[str, Any]
    faltantes: list[str]
    total_filas: int
    filas: list[dict[str, Any]] = field(default_factory=list)  # {"fila", "field_id", "datos"}
    errores: list[dict[str, Any]] = field(default_factory=list)  # {"fila", "mensaje"}
    avisos: list[str] = field(default_factory=list)

    def resumen(self, nombres_lote: dict[str, str]) -> dict[str, Any]:
        """Lo que ve el usuario: sin todas las filas, con una muestra y los primeros errores."""
        campos = campos_de(self.tipo)
        disponibles = [_descripcion_campo(clave, campo) for clave, campo in campos.items()]
        if self.formato == "lluvia_diaria":
            disponibles.append(_descripcion_campo("anio", ANIO))
        todos = {d["campo"]: d for d in disponibles}
        return {
            "nombre": self.nombre,
            "tipo": self.tipo,
            "tipo_detectado": self.tipo_detectado,
            "formato": self.formato,
            "fila_encabezado": self.fila_encabezado,
            "columnas": self.columnas,
            "campos_disponibles": disponibles,
            "valores_fijos": self.valores_fijos,
            "faltantes": [todos[c] for c in self.faltantes if c in todos],
            "total_filas": self.total_filas,
            "filas_validas": len(self.filas),
            "muestra": [
                {"fila": f["fila"], "lote": nombres_lote.get(f["field_id"]), "datos": f["datos"]}
                for f in self.filas[:MUESTRA]
            ],
            "errores": self.errores[:MAX_ERRORES],
            "errores_total": len(self.errores),
            "avisos": self.avisos,
        }


def _descripcion_campo(clave: str, campo: Campo) -> dict[str, Any]:
    opciones = None
    if campo.clase == "categoria":
        opciones = list(campo.categorias)
    return {
        "campo": clave,
        "etiqueta": campo.etiqueta,
        "requerido": campo.requerido,
        "clase": campo.clase,
        "opciones": opciones,
        "ayuda": campo.ayuda or None,
    }


def _clave_extra(columna: Columna, usadas: set[str]) -> str:
    base = columna.encabezado or f"Columna {columna.indice + 1}"
    clave, n = base, 2
    while clave in usadas:
        clave, n = f"{base} ({n})", n + 1
    usadas.add(clave)
    return clave


def _ejemplos(filas: list[tuple[int, list[Any]]], indice: int) -> list[str]:
    valores = []
    for _, celdas in filas:
        if indice < len(celdas) and celdas[indice] is not None:
            valores.append(str(celdas[indice]))
            if len(valores) == 3:
                break
    return valores


def _buscar_lote(texto: Any, lotes: list[dict[str, Any]]) -> str | None:
    buscado = normalizar_texto(texto)
    exactos = [l["id"] for l in lotes if normalizar_texto(l.get("nombre") or "") == buscado]
    if len(exactos) == 1:
        return str(exactos[0])
    parecidos = [
        l["id"] for l in lotes
        if (nombre := normalizar_texto(l.get("nombre") or "")) and (buscado in nombre or nombre in buscado)
    ]
    return str(parecidos[0]) if len(parecidos) == 1 else None


def _convertir_fijos(campos: dict[str, Campo], valores: dict[str, Any]) -> dict[str, Any]:
    convertidos = {}
    for clave, valor in valores.items():
        if valor is None or valor == "" or clave in ("lote", "anio"):
            continue
        campo = campos.get(clave)
        if campo is None:
            raise ErrorMapeo(f"«{clave}» no es un dato de este tipo de planilla.")
        try:
            convertido = convertir(campo, valor)
        except ValorInvalido as exc:
            raise ErrorMapeo(f"El valor elegido para «{campo.etiqueta}» no es válido: {exc}.") from exc
        if clave == "profundidad":
            desde, hasta = convertido
            convertidos.update({"profundidad_desde_cm": desde, "profundidad_hasta_cm": hasta})
        else:
            convertidos[clave] = convertido
    return convertidos


def _expandir_lluvia(nombre: str, filas: list[list[Any]], fijos: dict[str, Any]):
    """Pasa una planilla con un mes por columna a filas de fecha y milímetros."""
    ancha = detectar_lluvia_ancha(filas)
    assert ancha is not None
    largas: list[tuple[int, list[Any]]] = []
    errores: list[dict[str, Any]] = []
    faltantes: list[str] = []
    anio = None
    if ancha.formato == "lluvia_diaria":
        anio = leer_anio(fijos["anio"]) if fijos.get("anio") not in (None, "") else anio_de_hoja(nombre, filas, ancha.fila_encabezado)
        if anio is None:
            faltantes.append("anio")
            return ancha, largas, errores, faltantes
    for indice_fila, etiqueta in ancha.etiquetas:
        celdas = filas[indice_fila]
        for col, mes in ancha.meses.items():
            valor = celdas[col] if col < len(celdas) else None
            if valor is None or valor == "":
                continue
            if ancha.formato == "lluvia_diaria":
                dia = int(etiqueta)
                año_mes = anio_para_mes(anio, mes)
                # Un cero diario no aporta: no es lo mismo que una celda sin medir, pero no se guarda.
                if valor == 0 or valor == "0":
                    continue
                if dia > calendar.monthrange(año_mes, mes)[1]:
                    errores.append({
                        "fila": indice_fila + 1,
                        "mensaje": f"Fila {indice_fila + 1}: el {dia} de {nombre_mes(mes)} de {año_mes} no existe.",
                    })
                    continue
                fecha = f"{año_mes:04d}-{mes:02d}-{dia:02d}"
            else:
                anio_fila = leer_anio(etiqueta)
                año_mes = anio_para_mes(anio_fila, mes)
                fecha = f"{año_mes:04d}-{mes:02d}-{calendar.monthrange(año_mes, mes)[1]:02d}"
            largas.append((indice_fila + 1, [fecha, valor]))
    return ancha, largas, errores, faltantes


def analizar_hoja(
    nombre: str,
    filas: list[list[Any]],
    *,
    tipo: str | None = None,
    mapeo: dict[str, str | None] | None = None,
    valores_fijos: dict[str, Any] | None = None,
    field_id: str | None = None,
    lotes: list[dict[str, Any]] | None = None,
    fila_encabezado: int | None = None,
) -> ResultadoHoja:
    """Analiza una hoja. ``mapeo`` (índice de columna -> campo) y ``valores_fijos`` son las correcciones del usuario.

    ``fila_encabezado`` (contada desde 1) reemplaza a la que se busca sola, por ejemplo la que propone el modelo.
    """
    if tipo is not None and tipo not in TIPOS:
        raise ErrorMapeo(f"«{tipo}» no es un tipo de planilla conocido.")
    fijos_usuario = dict(valores_fijos or {})
    lotes = lotes or []

    ancha = detectar_lluvia_ancha(filas) if tipo in (None, "lluvias") else None
    avisos: list[str] = []
    errores: list[dict[str, Any]] = []

    if ancha is not None:
        tipo_detectado = tipo_final = "lluvias"
        ancha, datos_filas, errores, faltantes_anio = _expandir_lluvia(nombre, filas, fijos_usuario)
        formato = ancha.formato
        fila_encabezado = ancha.fila_encabezado + 1
        columnas = [Columna(0, "Fecha", "fecha", None), Columna(1, "Lluvia (mm)", "mm", "mm")]
        asignado = {0: "fecha", 1: "mm"}
        confianzas = {0: 1.0, 1: 1.0}
        implicitos: dict[str, Any] = {}
        if formato == "lluvia_mensual":
            implicitos["fuente"] = FUENTE_TOTAL_MENSUAL
            avisos.append("La planilla trae totales por mes: se guarda un registro por mes, con fecha del último día.")
        else:
            avisos.append("La planilla trae un día por fila y un mes por columna: se guarda un registro por día con lluvia.")
        ejemplos_por_columna = {0: [f[1][0] for f in datos_filas[:3]], 1: [str(f[1][1]) for f in datos_filas[:3]]}
    else:
        faltantes_anio = []
        formato = "largo"
        if fila_encabezado is not None and 1 <= fila_encabezado <= len(filas):
            indice_enc = fila_encabezado - 1
        else:
            indice_enc = ubicar_encabezado(filas)
        fila_encabezado = indice_enc + 1
        ancho = max((len(f) for f in filas), default=0)
        columnas = columnas_de(filas[indice_enc] if filas else [], ancho)
        tipo_detectado, _ = detectar_tipo(columnas)
        tipo_final = tipo or tipo_detectado
        con_encabezado = sum(1 for c in columnas if c.encabezado)
        datos_filas, notas = [], []
        for i, f in enumerate(filas[indice_enc + 1:], start=indice_enc + 1):
            if not any(c is not None for c in f) or es_fila_de_total(f):
                continue
            if es_fila_de_nota(f, con_encabezado):
                notas.append(i + 1)
            else:
                datos_filas.append((i + 1, f))
        if len(notas) == 1:
            avisos.append(f"La fila {notas[0]} parece una aclaración y no un dato: no se importa.")
        elif notas:
            lista = ", ".join(str(n) for n in notas[:5]) + ("…" if len(notas) > 5 else "")
            avisos.append(f"Las filas {lista} parecen aclaraciones y no datos: no se importan.")
        campos_tipo = campos_de(tipo_final)
        if mapeo is not None:
            asignado, confianzas = {}, {}
            for clave_indice, campo in mapeo.items():
                try:
                    indice = int(clave_indice)
                except (TypeError, ValueError) as exc:
                    raise ErrorMapeo("El mapeo de columnas no es válido.") from exc
                if not 0 <= indice < ancho:
                    raise ErrorMapeo("El mapeo nombra una columna que la planilla no tiene.")
                if campo:
                    if campo not in campos_tipo:
                        raise ErrorMapeo(f"«{campo}» no es un dato de {ETIQUETAS_TIPO[tipo_final].lower()}.")
                    if campo in asignado.values():
                        etiqueta = campos_tipo[campo].etiqueta
                        raise ErrorMapeo(f"Hay dos columnas asignadas a «{etiqueta}». Elija una sola.")
                    asignado[indice] = campo
                    confianzas[indice] = 1.0
        else:
            detectado = mapear(tipo_final, columnas)
            asignado = {i: c for i, (c, _) in detectado.items()}
            confianzas = {i: conf for i, (_, conf) in detectado.items()}
        implicitos = valores_del_encabezado(tipo_final, columnas, asignado, nombre)
        ejemplos_por_columna = {c.indice: _ejemplos(datos_filas, c.indice) for c in columnas}

    campos = campos_de(tipo_final)
    efectivos = {**implicitos, **{k: v for k, v in fijos_usuario.items() if v not in (None, "")}}
    fijos = _convertir_fijos(campos, efectivos)

    mapeados = set(asignado.values())
    if "profundidad" in mapeados:
        mapeados |= {"profundidad_desde_cm", "profundidad_hasta_cm"}
    faltantes = [
        clave for clave, campo in campos.items()
        if campo.requerido and clave not in mapeados and clave not in fijos
    ] + faltantes_anio
    if field_id is None and "lote" not in mapeados:
        faltantes.append("lote")

    salida_columnas = [
        {
            "indice": c.indice,
            "encabezado": c.encabezado or f"Columna {c.indice + 1}",
            "campo": asignado.get(c.indice),
            "confianza": round(confianzas.get(c.indice, 0.0), 2) if asignado.get(c.indice) else None,
            "ejemplos": ejemplos_por_columna.get(c.indice, []),
        }
        for c in columnas
    ]
    resultado = ResultadoHoja(
        nombre=nombre, tipo=tipo_final, tipo_detectado=tipo_detectado, formato=formato,
        fila_encabezado=fila_encabezado, columnas=salida_columnas, valores_fijos=efectivos,
        faltantes=faltantes, total_filas=len(datos_filas), errores=errores, avisos=avisos,
    )
    if faltantes:
        return resultado

    # Separador decimal por columna: una columna con "12,5" usa coma; una con "6.2", punto.
    decimales = {
        i: inferir_decimal([celdas[i] for _, celdas in datos_filas if i < len(celdas)]) for i in asignado
    }
    factores = {}
    for i, campo in asignado.items():
        unidad = (columnas[i].unidad or "").replace(" ", "")
        conversiones = {k.replace(" ", ""): v for k, v in campos[campo].conversiones.items()} if campo in campos else {}
        factores[i] = conversiones.get(unidad, 1.0)

    modelo = MODELOS[tipo_final]
    etiquetas = {clave: campo.etiqueta for clave, campo in campos.items()}
    etiquetas.update({"profundidad_desde_cm": "Profundidad desde (cm)", "profundidad_hasta_cm": "Profundidad hasta (cm)"})

    for numero, celdas in datos_filas:
        datos: dict[str, Any] = {}
        extra: dict[str, Any] = {}
        usadas: set[str] = set()
        problemas: list[str] = []
        lote_texto = None
        for col in columnas:
            valor = celdas[col.indice] if col.indice < len(celdas) else None
            if valor is None or valor == "":
                continue
            campo_clave = asignado.get(col.indice)
            if campo_clave is None:
                extra[_clave_extra(col, usadas)] = valor
                continue
            if campo_clave == "lote":
                lote_texto = valor
                continue
            campo = campos[campo_clave]
            try:
                convertido = convertir(campo, valor, decimales[col.indice], factores[col.indice])
            except ValorInvalido as exc:
                if (general := _CATEGORIA_GENERAL.get((tipo_final, campo_clave))) is not None:
                    datos[campo_clave] = general
                    extra[f"{campo.etiqueta} original"] = valor
                    continue
                problemas.append(f"{exc}" if campo.clase == "fecha" else f"{exc} en la columna «{col.encabezado}»")
                continue
            if campo_clave == "profundidad":
                desde, hasta = convertido
                if desde is not None:
                    datos["profundidad_desde_cm"] = desde
                if hasta is not None:
                    datos["profundidad_hasta_cm"] = hasta
            else:
                datos[campo_clave] = convertido

        for clave, valor in fijos.items():
            datos.setdefault(clave, valor)

        destino = field_id
        if destino is None:
            if lote_texto is None:
                problemas.append("no dice a qué lote corresponde")
            elif (destino := _buscar_lote(lote_texto, lotes)) is None:
                problemas.append(f"no hay ningún lote llamado «{lote_texto}». Revise el nombre o elija el lote")

        if tipo_final == "registros":
            datos["datos"] = extra
        else:
            datos["extra"] = extra

        if not problemas:
            payload, problemas = validar(modelo, datos, etiquetas)
        if problemas:
            resultado.errores.append({"fila": numero, "mensaje": f"Fila {numero}: {'; '.join(problemas)}."})
            continue
        resultado.filas.append({"fila": numero, "field_id": destino, "datos": payload})

    resultado.errores.sort(key=lambda e: e["fila"])
    return resultado
