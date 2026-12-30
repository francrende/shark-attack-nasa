"""Router y dependencias de autenticación con Supabase Auth."""

import logging
from dataclasses import dataclass
from typing import Any

from fastapi import APIRouter, Depends, HTTPException, status
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from supabase_auth.errors import AuthApiError

try:
    from backend.config import get_settings
    from backend.providers.supabase_client import (
        cambiar_password,
        get_admin_supabase_client,
        get_authenticated_supabase_client,
        get_supabase_client,
    )
    from backend.schemas import (
        AuthLoginRequest,
        AuthRegisterRequest,
        AuthResponse,
        ProfileProvincesUpdate,
        UserProfileResponse,
        UserUpdateRequest,
    )
except ImportError:
    from config import get_settings
    from providers.supabase_client import (
        cambiar_password,
        get_admin_supabase_client,
        get_authenticated_supabase_client,
        get_supabase_client,
    )
    from schemas import (
        AuthLoginRequest,
        AuthRegisterRequest,
        AuthResponse,
        ProfileProvincesUpdate,
        UserProfileResponse,
        UserUpdateRequest,
    )

logger = logging.getLogger(__name__)
router = APIRouter(prefix="/api/v1/auth", tags=["Auth"])
_bearer_scheme = HTTPBearer(auto_error=False)


@dataclass
class AuthenticatedUser:
    """Usuario autenticado extraído del JWT de Supabase."""

    id: str
    email: str | None
    nombre: str | None
    access_token: str


def _extract_user_profile(user_obj: Any) -> UserProfileResponse:
    metadata = getattr(user_obj, "user_metadata", None) or {}
    return UserProfileResponse(
        id=user_obj.id,
        email=getattr(user_obj, "email", None),
        nombre=metadata.get("nombre") or None,
        created_at=getattr(user_obj, "created_at", None),
    )


def _fallback_profile(current_user: AuthenticatedUser) -> UserProfileResponse:
    return UserProfileResponse(
        id=current_user.id,
        email=current_user.email,
        nombre=current_user.nombre,
    )


def _profile_from_row(
    row: dict[str, Any], fallback: UserProfileResponse
) -> UserProfileResponse:
    """Construye el perfil desde una fila de ``public.profiles`` con fallback seguro.

    Los valores nulos/ausentes de la fila (p. ej. ``provincias`` si la migración aún
    no se aplicó o el usuario no completó el filtro) no pisan el fallback.
    """
    provincias = row.get("provincias")
    return UserProfileResponse(
        id=row.get("id") or fallback.id,
        email=row.get("email") or fallback.email,
        nombre=row.get("nombre") or fallback.nombre,
        provincias=list(provincias) if provincias else None,
        created_at=row.get("created_at") or fallback.created_at,
    )


def _load_user_profile(
    access_token: str, fallback: UserProfileResponse
) -> UserProfileResponse:
    """Lee ``public.profiles`` (RLS del usuario) y devuelve ``UserProfileResponse``.

    Si la consulta falla o la fila no existe, devuelve ``fallback``.
    """
    try:
        client = get_authenticated_supabase_client(access_token)
        result = (
            client.table("profiles")
            .select("id, email, nombre, provincias, created_at")
            .eq("id", str(fallback.id))
            .maybe_single()
            .execute()
        )
    except Exception:
        logger.warning("No se pudo leer public.profiles; se usa el perfil de respaldo.", exc_info=True)
        return fallback

    row = getattr(result, "data", None) if result is not None else None
    if not row:
        return fallback
    return _profile_from_row(row, fallback)


def get_current_user(
    credentials: HTTPAuthorizationCredentials | None = Depends(_bearer_scheme),
) -> AuthenticatedUser:
    """Valida el Bearer token con Supabase Auth y devuelve el usuario actual."""
    if credentials is None or not credentials.credentials:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Falta el token de autenticación Bearer.",
            headers={"WWW-Authenticate": "Bearer"},
        )

    token = credentials.credentials
    client = get_supabase_client()
    try:
        user_response = client.auth.get_user(token)
    except AuthApiError as exc:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail=f"Token inválido o expirado: {exc.message}",
            headers={"WWW-Authenticate": "Bearer"},
        ) from exc
    except Exception as exc:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="No se pudo validar el token de autenticación.",
            headers={"WWW-Authenticate": "Bearer"},
        ) from exc

    user_obj = getattr(user_response, "user", None)
    if user_obj is None:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Token inválido o usuario inexistente.",
            headers={"WWW-Authenticate": "Bearer"},
        )

    metadata = getattr(user_obj, "user_metadata", None) or {}
    return AuthenticatedUser(
        id=str(user_obj.id),
        email=getattr(user_obj, "email", None),
        nombre=metadata.get("nombre") or None,
        access_token=token,
    )


@router.post("/register", response_model=AuthResponse, status_code=status.HTTP_201_CREATED)
def register(payload: AuthRegisterRequest) -> AuthResponse:
    """Registra un usuario nuevo en Supabase Auth."""
    client = get_supabase_client()
    try:
        response = client.auth.sign_up(
            {
                "email": payload.email,
                "password": payload.password,
                "options": {"data": {"nombre": payload.nombre}},
            }
        )
    except AuthApiError as exc:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=exc.message,
        ) from exc

    if response.user is None:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="No se pudo completar el registro.",
        )

    session = response.session
    return AuthResponse(
        access_token=session.access_token if session else None,
        refresh_token=session.refresh_token if session else None,
        user=_extract_user_profile(response.user),
        requiere_confirmacion_email=session is None,
    )


@router.post("/login", response_model=AuthResponse)
def login(payload: AuthLoginRequest) -> AuthResponse:
    """Inicia sesión con email y contraseña en Supabase Auth."""
    client = get_supabase_client()
    try:
        response = client.auth.sign_in_with_password(
            {"email": payload.email, "password": payload.password}
        )
    except AuthApiError as exc:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail=exc.message,
        ) from exc

    if response.user is None or response.session is None:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Credenciales inválidas.",
        )

    return AuthResponse(
        access_token=response.session.access_token,
        refresh_token=response.session.refresh_token,
        user=_load_user_profile(
            response.session.access_token, _extract_user_profile(response.user)
        ),
        requiere_confirmacion_email=False,
    )


@router.get("/me", response_model=UserProfileResponse)
def get_me(current_user: AuthenticatedUser = Depends(get_current_user)) -> UserProfileResponse:
    """Devuelve el perfil del usuario autenticado."""
    return _load_user_profile(
        current_user.access_token, _fallback_profile(current_user)
    )


@router.patch("/me/provinces", response_model=UserProfileResponse)
def update_my_provinces(
    payload: ProfileProvincesUpdate,
    current_user: AuthenticatedUser = Depends(get_current_user),
) -> UserProfileResponse:
    """Guarda el filtro inicial de provincias (Región Pampeana) del usuario."""
    fallback = _fallback_profile(current_user)
    try:
        client = get_authenticated_supabase_client(current_user.access_token)
        result = (
            client.table("profiles")
            .update({"provincias": payload.provincias})
            .eq("id", current_user.id)
            .execute()
        )
    except Exception as exc:
        logger.exception("Error al actualizar provincias del perfil.")
        raise HTTPException(
            status_code=status.HTTP_502_BAD_GATEWAY,
            detail="No fue posible guardar las provincias en el perfil.",
        ) from exc

    rows = getattr(result, "data", None) or []
    if not rows:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="No se encontró el perfil del usuario para actualizar.",
        )
    return _profile_from_row(rows[0], fallback)


# Códigos de GoTrue que tienen una respuesta HTTP propia; el resto cae en 400.
_ERRORES_AUTH_EMAIL_EN_USO = {"email_exists", "user_already_exists"}
MSG_CORREO_EN_USO = "Ese correo electrónico ya está registrado en otra cuenta."


def _http_desde_error_auth(exc: AuthApiError) -> HTTPException:
    codigo = str(exc.code or "")
    if codigo in _ERRORES_AUTH_EMAIL_EN_USO:
        return HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail=MSG_CORREO_EN_USO,
        )
    if codigo == "same_password":
        return HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
            detail="La nueva contraseña tiene que ser distinta de la actual.",
        )
    if codigo == "weak_password":
        return HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
            detail="La contraseña es demasiado débil. Use al menos 6 caracteres, combinando letras y números.",
        )
    return HTTPException(
        status_code=status.HTTP_400_BAD_REQUEST,
        detail=f"No fue posible actualizar la cuenta: {exc.message}",
    )


def _es_cuenta_demo(email: str | None) -> bool:
    demo = get_settings().demo_email.strip().casefold()
    return bool(demo) and (email or "").strip().casefold() == demo


def _correo_en_uso(admin: Any, email: str, user_id: str) -> bool:
    """La API admin de Auth no distingue un correo repetido: responde un error genérico."""
    filas = admin.table("profiles").select("id").eq("email", email).execute().data or []
    return any(str(f["id"]) != user_id for f in filas)


def _actualizar_auth(usuario: AuthenticatedUser, cambios: dict[str, str]) -> None:
    """Aplica email, contraseña y nombre en Supabase Auth.

    La contraseña se cambia con el token del usuario: con la API admin, Supabase cierra todas sus
    sesiones, incluida la que está usando. El email sí va por la API admin, para que no quede
    esperando un mail de confirmación. La contraseña va primero: si se rechaza, no cambió nada.
    """
    atributos: dict[str, Any] = {}
    if "email" in cambios:
        atributos["email"] = cambios["email"]
        atributos["email_confirm"] = True
    if "nombre" in cambios:
        atributos["user_metadata"] = {"nombre": cambios["nombre"]}

    admin = get_admin_supabase_client() if atributos else None
    if admin is None and "email" in cambios:
        logger.error("Falta SUPABASE_SECRET_KEY: no se puede cambiar el correo.")
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="El cambio de correo no está disponible en este momento.",
        )

    try:
        if admin is not None and "email" in cambios and _correo_en_uso(admin, cambios["email"], usuario.id):
            raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail=MSG_CORREO_EN_USO)
        if "password" in cambios:
            cambiar_password(usuario.access_token, cambios["password"])
        # Sin la API admin, el nombre queda igual en public.profiles, que es lo que lee GET /me.
        if admin is not None:
            admin.auth.admin.update_user_by_id(usuario.id, atributos)
    except HTTPException:
        raise
    except AuthApiError as exc:
        raise _http_desde_error_auth(exc) from exc
    except Exception as exc:
        logger.exception("Error al actualizar el usuario en Supabase Auth.")
        raise HTTPException(
            status_code=status.HTTP_502_BAD_GATEWAY,
            detail="No fue posible actualizar la cuenta en el servicio de autenticación.",
        ) from exc


@router.patch("/me", response_model=UserProfileResponse)
def update_me(
    payload: UserUpdateRequest,
    current_user: AuthenticatedUser = Depends(get_current_user),
) -> UserProfileResponse:
    """Edita nombre, email y/o contraseña del usuario autenticado."""
    cambios = payload.cambios()
    if not cambios:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="No se envió ningún dato para actualizar.",
        )

    if _es_cuenta_demo(current_user.email):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Los datos de la cuenta de demostración no se pueden cambiar.",
        )

    if "email" in cambios:
        cambios["email"] = cambios["email"].lower()  # Supabase Auth los guarda en minúsculas
    _actualizar_auth(current_user, cambios)

    fallback = UserProfileResponse(
        id=current_user.id,
        email=cambios.get("email", current_user.email),
        nombre=cambios.get("nombre", current_user.nombre),
    )
    cambios_perfil = {k: v for k, v in cambios.items() if k in ("nombre", "email")}
    if not cambios_perfil:
        return _load_user_profile(current_user.access_token, fallback)

    try:
        client = get_authenticated_supabase_client(current_user.access_token)
        result = (
            client.table("profiles")
            .update(cambios_perfil)
            .eq("id", current_user.id)
            .execute()
        )
    except Exception as exc:
        logger.exception("Error al actualizar public.profiles.")
        raise HTTPException(
            status_code=status.HTTP_502_BAD_GATEWAY,
            detail="Se actualizó la cuenta, pero no fue posible guardar el perfil. Intente de nuevo.",
        ) from exc

    rows = getattr(result, "data", None) or []
    if not rows:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="No se encontró el perfil del usuario para actualizar.",
        )
    return _profile_from_row(rows[0], fallback)
