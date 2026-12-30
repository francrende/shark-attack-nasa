"""Routers de los registros del lote: análisis de suelo, humedad, lluvias, gastos y registro libre.

Los cinco tipos comparten el mismo CRUD, así que salen de una sola fábrica.
"""

# Sin "from __future__ import annotations": FastAPI tiene que ver las clases reales de los
# schemas en las firmas de la fábrica, no sus nombres como texto.

from dataclasses import dataclass
from datetime import date
from typing import Any
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, Query, Response, status
from postgrest.exceptions import APIError

from providers.supabase_client import get_authenticated_supabase_client
from routers.auth import AuthenticatedUser, get_current_user
from routers.campaigns import _ensure_field_accessible
from routers.labores import _validar_campana
from schemas import (
    AnalisisSueloCreate,
    AnalisisSueloResponse,
    AnalisisSueloUpdate,
    GastoCreate,
    GastoResponse,
    GastoUpdate,
    LluviaCreate,
    LluviaResponse,
    LluviaUpdate,
    MedicionHumedadCreate,
    MedicionHumedadResponse,
    MedicionHumedadUpdate,
    RegistroLibreCreate,
    RegistroLibreResponse,
    RegistroLibreUpdate,
)

# Código de Postgres para una restricción unique violada.
_UNIQUE_VIOLADA = "23505"


@dataclass(frozen=True)
class TipoRegistro:
    tabla: str
    ruta: str
    etiqueta: str  # en singular y con artículo, para los mensajes: "el análisis de suelo"
    tag: str
    create: type
    update: type
    response: type
    # Columnas que identifican un registro único: cargar otro igual lo actualiza en vez de duplicarlo.
    clave_unica: tuple[str, ...] = ()


TIPOS: tuple[TipoRegistro, ...] = (
    TipoRegistro("analisis_suelo", "analisis-suelo", "el análisis de suelo", "Análisis de suelo",
                 AnalisisSueloCreate, AnalisisSueloUpdate, AnalisisSueloResponse),
    TipoRegistro("mediciones_humedad", "humedad", "la medición de humedad", "Humedad",
                 MedicionHumedadCreate, MedicionHumedadUpdate, MedicionHumedadResponse),
    TipoRegistro("lluvias", "lluvias", "la lluvia", "Lluvias",
                 LluviaCreate, LluviaUpdate, LluviaResponse, clave_unica=("fecha", "fuente")),
    TipoRegistro("gastos", "gastos", "el gasto", "Gastos",
                 GastoCreate, GastoUpdate, GastoResponse),
    TipoRegistro("registros", "registros", "el registro", "Otros registros",
                 RegistroLibreCreate, RegistroLibreUpdate, RegistroLibreResponse),
)


def _http_desde_api_error(exc: APIError, tipo: TipoRegistro) -> HTTPException:
    if getattr(exc, "code", None) == _UNIQUE_VIOLADA:
        return HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Ya hay un dato igual cargado para este lote (misma fecha y fuente).",
        )
    return HTTPException(
        status_code=status.HTTP_502_BAD_GATEWAY,
        detail=f"No fue posible guardar {tipo.etiqueta}. Intente de nuevo.",
    )


def crear_router(tipo: TipoRegistro) -> APIRouter:
    """CRUD de un tipo de registro en ``/api/v1/fields/{field_id}/<ruta>``."""
    router = APIRouter(prefix=f"/api/v1/fields/{{field_id}}/{tipo.ruta}", tags=[tipo.tag])
    Create, Update, Respuesta = tipo.create, tipo.update, tipo.response

    def _respuesta(row: dict[str, Any]):
        return Respuesta(**{**row, "extra": row.get("extra") or {}})

    def _no_encontrado() -> HTTPException:
        return HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=f"No se encontró {tipo.etiqueta}.")

    @router.get("", response_model=list[Respuesta], name=f"listar_{tipo.tabla}")
    def listar(
        field_id: UUID,
        campaign_id: UUID | None = Query(default=None),
        desde: date | None = Query(default=None),
        hasta: date | None = Query(default=None),
        current_user: AuthenticatedUser = Depends(get_current_user),
    ):
        client = get_authenticated_supabase_client(current_user.access_token)
        _ensure_field_accessible(client, field_id)
        query = client.table(tipo.tabla).select("*").eq("field_id", str(field_id))
        if campaign_id is not None:
            query = query.eq("campaign_id", str(campaign_id))
        if desde is not None:
            query = query.gte("fecha", desde.isoformat())
        if hasta is not None:
            query = query.lte("fecha", hasta.isoformat())
        result = query.order("fecha", desc=True).execute()
        return [_respuesta(row) for row in (result.data or [])]

    @router.post("", response_model=Respuesta, status_code=status.HTTP_201_CREATED, name=f"crear_{tipo.tabla}")
    def crear(
        field_id: UUID,
        payload: Create,  # type: ignore[valid-type]
        response: Response,
        current_user: AuthenticatedUser = Depends(get_current_user),
    ):
        client = get_authenticated_supabase_client(current_user.access_token)
        _ensure_field_accessible(client, field_id)
        datos = payload.model_dump(mode="json")
        _validar_campana(client, field_id, datos.get("campaign_id"))

        try:
            if tipo.clave_unica:
                existente = client.table(tipo.tabla).select("id").eq("field_id", str(field_id))
                for columna in tipo.clave_unica:
                    existente = existente.eq(columna, str(datos[columna]))
                filas = existente.execute().data or []
                if filas:
                    result = client.table(tipo.tabla).update(datos).eq("id", filas[0]["id"]).execute()
                    response.status_code = status.HTTP_200_OK
                    return _respuesta(result.data[0])
            result = (
                client.table(tipo.tabla)
                .insert({"field_id": str(field_id), "user_id": current_user.id, **datos})
                .execute()
            )
        except APIError as exc:
            raise _http_desde_api_error(exc, tipo) from exc
        if not result.data:
            raise HTTPException(
                status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
                detail=f"No se pudo guardar {tipo.etiqueta}.",
            )
        return _respuesta(result.data[0])

    @router.patch("/{registro_id}", response_model=Respuesta, name=f"editar_{tipo.tabla}")
    def editar(
        field_id: UUID,
        registro_id: UUID,
        payload: Update,  # type: ignore[valid-type]
        current_user: AuthenticatedUser = Depends(get_current_user),
    ):
        updates = payload.model_dump(exclude_unset=True, mode="json")
        if not updates:
            raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="No se enviaron datos para actualizar.")

        client = get_authenticated_supabase_client(current_user.access_token)
        _ensure_field_accessible(client, field_id)
        actual = (
            client.table(tipo.tabla)
            .select("*")
            .eq("id", str(registro_id))
            .eq("field_id", str(field_id))
            .maybe_single()
            .execute()
        )
        if not actual or not actual.data:
            raise _no_encontrado()
        if updates.get("campaign_id"):
            _validar_campana(client, field_id, updates["campaign_id"])
        if "extra" in updates:
            # Se suma a lo guardado: un campo nuevo no borra los que ya estaban.
            updates["extra"] = {**(actual.data.get("extra") or {}), **(updates["extra"] or {})}

        try:
            result = (
                client.table(tipo.tabla)
                .update(updates)
                .eq("id", str(registro_id))
                .eq("field_id", str(field_id))
                .execute()
            )
        except APIError as exc:
            raise _http_desde_api_error(exc, tipo) from exc
        if not result.data:
            raise _no_encontrado()
        return _respuesta(result.data[0])

    @router.delete("/{registro_id}", status_code=status.HTTP_204_NO_CONTENT, name=f"borrar_{tipo.tabla}")
    def borrar(
        field_id: UUID,
        registro_id: UUID,
        current_user: AuthenticatedUser = Depends(get_current_user),
    ) -> Response:
        client = get_authenticated_supabase_client(current_user.access_token)
        _ensure_field_accessible(client, field_id)
        result = (
            client.table(tipo.tabla)
            .delete()
            .eq("id", str(registro_id))
            .eq("field_id", str(field_id))
            .execute()
        )
        if not result.data:
            raise _no_encontrado()
        return Response(status_code=status.HTTP_204_NO_CONTENT)

    return router


routers: list[APIRouter] = [crear_router(tipo) for tipo in TIPOS]
