"""Cliente de conexión a Supabase para el backend FastAPI."""

import httpx
from fastapi import HTTPException, status
from supabase import Client, ClientOptions, create_client
from supabase_auth.errors import AuthApiError

try:
    from backend.config import get_settings
except ImportError:
    from config import get_settings


def _ensure_supabase_configured() -> tuple[str, str]:
    settings = get_settings()
    if not settings.is_supabase_configured:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="Supabase no está configurado. Definí SUPABASE_URL y SUPABASE_KEY en backend/.env.",
        )
    return settings.supabase_url, settings.supabase_key


def get_supabase_client() -> Client:
    """Crea un cliente Supabase con la clave pública/anon del proyecto."""
    url, key = _ensure_supabase_configured()
    return create_client(url, key)


def get_admin_supabase_client() -> Client | None:
    """Cliente con la secret key para la API admin de Auth; ``None`` si no está configurada.

    Solo para operaciones sobre el propio usuario ya autenticado: la secret key saltea RLS.
    """
    settings = get_settings()
    url = settings.supabase_url.strip()
    clave = (settings.supabase_secret_key or "").strip()
    if not url or not clave:
        return None
    return create_client(url, clave)


def cambiar_password(access_token: str, password: str) -> None:
    """Cambia la contraseña con el token del usuario, que conserva abierta la sesión en uso.

    Va por HTTP porque ``update_user`` de supabase-py exige también el refresh token.
    """
    url, key = _ensure_supabase_configured()
    r = httpx.put(
        f"{url.rstrip('/')}/auth/v1/user",
        headers={"apikey": key, "Authorization": f"Bearer {access_token}"},
        json={"password": password},
        timeout=15.0,
    )
    if r.status_code >= 500:
        r.raise_for_status()
    if r.is_error:
        cuerpo = r.json()
        raise AuthApiError(str(cuerpo.get("msg") or "error de autenticación"), r.status_code, cuerpo.get("error_code"))


def get_authenticated_supabase_client(access_token: str) -> Client:
    """Crea un cliente Supabase autenticado con el JWT del usuario para respetar RLS."""
    url, key = _ensure_supabase_configured()
    options = ClientOptions(headers={"Authorization": f"Bearer {access_token}"})
    return create_client(url, key, options=options)
