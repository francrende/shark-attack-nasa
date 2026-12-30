"""Router de la ficha del lote: todos sus datos cargados en una sola respuesta."""

from __future__ import annotations

from datetime import date
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, status

from providers.supabase_client import get_authenticated_supabase_client
from routers.auth import AuthenticatedUser, get_current_user
from routers.fields import _respuesta as respuesta_lote
from routers.labores import get_hoy
from schemas import FichaLoteResponse
from services.ficha_lote import armar_ficha

router = APIRouter(prefix="/api/v1/fields/{field_id}", tags=["Ficha del lote"])

TABLAS_DEL_LOTE = (
    "campaigns",
    "labores",
    "analisis_suelo",
    "mediciones_humedad",
    "lluvias",
    "gastos",
    "registros",
)


@router.get("/ficha", response_model=FichaLoteResponse)
def ficha_lote(
    field_id: UUID,
    current_user: AuthenticatedUser = Depends(get_current_user),
    hoy: date = Depends(get_hoy),
) -> FichaLoteResponse:
    """Datos del lote, campañas, labores, balance de nutrientes y todos los registros cargados."""
    client = get_authenticated_supabase_client(current_user.access_token)
    lote = client.table("fields").select("*").eq("id", str(field_id)).maybe_single().execute()
    if not lote or not lote.data:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Campo no encontrado.")

    filas = {
        tabla: client.table(tabla).select("*").eq("field_id", str(field_id)).execute().data or []
        for tabla in TABLAS_DEL_LOTE
    }
    ficha = armar_ficha(
        lote=lote.data,
        campanas=filas["campaigns"],
        labores=filas["labores"],
        analisis_suelo=filas["analisis_suelo"],
        mediciones_humedad=filas["mediciones_humedad"],
        lluvias=filas["lluvias"],
        gastos=filas["gastos"],
        registros=filas["registros"],
        hoy=hoy,
    )
    return FichaLoteResponse(
        lote=respuesta_lote(lote.data).model_dump(),
        balance_nutrientes={"field_id": field_id, **ficha.pop("balance_nutrientes")},
        **ficha,
    )
