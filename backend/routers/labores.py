"""Router de labores del lote y balance de nitrógeno y fósforo (módulo de gestión)."""

from __future__ import annotations

from datetime import date, datetime, timezone
from typing import Any
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, Query, Response, status

from ml.nutrientes import calcular_balance, nutrientes_de_fertilizante
from providers.supabase_client import get_authenticated_supabase_client
from routers.auth import AuthenticatedUser, get_current_user
from routers.campaigns import _ensure_field_accessible
from schemas import BalanceNutrientesResponse, LaborCreate, LaborResponse, LaborUpdate

router = APIRouter(prefix="/api/v1/fields/{field_id}", tags=["Labores"])

NUTRIENTES = ("n_kg_ha", "p_kg_ha", "k_kg_ha", "s_kg_ha")
CAMPOS_DEL_CALCULO = ("tipo", "producto", "dosis", "unidad")


def get_hoy() -> date:
    return datetime.now(timezone.utc).date()


def _validar_campana(client, field_id: UUID, campaign_id: str | None) -> None:
    if not campaign_id:
        return
    result = (
        client.table("campaigns")
        .select("id")
        .eq("id", str(campaign_id))
        .eq("field_id", str(field_id))
        .maybe_single()
        .execute()
    )
    if not result or not result.data:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
            detail="La campaña indicada no pertenece a este lote.",
        )


def _completar_nutrientes(datos: dict[str, Any]) -> str | None:
    """Calcula los nutrientes de una fertilización con el catálogo; devuelve un aviso si no puede.

    Modifica ``datos`` (nutrientes y ``nutrientes_origen``).
    """
    if datos.get("tipo") != "fertilizacion":
        return None
    calculados = nutrientes_de_fertilizante(datos.get("producto"), datos.get("dosis"), datos.get("unidad"))
    if calculados is not None:
        datos.update(calculados)
        datos["nutrientes_origen"] = "catalogo"
        return None
    for clave in NUTRIENTES:
        datos[clave] = None
    datos["nutrientes_origen"] = None
    producto = datos.get("producto")
    if producto and datos.get("dosis") is not None:
        return (
            f"No se pudo calcular cuánto nitrógeno y fósforo aporta «{producto}» con esa dosis. "
            "Cargue las cantidades a mano para que esta fertilización entre al balance."
        )
    return (
        "Cargue el producto y la dosis, o las cantidades de nitrógeno y fósforo, "
        "para que esta fertilización entre al balance."
    )


def _respuesta(row: dict[str, Any], aviso: str | None = None) -> LaborResponse:
    return LaborResponse(**{**row, "extra": row.get("extra") or {}}, aviso=aviso)


@router.get("/labores", response_model=list[LaborResponse])
def list_labores(
    field_id: UUID,
    campaign_id: UUID | None = Query(default=None),
    desde: date | None = Query(default=None),
    hasta: date | None = Query(default=None),
    current_user: AuthenticatedUser = Depends(get_current_user),
) -> list[LaborResponse]:
    """Lista las labores del lote, de la más reciente a la más vieja."""
    client = get_authenticated_supabase_client(current_user.access_token)
    _ensure_field_accessible(client, field_id)
    query = client.table("labores").select("*").eq("field_id", str(field_id))
    if campaign_id is not None:
        query = query.eq("campaign_id", str(campaign_id))
    if desde is not None:
        query = query.gte("fecha", desde.isoformat())
    if hasta is not None:
        query = query.lte("fecha", hasta.isoformat())
    result = query.order("fecha", desc=True).execute()
    return [_respuesta(row) for row in (result.data or [])]


@router.post("/labores", response_model=LaborResponse, status_code=status.HTTP_201_CREATED)
def create_labor(
    field_id: UUID,
    payload: LaborCreate,
    current_user: AuthenticatedUser = Depends(get_current_user),
) -> LaborResponse:
    """Registra una labor. Si es una fertilización sin nutrientes cargados, los calcula con el catálogo."""
    client = get_authenticated_supabase_client(current_user.access_token)
    _ensure_field_accessible(client, field_id)
    datos = payload.model_dump(mode="json")
    _validar_campana(client, field_id, datos.get("campaign_id"))

    aviso = None
    if any(datos[clave] is not None for clave in NUTRIENTES):
        datos["nutrientes_origen"] = "usuario"
    else:
        aviso = _completar_nutrientes(datos)

    result = (
        client.table("labores")
        .insert({"field_id": str(field_id), "user_id": current_user.id, **datos})
        .execute()
    )
    if not result.data:
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail="No se pudo registrar la labor.",
        )
    return _respuesta(result.data[0], aviso)


@router.patch("/labores/{labor_id}", response_model=LaborResponse)
def update_labor(
    field_id: UUID,
    labor_id: UUID,
    payload: LaborUpdate,
    current_user: AuthenticatedUser = Depends(get_current_user),
) -> LaborResponse:
    """Edita una labor. Si cambian producto, dosis o unidad, recalcula los nutrientes que no cargó el usuario."""
    updates = payload.model_dump(exclude_unset=True, mode="json")
    if not updates:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="No se enviaron datos para actualizar.",
        )

    client = get_authenticated_supabase_client(current_user.access_token)
    _ensure_field_accessible(client, field_id)
    actual = (
        client.table("labores")
        .select("*")
        .eq("id", str(labor_id))
        .eq("field_id", str(field_id))
        .maybe_single()
        .execute()
    )
    if not actual or not actual.data:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Labor no encontrada.")
    if "campaign_id" in updates:
        _validar_campana(client, field_id, updates["campaign_id"])

    aviso = None
    if any(clave in updates for clave in NUTRIENTES):
        updates["nutrientes_origen"] = "usuario"
    elif any(clave in updates for clave in CAMPOS_DEL_CALCULO) and actual.data.get("nutrientes_origen") != "usuario":
        combinado = {**actual.data, **updates}
        aviso = _completar_nutrientes(combinado)
        if combinado.get("tipo") == "fertilizacion":
            for clave in (*NUTRIENTES, "nutrientes_origen"):
                updates[clave] = combinado.get(clave)

    result = (
        client.table("labores")
        .update(updates)
        .eq("id", str(labor_id))
        .eq("field_id", str(field_id))
        .execute()
    )
    if not result.data:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Labor no encontrada.")
    return _respuesta(result.data[0], aviso)


@router.delete("/labores/{labor_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_labor(
    field_id: UUID,
    labor_id: UUID,
    current_user: AuthenticatedUser = Depends(get_current_user),
) -> Response:
    """Elimina una labor del lote."""
    client = get_authenticated_supabase_client(current_user.access_token)
    _ensure_field_accessible(client, field_id)
    result = (
        client.table("labores")
        .delete()
        .eq("id", str(labor_id))
        .eq("field_id", str(field_id))
        .execute()
    )
    if not result.data:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Labor no encontrada.")
    return Response(status_code=status.HTTP_204_NO_CONTENT)


@router.get("/balance-nutrientes", response_model=BalanceNutrientesResponse)
def balance_nutrientes(
    field_id: UUID,
    current_user: AuthenticatedUser = Depends(get_current_user),
    hoy: date = Depends(get_hoy),
) -> BalanceNutrientesResponse:
    """Balance estimado de nitrógeno y fósforo del lote en las últimas campañas (kg/ha)."""
    client = get_authenticated_supabase_client(current_user.access_token)
    _ensure_field_accessible(client, field_id)
    campanas = client.table("campaigns").select("*").eq("field_id", str(field_id)).execute().data or []
    labores = (
        client.table("labores")
        .select("*")
        .eq("field_id", str(field_id))
        .eq("tipo", "fertilizacion")
        .execute()
        .data
        or []
    )
    return BalanceNutrientesResponse(field_id=field_id, **calcular_balance(campanas, labores, hoy))
