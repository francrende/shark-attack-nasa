"""Esquemas Pydantic del contrato API (Auth, Campos, Campañas, Telemetría NASA y Simulación)."""

from __future__ import annotations

from datetime import date, datetime
from typing import Annotated, Any, Literal
from uuid import UUID

from pydantic import BaseModel, BeforeValidator, ConfigDict, EmailStr, Field, field_validator, model_validator

from services.periodo_lluvia import FUENTE_TOTAL_MENSUAL, fin_de_mes, normalizar_fuente


# ---------------------------------------------------------------------------
# Telemetría NASA
# ---------------------------------------------------------------------------

RiesgoTermico = Literal["bajo", "medio", "alto", "critico"]
NivelRiesgo = Literal["bajo", "medio", "alto", "critico"]
Severidad = Literal["baja", "media", "alta"]
Campana = Literal["invierno", "verano"]
ObjetivoProductor = Literal["resiliencia_hidroclimatica", "conservacion_suelo", "equilibrio"]

# Espejo de services/rotation_matrix.ALL_CROPS + valores neutros (test de paridad en routers/test_simulate.py).
CULTIVOS_VALIDOS: tuple[str, ...] = (
    "trigo",
    "cebada",
    "vicia_cobertura",
    "avena_cobertura",
    "camelina",
    "maiz_temprano",
    "maiz_tardio",
    "soja_primera",
    "soja_segunda",
    "girasol",
    "sorgo",
)
CULTIVO_ANTERIOR_NEUTRO: tuple[str, ...] = ("ninguno", "barbecho", "sin_cultivo")


class TelemetriaNasa(BaseModel):
    """Bloque ``telemetria_nasa`` de la respuesta de ``POST /api/v1/simulate`` (dato satelital real)."""

    fecha_ultimo_dato_valido: date
    indice_humedad_radicular_pct: float
    indice_humedad_superficial_pct: float
    tendencia_humedad_15d_pct: float
    anomalia_lluvia_90d_pct: float
    frecuencia_tormentas_extremas_90d: int
    riesgo_termico_verano: RiesgoTermico


# ---------------------------------------------------------------------------
# Auth & Perfil
# ---------------------------------------------------------------------------

class AuthRegisterRequest(BaseModel):
    email: EmailStr
    password: str = Field(min_length=6, max_length=128)
    nombre: str = Field(default="", max_length=120)


class AuthLoginRequest(BaseModel):
    email: EmailStr
    password: str = Field(min_length=1, max_length=128)


PAMPEAN_PROVINCE_IDS = (
    "buenos_aires",
    "cordoba",
    "santa_fe",
    "entre_rios",
    "la_pampa",
)


class UserProfileResponse(BaseModel):
    id: UUID
    email: EmailStr | None = None
    nombre: str | None = None
    # None = el usuario aún no completó el filtro inicial de provincias.
    provincias: list[str] | None = None
    created_at: datetime | None = None


class ProfileProvincesUpdate(BaseModel):
    """Body de ``PATCH /api/v1/auth/me/provinces`` (Región Pampeana habilitada)."""

    provincias: list[str]

    @field_validator("provincias")
    @classmethod
    def check_provincias(cls, value: list[str]) -> list[str]:
        unique = list(dict.fromkeys(value))  # deduplica preservando orden
        if not unique:
            raise ValueError("Debe seleccionar al menos una provincia.")
        invalid = [p for p in unique if p not in PAMPEAN_PROVINCE_IDS]
        if invalid:
            raise ValueError(
                "Provincias no habilitadas: "
                + ", ".join(invalid)
                + ". Habilitadas: "
                + ", ".join(PAMPEAN_PROVINCE_IDS)
                + "."
            )
        return unique


class UserUpdateRequest(BaseModel):
    """Body de ``PATCH /api/v1/auth/me``: solo los campos que cambian."""

    model_config = ConfigDict(extra="forbid")

    nombre: str | None = Field(default=None, max_length=120)
    email: EmailStr | None = None
    password: str | None = Field(default=None, min_length=6, max_length=128)

    @field_validator("nombre")
    @classmethod
    def check_nombre(cls, value: str | None) -> str | None:
        if value is None:
            return None
        limpio = value.strip()
        if not limpio:
            raise ValueError("El nombre no puede quedar vacío.")
        return limpio

    def cambios(self) -> dict[str, str]:
        """Campos enviados con valor (los ``null`` no cuentan como cambio)."""
        return self.model_dump(exclude_none=True)


class AuthResponse(BaseModel):
    access_token: str | None = None
    refresh_token: str | None = None
    token_type: str = "bearer"
    user: UserProfileResponse
    requiere_confirmacion_email: bool = False


# ---------------------------------------------------------------------------
# Campos / Lotes
# ---------------------------------------------------------------------------

def _validate_polygon_coords(
    value: list[list[float]] | None,
) -> list[list[float]] | None:
    if value is None:
        return None
    if len(value) < 3:
        raise ValueError("El polígono debe tener al menos 3 vértices.")
    for point in value:
        if len(point) != 2:
            raise ValueError("Cada vértice del polígono debe ser [lat, lon].")
        lat, lon = point
        if not (-90.0 <= lat <= 90.0) or not (-180.0 <= lon <= 180.0):
            raise ValueError("Coordenadas de vértice fuera de rango válido.")
    return value


class FieldCreate(BaseModel):
    nombre: str = Field(min_length=1, max_length=120)
    lat: float = Field(ge=-90.0, le=90.0)
    lon: float = Field(ge=-180.0, le=180.0)
    hectareas: float | None = Field(default=None, gt=0)
    polygon: list[list[float]] | None = None

    @field_validator("polygon")
    @classmethod
    def check_polygon(
        cls, value: list[list[float]] | None
    ) -> list[list[float]] | None:
        return _validate_polygon_coords(value)


class FieldUpdate(BaseModel):
    nombre: str | None = Field(default=None, min_length=1, max_length=120)
    lat: float | None = Field(default=None, ge=-90.0, le=90.0)
    lon: float | None = Field(default=None, ge=-180.0, le=180.0)
    hectareas: float | None = Field(default=None, gt=0)
    polygon: list[list[float]] | None = None

    @field_validator("polygon")
    @classmethod
    def check_polygon(
        cls, value: list[list[float]] | None
    ) -> list[list[float]] | None:
        return _validate_polygon_coords(value)


class FieldResponse(BaseModel):
    id: UUID
    user_id: UUID
    nombre: str
    lat: float
    lon: float
    hectareas: float | None = None
    polygon: list[list[float]] | None = None
    # Suelo propio del campo
    ph: float | None = None
    limo_pct: float | None = None
    arena_pct: float | None = None
    arcilla_pct: float | None = None
    textura_predominante: str | None = None
    carbono_organico_g_kg: float | None = None
    materia_organica_g_kg: float | None = None
    suelo_fuente: str | None = None
    suelo_advertencias: list[str] = Field(default_factory=list)
    suelo_localidad_fallback: str | None = None
    suelo_distancia_fuente_km: float | None = None
    reintentar_soilgrids: bool = True
    # Topografía propia del campo
    elevacion_m: float | None = None
    pendiente_terreno_pct: float | None = None
    fuente_elevacion: str | None = None
    topo_fuente: str | None = None
    topo_advertencias: list[str] = Field(default_factory=list)
    topo_localidad_fallback: str | None = None
    topo_distancia_fuente_km: float | None = None
    reintentar_srtm: bool = True
    # BACK-28: departamento MAGyP de referencia (ML-17); None fuera de cobertura o en campos viejos
    departamento_codigo: str | None = None
    departamento_nombre: str | None = None
    departamento_provincia: str | None = None
    departamento_distancia_km: float | None = None
    created_at: datetime
    # BACK-25: hay un reintento en segundo plano de ISRIC/SRTM para este campo. Mientras sea
    # true, el frontend consulta GET /fields/{id} cada 30 s para ver si llegó el dato real.
    reintento_en_curso: bool = False

    @field_validator("suelo_advertencias", "topo_advertencias", mode="before")
    @classmethod
    def _coerce_advertencias(cls, value: Any) -> list[str]:
        if value is None:
            return []
        return [str(item) for item in value]

    @field_validator("reintentar_soilgrids", "reintentar_srtm", mode="before")
    @classmethod
    def _coerce_retry_flag(cls, value: Any) -> bool:
        if value is None:
            return True
        return bool(value)


# ---------------------------------------------------------------------------
# Campañas e Historial de Cultivos
# ---------------------------------------------------------------------------

CampanaTipo = Literal["invierno", "verano"]


class CampaignCreate(BaseModel):
    campana: CampanaTipo
    cultivo: str = Field(min_length=1, max_length=80)
    fecha_inicio: date
    fecha_fin: date | None = None
    rinde_kg_ha: float | None = Field(default=None, ge=0)
    resultado_notas: str | None = Field(default=None, max_length=1000)
    simulacion_json: dict[str, Any] | None = None
    cultivar: str | None = Field(default=None, max_length=120)

    @model_validator(mode="after")
    def _cosecha_despues_de_siembra(self) -> "CampaignCreate":
        # BACK-30: fecha_inicio es la siembra y fecha_fin la cosecha (cierre de la campaña).
        if self.fecha_fin is not None and self.fecha_fin < self.fecha_inicio:
            raise ValueError("La fecha de cosecha no puede ser anterior a la de siembra.")
        return self


class CampaignUpdate(BaseModel):
    campana: CampanaTipo | None = None
    cultivo: str | None = Field(default=None, min_length=1, max_length=80)
    fecha_inicio: date | None = None
    fecha_fin: date | None = None
    rinde_kg_ha: float | None = Field(default=None, ge=0)
    resultado_notas: str | None = Field(default=None, max_length=1000)
    simulacion_json: dict[str, Any] | None = None
    cultivar: str | None = Field(default=None, max_length=120)


class CampaignResponse(BaseModel):
    id: UUID
    field_id: UUID
    user_id: UUID
    campana: CampanaTipo
    cultivo: str
    fecha_inicio: date
    fecha_fin: date | None = None
    rinde_kg_ha: float | None = None
    resultado_notas: str | None = None
    simulacion_json: dict[str, Any] | None = None
    cultivar: str | None = None
    created_at: datetime


# ---------------------------------------------------------------------------
# Labores y balance de nutrientes del lote (módulo de gestión)
# ---------------------------------------------------------------------------

LaborTipo = Literal["siembra", "fertilizacion", "pulverizacion", "labranza", "riego", "cosecha", "otra"]
LaborUnidad = Literal["kg_ha", "l_ha", "t_ha", "mm", "otra"]
NutrientesOrigen = Literal["usuario", "catalogo"]

_KG_NUTRIENTE = {"ge": 0, "le": 2000}


class LaborCreate(BaseModel):
    model_config = ConfigDict(extra="forbid")

    fecha: date
    tipo: LaborTipo
    campaign_id: UUID | None = None
    producto: str | None = Field(default=None, max_length=120)
    dosis: float | None = Field(default=None, ge=0, le=100_000)
    unidad: LaborUnidad | None = None
    n_kg_ha: float | None = Field(default=None, **_KG_NUTRIENTE)
    p_kg_ha: float | None = Field(default=None, **_KG_NUTRIENTE)
    k_kg_ha: float | None = Field(default=None, **_KG_NUTRIENTE)
    s_kg_ha: float | None = Field(default=None, **_KG_NUTRIENTE)
    notas: str | None = Field(default=None, max_length=1000)
    extra: dict[str, Any] = Field(default_factory=dict)


class LaborUpdate(BaseModel):
    model_config = ConfigDict(extra="forbid")

    fecha: date | None = None
    tipo: LaborTipo | None = None
    campaign_id: UUID | None = None
    producto: str | None = Field(default=None, max_length=120)
    dosis: float | None = Field(default=None, ge=0, le=100_000)
    unidad: LaborUnidad | None = None
    n_kg_ha: float | None = Field(default=None, **_KG_NUTRIENTE)
    p_kg_ha: float | None = Field(default=None, **_KG_NUTRIENTE)
    k_kg_ha: float | None = Field(default=None, **_KG_NUTRIENTE)
    s_kg_ha: float | None = Field(default=None, **_KG_NUTRIENTE)
    notas: str | None = Field(default=None, max_length=1000)
    extra: dict[str, Any] | None = None


class LaborResponse(BaseModel):
    id: UUID
    field_id: UUID
    user_id: UUID
    campaign_id: UUID | None = None
    fecha: date
    tipo: LaborTipo
    producto: str | None = None
    dosis: float | None = None
    unidad: LaborUnidad | None = None
    n_kg_ha: float | None = None
    p_kg_ha: float | None = None
    k_kg_ha: float | None = None
    s_kg_ha: float | None = None
    # "catalogo" = calculados a partir del producto y la dosis; "usuario" = cargados a mano.
    nutrientes_origen: NutrientesOrigen | None = None
    notas: str | None = None
    extra: dict[str, Any] = Field(default_factory=dict)
    importacion_id: UUID | None = None
    created_at: datetime
    # No se guarda: avisa al crear o editar si no se pudieron calcular los nutrientes.
    aviso: str | None = None


class BalanceCampana(BaseModel):
    campaign_id: UUID
    cultivo: str
    campana: CampanaTipo | None = None
    fecha_inicio: date
    fecha_fin: date | None = None
    rinde_kg_ha: float | None = None
    n_exportado: float
    n_aplicado: float
    n_fijado: float
    n_balance: float
    p_exportado: float
    p_aplicado: float
    p_balance: float
    fertilizacion_cargada: bool


class BalanceAcumulado(BaseModel):
    n_balance: float
    p_balance: float
    n_exportado: float
    p_exportado: float
    n_aplicado: float
    p_aplicado: float
    n_fijado: float


class CampanaExcluida(BaseModel):
    campaign_id: UUID
    cultivo: str
    motivo: str


class BalanceNutrientesResponse(BaseModel):
    """Balance estimado de N y P del lote (kg/ha): aplicado + fijado − exportado."""

    field_id: UUID
    desde: date
    hasta: date
    campanas: list[BalanceCampana]
    acumulado: BalanceAcumulado
    fertilizacion_cargada: bool
    campanas_excluidas: list[CampanaExcluida]
    explicacion: str
    advertencias: list[str]
    fuentes: list[str]


# ---------------------------------------------------------------------------
# Registros del lote: análisis de suelo, humedad, lluvias, gastos y registro libre
# ---------------------------------------------------------------------------

P_METODOS = ("bray_1", "olsen", "mehlich_3", "otro")
CATEGORIAS_GASTO = (
    "semilla", "fertilizante", "agroquimicos", "labores", "cosecha", "flete",
    "comercializacion", "arrendamiento", "seguro", "estructura", "otros",
)
PMetodo = Literal["bray_1", "olsen", "mehlich_3", "otro"]
TipoHumedad = Literal["volumetrica", "gravimetrica"]
CategoriaGasto = Literal[
    "semilla", "fertilizante", "agroquimicos", "labores", "cosecha", "flete",
    "comercializacion", "arrendamiento", "seguro", "estructura", "otros",
]
Moneda = Literal["ARS", "USD"]


class _RegistroLoteBase(BaseModel):
    """Columnas comunes de los registros del lote. Los campos desconocidos van a ``extra``."""

    model_config = ConfigDict(extra="allow")

    fecha: date
    campaign_id: UUID | None = None
    notas: str | None = Field(default=None, max_length=1000)
    extra: dict[str, Any] = Field(default_factory=dict)

    @model_validator(mode="after")
    def _desconocidos_a_extra(self):
        desconocidos = self.__pydantic_extra__ or {}
        if desconocidos:
            self.extra = {**(self.extra or {}), **desconocidos}
            self.__pydantic_extra__ = {}
        return self


class _ConProfundidad(BaseModel):
    profundidad_desde_cm: float | None = Field(default=None, ge=0, le=500)
    profundidad_hasta_cm: float | None = Field(default=None, ge=0, le=500)

    @model_validator(mode="after")
    def _profundidad_ordenada(self):
        desde, hasta = self.profundidad_desde_cm, self.profundidad_hasta_cm
        if desde is not None and hasta is not None and hasta < desde:
            raise ValueError("La profundidad final no puede ser menor que la inicial.")
        return self


class AnalisisSueloCreate(_RegistroLoteBase, _ConProfundidad):
    laboratorio: str | None = Field(default=None, max_length=120)
    p_ppm: float | None = Field(default=None, ge=0, le=1000)
    p_metodo: PMetodo | None = "bray_1"
    n_nitratos_ppm: float | None = Field(default=None, ge=0, le=1000)
    materia_organica_pct: float | None = Field(default=None, ge=0, le=100)
    carbono_organico_pct: float | None = Field(default=None, ge=0, le=100)
    ph: float | None = Field(default=None, ge=0, le=14)
    k_ppm: float | None = Field(default=None, ge=0, le=10000)
    s_sulfatos_ppm: float | None = Field(default=None, ge=0, le=1000)
    zn_ppm: float | None = Field(default=None, ge=0, le=1000)
    cic_cmol_kg: float | None = Field(default=None, ge=0, le=200)
    conductividad_ds_m: float | None = Field(default=None, ge=0, le=100)


class MedicionHumedadCreate(_RegistroLoteBase, _ConProfundidad):
    humedad_pct: float | None = Field(default=None, ge=0, le=100)
    tipo_humedad: TipoHumedad | None = None
    agua_util_mm: float | None = Field(default=None, ge=0, le=2000)
    metodo: str | None = Field(default=None, max_length=80)


class LluviaCreate(_RegistroLoteBase):
    mm: float = Field(ge=0, le=500)
    # Período medido: "total_semanal" (los 7 días que terminan en la fecha), "total_mensual" (el mes
    # de la fecha) o cualquier otra fuente, que vale por un día.
    fuente: Annotated[str, BeforeValidator(normalizar_fuente)] = Field(
        default="pluviometro", min_length=1, max_length=60
    )

    @model_validator(mode="after")
    def _mes_con_fecha_de_cierre(self):
        # Misma fecha para todo el mes: cargar de nuevo el total lo reemplaza en vez de duplicarlo.
        if self.fuente == FUENTE_TOTAL_MENSUAL and self.fecha is not None:
            self.fecha = fin_de_mes(self.fecha)
        return self


class GastoCreate(_RegistroLoteBase):
    categoria: CategoriaGasto
    descripcion: str | None = Field(default=None, max_length=300)
    monto: float = Field(ge=0, le=1e12)
    moneda: Moneda
    # True: el monto es por hectárea; False: es el total del lote.
    por_hectarea: bool = False
    proveedor: str | None = Field(default=None, max_length=120)


class RegistroLibreCreate(_RegistroLoteBase):
    tipo: str = Field(min_length=1, max_length=80)
    titulo: str | None = Field(default=None, max_length=200)
    datos: dict[str, Any] = Field(default_factory=dict)


def _version_parcial(modelo: type[BaseModel], nombre: str) -> type[BaseModel]:
    """Copia de ``modelo`` con todos los campos opcionales, para los PATCH.

    Conserva rangos y validadores; un campo omitido no se toca.
    """
    import copy

    from pydantic import create_model

    campos: dict[str, Any] = {}
    for clave, info in modelo.model_fields.items():
        info_parcial = copy.deepcopy(info)
        info_parcial.default = None
        info_parcial.default_factory = None
        campos[clave] = (info.annotation | None, info_parcial)
    return create_model(nombre, __base__=modelo, **campos)


AnalisisSueloUpdate = _version_parcial(AnalisisSueloCreate, "AnalisisSueloUpdate")
MedicionHumedadUpdate = _version_parcial(MedicionHumedadCreate, "MedicionHumedadUpdate")
LluviaUpdate = _version_parcial(LluviaCreate, "LluviaUpdate")
GastoUpdate = _version_parcial(GastoCreate, "GastoUpdate")
RegistroLibreUpdate = _version_parcial(RegistroLibreCreate, "RegistroLibreUpdate")


class _RegistroLoteRespuesta(BaseModel):
    id: UUID
    field_id: UUID
    user_id: UUID
    importacion_id: UUID | None = None
    created_at: datetime


class AnalisisSueloResponse(AnalisisSueloCreate, _RegistroLoteRespuesta):
    model_config = ConfigDict(extra="ignore")


class MedicionHumedadResponse(MedicionHumedadCreate, _RegistroLoteRespuesta):
    model_config = ConfigDict(extra="ignore")


class LluviaResponse(LluviaCreate, _RegistroLoteRespuesta):
    model_config = ConfigDict(extra="ignore")


class GastoResponse(GastoCreate, _RegistroLoteRespuesta):
    model_config = ConfigDict(extra="ignore")


class RegistroLibreResponse(RegistroLibreCreate, _RegistroLoteRespuesta):
    model_config = ConfigDict(extra="ignore")


# ---------------------------------------------------------------------------
# Simulación / ML — Request (POST /api/v1/simulate)
# ---------------------------------------------------------------------------


class _Estricto(BaseModel):
    model_config = ConfigDict(extra="forbid")


class Coordenadas(_Estricto):
    lat: float = Field(ge=-90, le=90)
    lon: float = Field(ge=-180, le=180)


class SimulacionWhatIf(_Estricto):
    override_humedad_radicular_pct: float | None = Field(default=None, ge=0, le=100)
    variacion_lluvia_esperada_pct: float | None = Field(default=0, ge=-50, le=50)


class SimulateRequest(_Estricto):
    coordenadas: Coordenadas
    campana: Campana
    cultivo_anterior: str | None = None
    # Obsoleto: la respuesta analiza los tres enfoques (`analisis_objetivos`). Se sigue aceptando
    # porque el front y el back se despliegan por separado y un front viejo no debe recibir 422.
    objetivo_productor: ObjetivoProductor | None = Field(
        default=None,
        deprecated=True,
        description="Obsoleto y sin efecto: la respuesta trae los tres enfoques en `analisis_objetivos`.",
    )
    simulacion_what_if: SimulacionWhatIf | None = None
    # BACK-24: campo guardado. Con él, suelo y topografía salen de public.fields (si son reales)
    # y lo que falte se busca y se guarda. Requiere Bearer token. Sin él, todo sigue como §5.
    # BACK-28: el departamento guardado del campo define el rinde normal (ML-17).
    field_id: UUID | None = None

    @field_validator("cultivo_anterior")
    @classmethod
    def _validar_cultivo_anterior(cls, v: str | None) -> str | None:
        if v is None:
            return None
        normalizado = v.strip().lower()
        if normalizado == "":
            return None
        if normalizado not in CULTIVOS_VALIDOS + CULTIVO_ANTERIOR_NEUTRO:
            opciones = ", ".join(CULTIVOS_VALIDOS + CULTIVO_ANTERIOR_NEUTRO)
            raise ValueError(f"Cultivo anterior desconocido: {v!r}. Opciones: {opciones}")
        return normalizado


# ---------------------------------------------------------------------------
# Response
# ---------------------------------------------------------------------------


class Ubicacion(BaseModel):
    lat: float
    lon: float


class TopografiaSrtmOut(BaseModel):
    elevacion_m: float
    pendiente_terreno_pct: float
    riesgo_erosion_escorrentia: NivelRiesgo


class PerfilSueloOut(BaseModel):
    textura_predominante: str
    arcilla_pct: float
    carbono_organico_g_kg: float
    condicion_rotacion_previa: str


class AnomaliaDetectada(BaseModel):
    tipo: str
    severidad: Severidad
    evidencia: str


class SubScores(BaseModel):
    hidroclimatico: float
    suelo: float


class PeorEscenario(BaseModel):
    anio: int
    score: float
    frecuencia_tormentas_extremas: int
    frecuencia_estres_termico: int
    frecuencia_riesgo_helada: int


class RindeKgHaOut(BaseModel):
    """ML-17: rinde del departamento de referencia en kg/ha (redondeado a 50).

    En los cultivos que no anticipan diferencias, ``esperado`` es el rinde normal y el rango es
    el histórico del cultivo. Sin dato, los valores son ``None`` y ``motivo_sin_dato`` dice por qué.
    """

    esperado: float | None = None
    anio_malo: float | None = None
    anio_bueno: float | None = None
    normal: float | None = None
    motivo_sin_dato: str | None = None


class PrecioGranoOut(BaseModel):
    usd_t: float
    fecha: date
    fuente: Literal["sio", "informe"]
    puerto: str | None = Field(default=None, description="Solo en el precio de hoy.")
    entrega: str | None = Field(default=None, description="Mes de la cosecha (AAAA-MM), solo en el precio a cosecha.")


class MargenConPrecioOut(BaseModel):
    """Margen bruto en USD/ha con un precio, redondeado a 5. No incluye alquiler."""

    precio: PrecioGranoOut
    esperado_usd_ha: float
    anio_malo_usd_ha: float | None = None
    anio_bueno_usd_ha: float | None = None
    precio_soja_usd_t: float | None = Field(default=None, description="Para pasar el alquiler a dólares.")


class MargenOut(BaseModel):
    """Margen bruto estimado del cultivo. Sin dato, ``motivo_sin_dato`` dice por qué."""

    a_cosecha: MargenConPrecioOut | None = None
    hoy: MargenConPrecioOut | None = None
    alquiler_referencia_qq_soja_ha: float | None = Field(
        default=None, description="Alquiler de referencia de la región, en quintales de soja por hectárea y por año."
    )
    alquiler_proporcion: float = Field(default=1.0, description="Parte del alquiler anual que paga este cultivo.")
    comercializacion_usd_t: float | None = Field(default=None, description="Cosecha, flete y venta, por tonelada.")
    gastos_directos_usd_ha: float | None = Field(default=None, description="Labores e insumos.")
    costos_region: str | None = None
    costos_edicion: str | None = Field(default=None, description="Edición del informe de costos (AAAA-MM).")
    motivo_sin_dato: str | None = None
    advertencias: list[str] = Field(default_factory=list)


class CamposDistribucionPredictiva(BaseModel):
    """ML-16: distribución predictiva con el error real del modelo (CONTEXT §4.8). Todo opcional."""

    prob_anio_malo: float | None = Field(
        default=None, ge=0, le=1,
        description="Probabilidad de rinde 15% o más bajo lo normal. None si el cultivo no anticipa diferencias.",
    )
    prob_anio_malo_tipica: float | None = Field(
        default=None, ge=0, le=1, description="Frecuencia habitual de años malos del cultivo."
    )
    anticipa_diferencias: bool | None = Field(
        default=None, description="Si el sistema anticipa diferencias entre años para este cultivo."
    )
    puntaje_anio_malo: float | None = Field(
        default=None, description="Puntaje en un año malo (cuantil 10 con el error real). No es el P10 del ensemble."
    )
    puntaje_anio_bueno: float | None = Field(
        default=None, description="Puntaje en un año bueno (cuantil 90 con el error real). No es el P90 del ensemble."
    )
    rinde_kg_ha: RindeKgHaOut | None = None


class DistribucionHidroclimatica(CamposDistribucionPredictiva):
    promedio: float
    p10: float = Field(description="P10 del clima de los años análogos (no el peor 10% de los rindes).")
    p90: float
    anios_desfavorables: int
    anios_evaluados: int
    umbral_desfavorable: float
    peor_escenario: PeorEscenario


class DepartamentoReferenciaOut(BaseModel):
    """ML-17: departamento MAGyP cuyo rinde normal se usa como referencia."""

    codigo: str
    nombre: str
    provincia: str
    distancia_km: float


class FaseEnsoOut(BaseModel):
    """Fase ENSO con la que se eligieron los años análogos (ML-12)."""

    fase: Literal["nina", "neutro", "nino"]
    oni: float
    anios_analogos_desde: int


class RecomendacionPrincipal(BaseModel):
    cultivo: str
    secuencia_sugerida: str
    score_final: float
    sub_scores: SubScores
    distribucion_hidroclimatica: DistribucionHidroclimatica | None = None
    rinde_kg_ha: RindeKgHaOut | None = None  # ML-17
    perfil_mercado: str
    factores_clave_ml: list[str]
    explicacion: str


class PuntajePorObjetivo(BaseModel):
    """Puntaje final del cultivo con los pesos (clima, suelo) de cada enfoque."""

    resiliencia_hidroclimatica: float
    equilibrio: float
    conservacion_suelo: float


class AnalisisObjetivoOut(BaseModel):
    """Mejor cultivo sembrable de un enfoque. ML-28 va a sumar el enfoque ``mayor_margen``."""

    objetivo: ObjetivoProductor
    cultivo: str
    score_final: float
    riesgo: NivelRiesgo
    rinde_kg_ha: RindeKgHaOut | None = None
    es_recomendado: bool = Field(description="Si coincide con el cultivo de `recomendacion_principal`.")


class ItemRanking(CamposDistribucionPredictiva):
    cultivo: str
    score_final: float = Field(description="Puntaje con igual peso para clima y suelo (enfoque de equilibrio).")
    puntaje_por_objetivo: PuntajePorObjetivo | None = None
    riesgo: NivelRiesgo
    # ML-16: aptitud frente al agua y el clima y aporte al suelo de cada cultivo (no solo del ganador)
    sub_scores: SubScores | None = None
    fuera_de_ventana_siembra: bool = False  # ML-7: la siembra de este cultivo ya terminó
    # ML-11: por qué hoy no se puede sembrar (lote ocupado por el antecesor o siembra terminada);
    # None si se puede. Los no sembrables van al final del ranking.
    motivo_no_sembrable: str | None = None
    score_hidroclimatico_p10: float | None = None
    anios_desfavorables: int | None = None
    anios_evaluados: int | None = None
    margen: MargenOut | None = None


class ValidacionLocal(BaseModel):
    nota_resolucion_satelital: str
    brechas_informacion: list[str]
    recomendacion_experto: str


class MesCobertura(BaseModel):
    mes: int
    nombre: str
    estado: str


class Cobertura12Meses(BaseModel):
    meses_suelo_desnudo: int
    calendario: list[MesCobertura]


class EstrategiaRotacion(BaseModel):
    estrategia_id: str
    titulo: str
    cultivo_evaluado: str
    secuencia_anual: str
    score_final: float
    s_hidroclimatico: float
    s_suelo: float
    riesgo_erosion_suelo: str
    meses_suelo_desnudo: int
    reduccion_suelo_desnudo_vs_testigo: int
    resumen_beneficios_riesgos: str


class SimulateResponse(BaseModel):
    model_config = ConfigDict(json_schema_extra={"description": "Respuesta de POST /api/v1/simulate."})

    ubicacion: Ubicacion
    telemetria_nasa: TelemetriaNasa
    topografia_srtm: TopografiaSrtmOut
    perfil_suelo: PerfilSueloOut
    anomalias_detectadas: list[AnomaliaDetectada]
    recomendacion_principal: RecomendacionPrincipal
    analisis_objetivos: list[AnalisisObjetivoOut] = Field(
        default_factory=list,
        description="Ganador de cada enfoque: resistir el clima, equilibrio y cuidar el suelo.",
    )
    resumen_objetivos: str = Field(
        default="", description="Qué se gana y qué se resigna con cada enfoque, en lenguaje de productor."
    )
    ranking_cultivos: list[ItemRanking]
    precio_para_comparar: Literal["a_cosecha", "hoy"] | None = Field(
        default=None,
        description="Precio con el que se comparan los márgenes: el mismo tipo para todos los cultivos.",
    )
    validacion_local_requerida: ValidacionLocal
    cobertura_12_meses: Cobertura12Meses
    comparacion_estrategias: list[EstrategiaRotacion]
    departamento_referencia: DepartamentoReferenciaOut | None = None  # ML-17 (None fuera de cobertura)
    fase_enso: FaseEnsoOut | None = None
    advertencias: list[str] = Field(
        default_factory=list,
        description="Avisos de calidad de dato (fallbacks de SoilGrids/SRTM, propiedades faltantes).",
    )


# ---------------------------------------------------------------------------
# Telemetría Inmediata de Lote (GET /api/v1/telemetry — BACK-20)
# ---------------------------------------------------------------------------


class PerfilSueloTelemetriaOut(BaseModel):
    """Perfil edáfico 0-30 cm para lectura directa; preserva ``None`` ante fallback sin dato."""

    textura_predominante: str | None = None
    arcilla_pct: float | None = None
    arena_pct: float | None = None
    limo_pct: float | None = None
    carbono_organico_g_kg: float | None = None
    materia_organica_g_kg: float | None = None
    ph: float | None = None
    fuente: str
    localidad_fallback: str | None = None
    distancia_fuente_km: float
    reintentar_soilgrids: bool = False


class TopografiaTelemetriaOut(BaseModel):
    """Elevación y pendiente reales desde SRTM o respaldo regional."""

    elevacion_m: float
    pendiente_terreno_pct: float
    fuente: str
    fuente_elevacion: str | None = None
    localidad_fallback: str | None = None
    distancia_fuente_km: float
    reintentar_srtm: bool = False


class TelemetriaNasaInfoOut(BaseModel):
    """Bloque ``telemetria_nasa`` para ``GET /api/v1/telemetry`` (tolera métricas históricas ausentes)."""

    fecha_ultimo_dato_valido: date
    indice_humedad_radicular_pct: float
    indice_humedad_superficial_pct: float
    tendencia_humedad_15d_pct: float
    anomalia_lluvia_90d_pct: float | None = None
    frecuencia_tormentas_extremas_90d: int
    riesgo_termico_verano: RiesgoTermico | None = None


class TelemetryResponse(BaseModel):
    """Respuesta de ``GET /api/v1/telemetry`` para ``Info general`` al seleccionar un campo."""

    ubicacion: Ubicacion
    telemetria_nasa: TelemetriaNasaInfoOut | None = None
    topografia_srtm: TopografiaTelemetriaOut | None = None
    perfil_suelo: PerfilSueloTelemetriaOut
    advertencias: list[str] = Field(default_factory=list)


# ---------------------------------------------------------------------------
# Seguimiento de campaña (GET /api/v1/fields/{field_id}/campaigns/{campaign_id}/seguimiento — BACK-29)
# ---------------------------------------------------------------------------

EtapaSeguimiento = Literal["previa", "en_curso", "terminado"]


class PuntoSeguimientoOut(BaseModel):
    """Un punto de la serie semanal (ML-18): lo que se esperaba con lo observado hasta ``fecha``."""

    fecha: date
    dias_observados: int
    avance: float = Field(ge=0, le=1, description="Fracción del período crítico ya observada.")
    promedio: float
    prob_anio_malo: float | None = Field(default=None, ge=0, le=1)
    puntaje_anio_malo: float | None = None
    puntaje_anio_bueno: float | None = None
    rinde_kg_ha: RindeKgHaOut | None = None


class ClimaObservadoOut(BaseModel):
    """Clima de los días ya observados del período crítico (sin topes del modelo)."""

    desde: date
    dias: int
    lluvia_mm: float
    lluvia_normal_mm: float | None = Field(
        default=None, description="Lluvia mediana de los años análogos en los mismos días."
    )
    dias_calor: int = Field(description="Días con más de 34 °C.")
    heladas: int = Field(description="Días con menos de 2 °C.")
    tormentas: int = Field(description="Días con más de 50 mm.")


class FaseEnsoSiembraOut(BaseModel):
    fase: Literal["nina", "neutro", "nino"]
    oni: float


class SeguimientoResponse(BaseModel):
    """Cómo viene una campaña ya sembrada (ML-18 / BACK-29)."""

    campana_id: UUID
    cultivo: str
    campana: Campana
    fecha_siembra: date
    etapa: EtapaSeguimiento
    inicio_periodo_critico: date
    fin_periodo_critico: date
    dias_observados: int
    dias_periodo_critico: int
    fecha_ultimo_dato: date
    serie: list[PuntoSeguimientoOut]
    observado: ClimaObservadoOut | None = None
    prob_anio_malo_tipica: float | None = Field(default=None, ge=0, le=1)
    anticipa_diferencias: bool | None = None
    rinde_normal_kg_ha: float | None = None
    fase_enso_siembra: FaseEnsoSiembraOut | None = None
    departamento_referencia: DepartamentoReferenciaOut | None = None
    anios_analogos: int
    rango_por_avance: bool = Field(
        description="True si el rango usa la distribución medida para este avance (se achica al avanzar)."
    )
    calculado_el: date
    advertencias: list[str] = Field(default_factory=list)
    precio_hoy: PrecioGranoOut | None = Field(
        default=None, description="Precio actual del cultivo sembrado. None si la campaña ya se cerró o no hay precio."
    )


# ---------------------------------------------------------------------------
# Historial del lote por campaña (GET /api/v1/historial — BACK-31)
# ---------------------------------------------------------------------------


class RindeZonaOut(BaseModel):
    """Rinde MAGyP del departamento en una campaña, contra su rinde normal (tendencia)."""

    cultivo: str = Field(description="Cultivo MAGyP: trigo, cebada, maiz, soja_primera, soja_segunda, girasol, sorgo.")
    rinde_kg_ha: float
    normal_kg_ha: float | None = None
    vs_normal_pct: int | None = None


class CosechaLoteOut(BaseModel):
    """Campaña guardada del lote (``public.campaigns``)."""

    id: str
    cultivo: str
    fecha_siembra: date
    fecha_cosecha: date | None = None
    rinde_kg_ha: float | None = None
    en_curso: bool


class CampanaHistorialOut(BaseModel):
    anio: int = Field(description="Año de inicio de la campaña agrícola (julio a junio).")
    etiqueta: str = Field(description='Rótulo de la campaña, por ejemplo "2022/23".')
    completa: bool = Field(description="False para la campaña en curso o con meses sin dato.")
    meses_con_dato: int
    lluvia_mm: float | None = None
    lluvia_vs_normal_pct: int | None = Field(
        default=None, description="Desvío contra lo normal; en la campaña en curso, solo de los meses completos."
    )
    lluvia_comparada_hasta: str | None = Field(
        default=None, description='Campaña en curso: último mes completo comparado, "AAAA-MM".'
    )
    agua_raices_promedio_pct: int | None = None
    mes_mas_seco: str | None = Field(default=None, description='Mes con menos agua en raíces, "AAAA-MM".')
    agua_raices_mes_mas_seco_pct: int | None = None
    agua_raices_mes_mas_seco_normal_pct: int | None = None
    rinde_zona: list[RindeZonaOut] = Field(default_factory=list)
    cosechas_lote: list[CosechaLoteOut] = Field(default_factory=list)


class NormalesHistorialOut(BaseModel):
    lluvia_mm: float | None = None
    agua_raices_pct: int | None = None
    campanas_completas: int


class MesSatelitalOut(BaseModel):
    mes: str = Field(description='Mes calendario, "AAAA-MM".')
    completo: bool = Field(description="False para el mes en curso o con días sin dato.")
    lluvia_mm: float | None = None
    lluvia_normal_mm: float | None = Field(default=None, description="Promedio de ese mes en los años anteriores.")
    agua_raices_pct: int | None = None
    agua_raices_normal_pct: int | None = None


class HistorialResponse(BaseModel):
    """Información histórica real del lote por campaña agrícola (BACK-31)."""

    ubicacion: Ubicacion
    departamento_referencia: DepartamentoReferenciaOut | None = None
    normales: NormalesHistorialOut
    campanas: list[CampanaHistorialOut]
    ultimos_meses: list[MesSatelitalOut] = Field(
        default_factory=list, description="Últimos 12 meses, del más viejo al actual. Solo meses con dato."
    )
    advertencias: list[str] = Field(default_factory=list)


# ---------------------------------------------------------------------------
# Ficha del lote (GET /api/v1/fields/{field_id}/ficha)
# ---------------------------------------------------------------------------


class ResumenSuelo(BaseModel):
    ultimo_analisis: AnalisisSueloResponse | None = None
    analisis: list[AnalisisSueloResponse]


class LluviaMensual(BaseModel):
    mes: str  # "AAAA-MM"
    mm: float


class ResumenLluvias(BaseModel):
    # None = no hay registros en ese período (no es lo mismo que 0 mm).
    mm_ultimos_30_dias: float | None = None
    mm_campana_en_curso: float | None = None
    por_mes: list[LluviaMensual]
    fecha_ultimo_registro: date | None = None
    ultimas: list[LluviaResponse]


class TotalGasto(BaseModel):
    campaign_id: UUID | None = None
    moneda: Moneda
    categoria: CategoriaGasto
    # None = falta la superficie del lote para pasar entre total y por hectárea.
    total_lote: float | None = None
    por_ha: float | None = None
    cantidad: int


class ResumenGastos(BaseModel):
    totales: list[TotalGasto]
    ultimos: list[GastoResponse]


class ResumenRegistros(BaseModel):
    por_tipo: dict[str, int]
    ultimos: list[RegistroLibreResponse]


class ItemCarga(BaseModel):
    """Un dato que conviene tener cargado en el lote, y si ya está."""

    codigo: Literal["superficie", "analisis_suelo", "campanas", "rindes", "labores", "lluvias", "gastos"]
    titulo: str
    # Por qué conviene cargarlo (pendiente) o vacío si ya está.
    detalle: str | None = None
    completo: bool


class FichaLoteResponse(BaseModel):
    """Todo lo cargado de un lote en una sola respuesta, sin llamar a servicios externos."""

    lote: FieldResponse
    campanas: list[CampaignResponse]
    campana_en_curso: CampaignResponse | None = None
    labores: list[LaborResponse]
    balance_nutrientes: BalanceNutrientesResponse
    suelo: ResumenSuelo
    humedad: list[MedicionHumedadResponse]
    lluvias: ResumenLluvias
    gastos: ResumenGastos
    registros: ResumenRegistros
    cantidades: dict[str, int]
    # Las frases de los ítems pendientes de ``carga``.
    datos_faltantes: list[str]
    carga: list[ItemCarga]
    advertencias: list[str]


# ---------------------------------------------------------------------------
# Importador de planillas (módulo de gestión)
# ---------------------------------------------------------------------------

TipoImportacion = Literal["analisis_suelo", "mediciones_humedad", "lluvias", "gastos", "labores", "registros"]
# estructurada: detección por nombres de columna. libre: un modelo de lenguaje propone tipo y columnas.
ModoImportacion = Literal["estructurada", "libre"]
ConfianzaInterpretacion = Literal["alta", "media", "baja"]
EstadoImportacion = Literal["vista_previa", "confirmada", "deshecha"]
FormatoHoja = Literal["largo", "lluvia_diaria", "lluvia_mensual"]


class ColumnaImportacion(BaseModel):
    indice: int
    encabezado: str
    # Campo destino; None = la columna se guarda igual, en los datos adicionales del registro.
    campo: str | None = None
    # 1 = coincidencia exacta del encabezado; menos = parecida, conviene revisarla.
    confianza: float | None = None
    ejemplos: list[str] = Field(default_factory=list)


class CampoImportacion(BaseModel):
    campo: str
    etiqueta: str
    requerido: bool
    clase: str
    opciones: list[str] | None = None
    ayuda: str | None = None


class FilaMuestra(BaseModel):
    fila: int
    lote: str | None = None
    datos: dict[str, Any]


class ErrorFila(BaseModel):
    fila: int
    mensaje: str


class HojaImportacion(BaseModel):
    nombre: str
    incluir: bool = True
    tipo: TipoImportacion
    tipo_detectado: TipoImportacion
    formato: FormatoHoja
    fila_encabezado: int | None = None
    columnas: list[ColumnaImportacion]
    campos_disponibles: list[CampoImportacion]
    valores_fijos: dict[str, Any]
    faltantes: list[CampoImportacion]
    total_filas: int
    filas_validas: int
    muestra: list[FilaMuestra]
    errores: list[ErrorFila]
    errores_total: int
    avisos: list[str]
    # Solo en modo libre: lo que entendió el modelo de la hoja.
    titulo: str | None = None
    descripcion: str | None = None
    confianza: ConfianzaInterpretacion | None = None


class TipoImportacionOpcion(BaseModel):
    tipo: TipoImportacion
    etiqueta: str


class ImportacionResponse(BaseModel):
    id: UUID
    archivo_nombre: str
    estado: EstadoImportacion
    field_id: UUID | None = None
    created_at: datetime
    modo: ModoImportacion = "estructurada"
    filas_ok: int = 0
    filas_error: int = 0
    hojas: list[HojaImportacion]
    tipos_disponibles: list[TipoImportacionOpcion]
    # Lo que pasó al confirmar: cuántos registros quedaron por tipo y avisos (por ejemplo, lluvias repetidas).
    insertados: dict[str, int] = Field(default_factory=dict)
    avisos: list[str] = Field(default_factory=list)


class ImportacionResumen(BaseModel):
    id: UUID
    archivo_nombre: str
    estado: EstadoImportacion
    field_id: UUID | None = None
    tipos: list[TipoImportacion] = Field(default_factory=list)
    filas_ok: int = 0
    filas_error: int = 0
    insertados: dict[str, int] = Field(default_factory=dict)
    created_at: datetime
    confirmada_at: datetime | None = None
    deshecha_at: datetime | None = None


class RevisionHoja(BaseModel):
    model_config = ConfigDict(extra="forbid")

    nombre: str
    incluir: bool = True
    tipo: TipoImportacion | None = None
    # Índice de columna (como texto) -> campo destino, o None para guardarla en los datos adicionales.
    mapeo: dict[str, str | None] | None = None
    valores_fijos: dict[str, Any] = Field(default_factory=dict)


class RevisionImportacion(BaseModel):
    """Correcciones del usuario sobre la vista previa. Lo que no se manda queda como estaba."""

    model_config = ConfigDict(extra="forbid")

    field_id: UUID | None = None
    hojas: list[RevisionHoja] = Field(default_factory=list)
