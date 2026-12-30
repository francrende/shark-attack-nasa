"""Router del importador de planillas: vista previa, revisión, confirmación, deshacer y plantillas.

Nada se guarda en las tablas del lote hasta confirmar, y todo lo confirmado se puede deshacer.
"""

from __future__ import annotations

from datetime import datetime, timedelta, timezone
from typing import Any
from uuid import UUID

from fastapi import APIRouter, Body, Depends, File, Form, HTTPException, Query, Response, UploadFile, status
from postgrest.exceptions import APIError

from providers.supabase_client import get_authenticated_supabase_client
from routers.auth import AuthenticatedUser, get_current_user
from routers.campaigns import _ensure_field_accessible
from routers.labores import NUTRIENTES, _completar_nutrientes
from schemas import ImportacionResponse, ImportacionResumen, ModoImportacion, RevisionImportacion, TipoImportacion
from services.importador.analisis import ErrorMapeo, ResultadoHoja, analizar_hoja
from services.importador.deteccion import detectar_lluvia_ancha
from services.importador.interpretacion import AVISO_SIN_MODELO, interpretar, obtener_cliente
from services.importador.lectura import MAX_BYTES, ErrorLectura, Hoja, leer_archivo
from services.importador.plantillas import generar_plantilla, nombre_archivo
from services.importador.sinonimos import ETIQUETAS_TIPO, TIPOS

router = APIRouter(prefix="/api/v1/importaciones", tags=["Importaciones"])

TANDA = 500
HORAS_VISTA_PREVIA = 24
MAX_ERRORES_GUARDADOS = 200
_COLUMNAS_RESUMEN = (
    "id,archivo_nombre,estado,field_id,filas_ok,filas_error,resumen,created_at,confirmada_at,deshecha_at"
)
_MIME_XLSX = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"


def _ahora() -> datetime:
    return datetime.now(timezone.utc)


def get_cliente_modelo() -> Any | None:
    """Cliente del modelo de lenguaje para la planilla libre (None sin clave). Los tests lo reemplazan."""
    return obtener_cliente()


def _tipos_disponibles() -> list[dict[str, str]]:
    return [{"tipo": t, "etiqueta": ETIQUETAS_TIPO[t]} for t in TIPOS]


def _lotes(client) -> list[dict[str, Any]]:
    return client.table("fields").select("id,nombre").execute().data or []


def _cargar(client, importacion_id: UUID, columnas: str = "*") -> dict[str, Any]:
    result = (
        client.table("importaciones").select(columnas).eq("id", str(importacion_id)).maybe_single().execute()
    )
    if not result or not result.data:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="No se encontró la importación.")
    return result.data


def _exigir_vista_previa(fila: dict[str, Any]) -> None:
    if fila["estado"] == "confirmada":
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail="Esta planilla ya se importó.")
    if fila["estado"] == "deshecha":
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Esta importación se descartó. Suba la planilla de nuevo.",
        )


def _analizar(fila: dict[str, Any], lotes: list[dict[str, Any]]) -> list[tuple[dict[str, Any], ResultadoHoja]]:
    ajustes = {a["nombre"]: a for a in fila.get("ajustes") or []}
    field_id = str(fila["field_id"]) if fila.get("field_id") else None
    resultados = []
    for hoja in fila.get("hojas") or []:
        ajuste = ajustes.get(hoja["nombre"], {"nombre": hoja["nombre"], "incluir": True})
        try:
            resultado = analizar_hoja(
                hoja["nombre"], hoja["filas"],
                tipo=ajuste.get("tipo"), mapeo=ajuste.get("mapeo"), valores_fijos=ajuste.get("valores_fijos"),
                field_id=field_id, lotes=lotes, fila_encabezado=ajuste.get("fila_encabezado"),
            )
        except ErrorMapeo as exc:
            raise HTTPException(
                status_code=status.HTTP_422_UNPROCESSABLE_CONTENT, detail=f"Hoja «{hoja['nombre']}»: {exc}"
            ) from exc
        resultados.append((ajuste, resultado))
    return resultados


def _respuesta(
    fila: dict[str, Any],
    resultados: list[tuple[dict[str, Any], ResultadoHoja]],
    lotes: list[dict[str, Any]],
) -> ImportacionResponse:
    nombres = {str(l["id"]): l.get("nombre") for l in lotes}
    resumen = fila.get("resumen") or {}
    return ImportacionResponse(
        id=fila["id"],
        archivo_nombre=fila["archivo_nombre"],
        estado=fila["estado"],
        field_id=fila.get("field_id"),
        created_at=fila["created_at"],
        filas_ok=fila.get("filas_ok") or 0,
        filas_error=fila.get("filas_error") or 0,
        modo=resumen.get("modo") or "estructurada",
        hojas=[_hoja_respuesta(a, r, nombres) for a, r in resultados],
        tipos_disponibles=_tipos_disponibles(),
        insertados=resumen.get("insertados") or {},
        avisos=resumen.get("avisos") or [],
    )


def _hoja_respuesta(ajuste: dict[str, Any], resultado: ResultadoHoja, nombres: dict[str, str]) -> dict[str, Any]:
    datos = resultado.resumen(nombres)
    return {
        **datos,
        "incluir": ajuste.get("incluir", True),
        "titulo": ajuste.get("titulo"),
        "descripcion": ajuste.get("descripcion"),
        "confianza": ajuste.get("confianza"),
        # Lo que avisó el modelo (o que no se pudo usar) va antes que los avisos de la conversión.
        "avisos": [*(ajuste.get("avisos_modelo") or []), *datos["avisos"]],
    }


def _resumen_tipos(resultados: list[tuple[dict[str, Any], ResultadoHoja]]) -> list[str]:
    return sorted({r.tipo for a, r in resultados if a.get("incluir", True)})


def _aplicar_revision(client, fila: dict[str, Any], revision: RevisionImportacion) -> None:
    """Suma las correcciones del usuario a la importación (en memoria)."""
    if "field_id" in revision.model_fields_set:
        if revision.field_id is not None:
            _ensure_field_accessible(client, revision.field_id)
        fila["field_id"] = str(revision.field_id) if revision.field_id else None
    nombres = {h["nombre"] for h in fila.get("hojas") or []}
    ajustes = {a["nombre"]: a for a in fila.get("ajustes") or []}
    for hoja in revision.hojas:
        if hoja.nombre not in nombres:
            raise HTTPException(
                status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
                detail=f"La planilla no tiene una hoja llamada «{hoja.nombre}».",
            )
        anterior = ajustes.get(hoja.nombre, {})
        # Si cambia el tipo, el mapeo anterior ya no sirve: se vuelve a detectar.
        cambio_tipo = "tipo" in hoja.model_fields_set and hoja.tipo != anterior.get("tipo")
        # Se conserva lo que propuso el modelo (título, descripción, fila del encabezado): no depende del tipo.
        ajustes[hoja.nombre] = {
            **anterior,
            "nombre": hoja.nombre,
            "incluir": hoja.incluir,
            "tipo": hoja.tipo if "tipo" in hoja.model_fields_set else anterior.get("tipo"),
            "mapeo": hoja.mapeo if "mapeo" in hoja.model_fields_set else (None if cambio_tipo else anterior.get("mapeo")),
            "valores_fijos": hoja.valores_fijos if "valores_fijos" in hoja.model_fields_set
            else ({} if cambio_tipo else anterior.get("valores_fijos", {})),
        }
    fila["ajustes"] = list(ajustes.values())


def _ajustes_iniciales(
    hojas: list[Hoja], tipo: str | None, modo: str, cliente_modelo: Any
) -> list[dict[str, Any]]:
    ajustes = [{"nombre": h.nombre, "incluir": True, "tipo": tipo, "mapeo": None, "valores_fijos": {}} for h in hojas]
    if modo != "libre":
        return ajustes
    # Las lluvias con un mes por columna ya se reconocen con reglas: no hace falta el modelo.
    a_interpretar = [h for h in hojas if detectar_lluvia_ancha(h.filas) is None]
    if not a_interpretar:
        return ajustes
    interpretaciones = interpretar(a_interpretar, cliente_modelo)
    for ajuste in ajustes:
        if not any(h.nombre == ajuste["nombre"] for h in a_interpretar):
            continue
        if interpretaciones is None:
            ajuste["avisos_modelo"] = [AVISO_SIN_MODELO]
        elif (interpretacion := interpretaciones.get(ajuste["nombre"])) is not None:
            ajuste.update(interpretacion.como_ajuste())
        else:
            ajuste["avisos_modelo"] = [AVISO_SIN_MODELO]
    return ajustes


@router.post("/vista-previa", response_model=ImportacionResponse, status_code=status.HTTP_201_CREATED)
def vista_previa(
    archivo: UploadFile = File(..., description="Planilla .xlsx, .csv o PDF con texto (hasta 5 MB)."),
    field_id: UUID | None = Form(default=None),
    tipo: TipoImportacion | None = Form(default=None),
    modo: ModoImportacion = Form(default="estructurada"),
    current_user: AuthenticatedUser = Depends(get_current_user),
    cliente_modelo: Any = Depends(get_cliente_modelo),
) -> ImportacionResponse:
    """Lee la planilla, detecta qué es cada hoja y cada columna, y devuelve la vista previa. No guarda registros.

    En modo ``libre`` un modelo de lenguaje propone el tipo y las columnas de cada hoja a partir de una muestra.
    """
    contenido = archivo.file.read(MAX_BYTES + 1)
    if len(contenido) > MAX_BYTES:
        raise HTTPException(
            status_code=status.HTTP_413_CONTENT_TOO_LARGE,
            detail="El archivo supera los 5 MB. Divídalo en planillas más chicas.",
        )
    try:
        hojas = leer_archivo(archivo.filename or "", contenido)
    except ErrorLectura as exc:
        raise HTTPException(status_code=status.HTTP_422_UNPROCESSABLE_CONTENT, detail=str(exc)) from exc

    client = get_authenticated_supabase_client(current_user.access_token)
    if field_id is not None:
        _ensure_field_accessible(client, field_id)
    lotes = _lotes(client)

    fila: dict[str, Any] = {
        "user_id": current_user.id,
        "field_id": str(field_id) if field_id else None,
        "archivo_nombre": (archivo.filename or "planilla")[:200],
        "estado": "vista_previa",
        "hojas": [{"nombre": h.nombre, "filas": h.filas} for h in hojas],
        "ajustes": _ajustes_iniciales(hojas, tipo, modo, cliente_modelo),
    }
    resultados = _analizar(fila, lotes)
    fila["resumen"] = {"tipos": _resumen_tipos(resultados), "modo": modo}

    # Las vistas previas que nadie confirmó no se guardan para siempre.
    limite = (_ahora() - timedelta(hours=HORAS_VISTA_PREVIA)).isoformat()
    client.table("importaciones").delete().eq("user_id", current_user.id).eq("estado", "vista_previa").lt(
        "created_at", limite
    ).execute()

    result = client.table("importaciones").insert(fila).execute()
    if not result.data:
        raise HTTPException(status_code=status.HTTP_500_INTERNAL_SERVER_ERROR, detail="No se pudo guardar la vista previa.")
    return _respuesta({**fila, **result.data[0]}, resultados, lotes)


@router.post("/{importacion_id}/revisar", response_model=ImportacionResponse)
def revisar(
    importacion_id: UUID,
    revision: RevisionImportacion,
    current_user: AuthenticatedUser = Depends(get_current_user),
) -> ImportacionResponse:
    """Recalcula la vista previa con las correcciones del usuario (tipo, columnas, valores fijos, lote)."""
    client = get_authenticated_supabase_client(current_user.access_token)
    fila = _cargar(client, importacion_id)
    _exigir_vista_previa(fila)
    _aplicar_revision(client, fila, revision)
    lotes = _lotes(client)
    resultados = _analizar(fila, lotes)
    fila["resumen"] = {"tipos": _resumen_tipos(resultados)}
    client.table("importaciones").update(
        {"ajustes": fila["ajustes"], "field_id": fila.get("field_id"), "resumen": fila["resumen"]}
    ).eq("id", str(importacion_id)).execute()
    return _respuesta(fila, resultados, lotes)


def _preparar_labor(fila: dict[str, Any]) -> bool:
    """Nutrientes de una labor importada, igual que en el alta manual. True si quedó sin calcular."""
    if any(fila.get(clave) is not None for clave in NUTRIENTES):
        fila["nutrientes_origen"] = "usuario"
        return False
    return _completar_nutrientes(fila) is not None


def _lluvias_existentes(client, filas: list[dict[str, Any]]) -> set[tuple[str, str, str]]:
    if not filas:
        return set()
    existentes = set()
    fechas = [f["fecha"] for f in filas]
    for field_id in {f["field_id"] for f in filas}:
        result = (
            client.table("lluvias").select("field_id,fecha,fuente").eq("field_id", field_id)
            .gte("fecha", min(fechas)).lte("fecha", max(fechas)).execute()
        )
        existentes |= {(str(r["field_id"]), str(r["fecha"]), str(r["fuente"])) for r in result.data or []}
    return existentes


def _deshacer_insertados(client, importacion_id: str, user_id: str) -> None:
    for tabla in TIPOS:
        client.table(tabla).delete().eq("importacion_id", importacion_id).eq("user_id", user_id).execute()


@router.post("/{importacion_id}/confirmar", response_model=ImportacionResponse)
def confirmar(
    importacion_id: UUID,
    revision: RevisionImportacion | None = Body(default=None),
    current_user: AuthenticatedUser = Depends(get_current_user),
) -> ImportacionResponse:
    """Guarda las filas válidas de las hojas incluidas. Las filas con errores no se guardan y quedan informadas."""
    client = get_authenticated_supabase_client(current_user.access_token)
    fila = _cargar(client, importacion_id)
    _exigir_vista_previa(fila)
    if revision is not None:
        _aplicar_revision(client, fila, revision)
    lotes = _lotes(client)
    resultados = _analizar(fila, lotes)
    incluidas = [(a, r) for a, r in resultados if a.get("incluir", True)]
    if not incluidas:
        raise HTTPException(status_code=status.HTTP_422_UNPROCESSABLE_CONTENT, detail="No eligió ninguna hoja para importar.")
    for _a, r in incluidas:
        if r.faltantes:
            nombres = {d["campo"]: d["etiqueta"] for d in r.resumen({})["campos_disponibles"]}
            falta = ", ".join(f"«{nombres.get(c, c)}»" for c in r.faltantes)
            raise HTTPException(
                status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
                detail=f"En la hoja «{r.nombre}» falta indicar {falta}.",
            )

    id_texto = str(importacion_id)
    lotes_propios = {str(l["id"]) for l in lotes}
    por_tabla: dict[str, list[dict[str, Any]]] = {}
    errores: list[dict[str, Any]] = []
    avisos: list[str] = []
    sin_nutrientes = 0
    for _a, r in incluidas:
        errores += [{**e, "hoja": r.nombre} for e in r.errores]
        for f in r.filas:
            if f["field_id"] not in lotes_propios:
                raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Campo no encontrado.")
            registro = {"field_id": f["field_id"], "user_id": current_user.id, "importacion_id": id_texto, **f["datos"]}
            if r.tipo == "labores" and _preparar_labor(registro):
                sin_nutrientes += 1
            por_tabla.setdefault(r.tipo, []).append(registro)

    # Una lluvia que ya estaba cargada no se pisa: así deshacer deja el lote exactamente como estaba.
    if lluvias := por_tabla.get("lluvias"):
        vistas = _lluvias_existentes(client, lluvias)
        nuevas, repetidas = [], 0
        for l in lluvias:
            clave = (l["field_id"], l["fecha"], l["fuente"])
            if clave in vistas:
                repetidas += 1
                continue
            vistas.add(clave)
            nuevas.append(l)
        por_tabla["lluvias"] = nuevas
        if repetidas == 1:
            avisos.append("1 lluvia ya estaba cargada para esa fecha y no se importó de nuevo.")
        elif repetidas > 1:
            avisos.append(f"{repetidas} lluvias ya estaban cargadas para esas fechas y no se importaron de nuevo.")
    if sin_nutrientes:
        avisos.append(
            f"{sin_nutrientes} fertilización{'es' if sin_nutrientes > 1 else ''} sin nitrógeno ni fósforo calculado: "
            "revise el producto y la dosis en Labores para que entren al balance."
        )

    total = sum(len(v) for v in por_tabla.values())
    if total == 0:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
            detail="No hay filas para importar: revise los errores de la vista previa.",
        )

    insertados: dict[str, int] = {}
    try:
        for tabla, filas in por_tabla.items():
            for inicio in range(0, len(filas), TANDA):
                client.table(tabla).insert(filas[inicio:inicio + TANDA]).execute()
            if filas:
                insertados[tabla] = len(filas)
    except APIError as exc:
        _deshacer_insertados(client, id_texto, current_user.id)
        raise HTTPException(
            status_code=status.HTTP_502_BAD_GATEWAY,
            detail="No fue posible guardar la planilla. No se guardó ningún dato; intente de nuevo.",
        ) from exc

    cambios = {
        "estado": "confirmada",
        "field_id": fila.get("field_id"),
        "ajustes": fila.get("ajustes") or [],
        "hojas": [],
        "filas_ok": total,
        "filas_error": sum(r.resumen({})["errores_total"] for _a, r in incluidas),
        "errores": errores[:MAX_ERRORES_GUARDADOS],
        "resumen": {"tipos": _resumen_tipos(resultados), "insertados": insertados, "avisos": avisos},
        "confirmada_at": _ahora().isoformat(),
    }
    client.table("importaciones").update(cambios).eq("id", id_texto).execute()
    return _respuesta({**fila, **cambios}, resultados, lotes)


def _resumen(fila: dict[str, Any]) -> ImportacionResumen:
    resumen = fila.get("resumen") or {}
    return ImportacionResumen(
        **{k: fila.get(k) for k in ("id", "archivo_nombre", "estado", "field_id", "created_at", "confirmada_at", "deshecha_at")},
        filas_ok=fila.get("filas_ok") or 0,
        filas_error=fila.get("filas_error") or 0,
        tipos=resumen.get("tipos") or [],
        insertados=resumen.get("insertados") or {},
    )


@router.delete("/{importacion_id}", response_model=ImportacionResumen)
def deshacer(
    importacion_id: UUID,
    current_user: AuthenticatedUser = Depends(get_current_user),
) -> ImportacionResumen:
    """Deshace una importación (borra todo lo que guardó) o descarta una vista previa."""
    client = get_authenticated_supabase_client(current_user.access_token)
    fila = _cargar(client, importacion_id, _COLUMNAS_RESUMEN)
    if fila["estado"] == "deshecha":
        return _resumen(fila)
    if fila["estado"] == "confirmada":
        _deshacer_insertados(client, str(importacion_id), current_user.id)
    cambios = {"estado": "deshecha", "hojas": [], "deshecha_at": _ahora().isoformat()}
    client.table("importaciones").update(cambios).eq("id", str(importacion_id)).execute()
    return _resumen({**fila, **cambios})


@router.get("", response_model=list[ImportacionResumen])
def listar(
    field_id: UUID | None = Query(default=None),
    current_user: AuthenticatedUser = Depends(get_current_user),
) -> list[ImportacionResumen]:
    """Historial de importaciones confirmadas o deshechas, de la más reciente a la más vieja."""
    client = get_authenticated_supabase_client(current_user.access_token)
    query = client.table("importaciones").select(_COLUMNAS_RESUMEN).neq("estado", "vista_previa")
    if field_id is not None:
        query = query.eq("field_id", str(field_id))
    result = query.order("created_at", desc=True).limit(50).execute()
    return [_resumen(f) for f in result.data or []]


@router.get("/plantillas/{tipo}", response_class=Response)
def plantilla(tipo: TipoImportacion) -> Response:
    """Plantilla .xlsx con los encabezados que se reconocen, una fila de ejemplo y las instrucciones."""
    return Response(
        content=generar_plantilla(tipo),
        media_type=_MIME_XLSX,
        headers={"Content-Disposition": f'attachment; filename="{nombre_archivo(tipo)}"'},
    )
