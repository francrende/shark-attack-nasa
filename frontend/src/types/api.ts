// ============================================================================
// CONTRATOS DE DATOS API JSON (espejo de backend/schemas.py)
// ============================================================================

export interface Coordenadas {
  lat: number
  lon: number
}

export type Campana = 'invierno' | 'verano'

export type CultivoInvierno =
  | 'trigo'
  | 'cebada'
  | 'vicia_cobertura'
  | 'avena_cobertura'
  | 'camelina'

export type CultivoVerano =
  | 'maiz_temprano'
  | 'maiz_tardio'
  | 'soja_primera'
  | 'soja_segunda'
  | 'girasol'
  | 'sorgo'

export type CultivoId = CultivoInvierno | CultivoVerano

/** Antecesor del lote: un cultivo o barbecho (lote sin cultivo en la campaña anterior). */
export type CultivoAnterior = CultivoId | 'barbecho'

export type ObjetivoProductor =
  | 'resiliencia_hidroclimatica'
  | 'conservacion_suelo'
  | 'equilibrio'

export type RiesgoNivel = 'bajo' | 'medio' | 'alto' | 'critico'

export type RiesgoTermicoVerano =
  | 'bajo'
  | 'medio'
  | 'moderado'
  | 'alto'
  | 'critico'
  | 'extremo'

export interface SimulacionWhatIf {
  /** Opcional (0-100): si es null, usa el dato real de NASA POWER (GWETROOT) */
  override_humedad_radicular_pct: number | null
  /** Opcional (-50 a +50): para simular campañas más secas o más húmedas */
  variacion_lluvia_esperada_pct: number
}

export interface SimulateRequest {
  coordenadas: Coordenadas
  campana: Campana
  cultivo_anterior: CultivoAnterior
  /**
   * Obsoleto y sin efecto: la respuesta trae los tres enfoques en `analisis_objetivos`. El backend lo
   * sigue aceptando; el front ya no lo manda.
   */
  objetivo_productor?: ObjetivoProductor | null
  simulacion_what_if?: SimulacionWhatIf
  /**
   * Campo guardado del usuario (BACK-24; requiere token): suelo y topografía del servicio único de
   * datos del lote, y su departamento para el rinde normal (BACK-28). Estricto: 401 sin sesión, 404 si
   * el campo no es del usuario, 422 si las coordenadas no coinciden con las del campo.
   */
  field_id?: string | null
}

export interface TelemetriaNasa {
  fecha_ultimo_dato_valido: string
  indice_humedad_radicular_pct: number
  indice_humedad_superficial_pct: number
  anomalia_lluvia_90d_pct: number
  riesgo_termico_verano: RiesgoTermicoVerano | string
}

export interface PerfilSuelo {
  textura_predominante: string
  carbono_organico_g_kg: number
  materia_organica_g_kg?: number | null
  condicion_rotacion_previa: string
}

export interface TopografiaTelemetria {
  elevacion_m: number
  pendiente_terreno_pct: number
  fuente: string
  fuente_elevacion?: string | null
  localidad_fallback: string | null
  distancia_fuente_km: number
  reintentar_srtm?: boolean
}

export interface PerfilSueloTelemetria {
  textura_predominante: string | null
  carbono_organico_g_kg: number | null
  materia_organica_g_kg?: number | null
  condicion_rotacion_previa?: string | null
  arcilla_pct: number | null
  arena_pct: number | null
  limo_pct: number | null
  ph: number | null
  fuente: string
  localidad_fallback: string | null
  distancia_fuente_km: number
  reintentar_soilgrids?: boolean
}

export interface TelemetriaNasaInfo {
  fecha_ultimo_dato_valido: string
  indice_humedad_radicular_pct: number
  indice_humedad_superficial_pct: number
  tendencia_humedad_15d_pct?: number
  anomalia_lluvia_90d_pct: number | null
  frecuencia_tormentas_extremas_90d?: number
  riesgo_termico_verano: RiesgoTermicoVerano | string | null
}

export interface TelemetryResponse {
  ubicacion: Coordenadas
  telemetria_nasa: TelemetriaNasaInfo | null
  topografia_srtm: TopografiaTelemetria | null
  perfil_suelo: PerfilSueloTelemetria
  advertencias?: string[]
}

export interface FieldCampaign {
  id: string
  field_id: string
  user_id: string
  campana: Campana
  cultivo: string
  fecha_inicio: string
  fecha_fin: string | null
  rinde_kg_ha: number | null
  resultado_notas: string | null
  cultivar?: string | null
  created_at: string
}

/** Alta de una campaña sembrada (BACK-2: POST /api/v1/fields/{id}/campaigns). fecha_inicio = siembra. */
export interface CampaignCreateRequest {
  campana: Campana
  cultivo: string
  fecha_inicio: string
  fecha_fin?: string | null
  cultivar?: string | null
}

/** Cierre o edición de una campaña (BACK-30: PATCH). fecha_fin = cosecha; rinde_kg_ha = rinde cosechado. */
export interface CampaignUpdateRequest {
  fecha_fin?: string | null
  rinde_kg_ha?: number | null
  resultado_notas?: string | null
  cultivar?: string | null
}

// ============================================================================
// LABORES Y BALANCE DE NUTRIENTES DEL LOTE (BACK-34, módulo de gestión)
// ============================================================================

export type LaborTipo =
  | 'siembra'
  | 'fertilizacion'
  | 'pulverizacion'
  | 'labranza'
  | 'riego'
  | 'cosecha'
  | 'otra'

export type LaborUnidad = 'kg_ha' | 'l_ha' | 't_ha' | 'mm' | 'otra'

/** Alta de una labor (POST /api/v1/fields/{id}/labores). Nutrientes en kg/ha de elemento puro. */
export interface LaborCreateRequest {
  fecha: string
  tipo: LaborTipo
  campaign_id?: string | null
  producto?: string | null
  dosis?: number | null
  unidad?: LaborUnidad | null
  n_kg_ha?: number | null
  p_kg_ha?: number | null
  k_kg_ha?: number | null
  s_kg_ha?: number | null
  notas?: string | null
  extra?: Record<string, unknown>
}

/** Edición parcial de una labor (PATCH). */
export type LaborUpdateRequest = Partial<LaborCreateRequest>

export interface Labor {
  id: string
  field_id: string
  user_id: string
  campaign_id: string | null
  fecha: string
  tipo: LaborTipo
  producto: string | null
  dosis: number | null
  unidad: LaborUnidad | null
  n_kg_ha: number | null
  p_kg_ha: number | null
  k_kg_ha: number | null
  s_kg_ha: number | null
  /** 'catalogo' = calculados con el producto y la dosis; 'usuario' = cargados a mano. */
  nutrientes_origen: 'usuario' | 'catalogo' | null
  notas: string | null
  extra: Record<string, unknown>
  importacion_id: string | null
  created_at: string
  /** Solo al crear o editar: por qué no se pudieron calcular los nutrientes. */
  aviso: string | null
}

export interface BalanceCampana {
  campaign_id: string
  cultivo: string
  campana: Campana | null
  fecha_inicio: string
  fecha_fin: string | null
  rinde_kg_ha: number | null
  n_exportado: number
  n_aplicado: number
  n_fijado: number
  n_balance: number
  p_exportado: number
  p_aplicado: number
  p_balance: number
  fertilizacion_cargada: boolean
}

export interface BalanceAcumulado {
  n_balance: number
  p_balance: number
  n_exportado: number
  p_exportado: number
  n_aplicado: number
  p_aplicado: number
  n_fijado: number
}

/** GET /api/v1/fields/{id}/balance-nutrientes: aplicado + fijado − exportado, en kg/ha. */
export interface BalanceNutrientesResponse {
  field_id: string
  desde: string
  hasta: string
  campanas: BalanceCampana[]
  acumulado: BalanceAcumulado
  fertilizacion_cargada: boolean
  campanas_excluidas: { campaign_id: string; cultivo: string; motivo: string }[]
  explicacion: string
  advertencias: string[]
  fuentes: string[]
}

// ============================================================================
// REGISTROS DEL LOTE Y FICHA (BACK-37, módulo de gestión)
// ============================================================================

/** Columnas comunes de los registros del lote. Los campos desconocidos van a `extra`. */
interface RegistroLoteBase {
  fecha: string
  campaign_id?: string | null
  notas?: string | null
  extra?: Record<string, unknown>
}

interface RegistroLoteGuardado {
  id: string
  field_id: string
  user_id: string
  importacion_id: string | null
  created_at: string
}

export type PMetodo = 'bray_1' | 'olsen' | 'mehlich_3' | 'otro'
export type TipoHumedad = 'volumetrica' | 'gravimetrica'
export type CategoriaGasto =
  | 'semilla'
  | 'fertilizante'
  | 'agroquimicos'
  | 'labores'
  | 'cosecha'
  | 'flete'
  | 'comercializacion'
  | 'arrendamiento'
  | 'seguro'
  | 'estructura'
  | 'otros'
export type Moneda = 'ARS' | 'USD'

/** /api/v1/fields/{id}/analisis-suelo */
export interface AnalisisSueloCreateRequest extends RegistroLoteBase {
  profundidad_desde_cm?: number | null
  profundidad_hasta_cm?: number | null
  laboratorio?: string | null
  p_ppm?: number | null
  p_metodo?: PMetodo | null
  n_nitratos_ppm?: number | null
  materia_organica_pct?: number | null
  carbono_organico_pct?: number | null
  ph?: number | null
  k_ppm?: number | null
  s_sulfatos_ppm?: number | null
  zn_ppm?: number | null
  cic_cmol_kg?: number | null
  conductividad_ds_m?: number | null
}

/** /api/v1/fields/{id}/humedad */
export interface MedicionHumedadCreateRequest extends RegistroLoteBase {
  profundidad_desde_cm?: number | null
  profundidad_hasta_cm?: number | null
  humedad_pct?: number | null
  tipo_humedad?: TipoHumedad | null
  agua_util_mm?: number | null
  metodo?: string | null
}

/** /api/v1/fields/{id}/lluvias. Cargar otra lluvia con la misma fecha y fuente la actualiza. */
export interface LluviaCreateRequest extends RegistroLoteBase {
  mm: number
  fuente?: string
}

/** /api/v1/fields/{id}/gastos. Pesos y dólares no se convierten. */
export interface GastoCreateRequest extends RegistroLoteBase {
  categoria: CategoriaGasto
  descripcion?: string | null
  monto: number
  moneda: Moneda
  /** true: el monto es por hectárea; false (por defecto): es el total del lote. */
  por_hectarea?: boolean
  proveedor?: string | null
}

/** /api/v1/fields/{id}/registros: registro libre para cualquier otro dato. */
export interface RegistroLibreCreateRequest extends RegistroLoteBase {
  tipo: string
  titulo?: string | null
  datos?: Record<string, unknown>
}

export type AnalisisSuelo = Required<AnalisisSueloCreateRequest> & RegistroLoteGuardado
export type MedicionHumedad = Required<MedicionHumedadCreateRequest> & RegistroLoteGuardado
export type Lluvia = Required<LluviaCreateRequest> & RegistroLoteGuardado
export type Gasto = Required<GastoCreateRequest> & RegistroLoteGuardado
export type RegistroLibre = Required<RegistroLibreCreateRequest> & RegistroLoteGuardado

export interface ResumenLluvias {
  /** null = no hay registros en ese período (no es lo mismo que 0 mm). */
  mm_ultimos_30_dias: number | null
  mm_campana_en_curso: number | null
  por_mes: { mes: string; mm: number }[]
  fecha_ultimo_registro: string | null
  ultimas: Lluvia[]
}

export interface TotalGasto {
  campaign_id: string | null
  moneda: Moneda
  categoria: CategoriaGasto
  /** null = falta la superficie del lote para pasar entre total y por hectárea. */
  total_lote: number | null
  por_ha: number | null
  cantidad: number
}

/** Un dato que conviene tener cargado en el lote, y si ya está. */
export interface ItemCarga {
  codigo: 'superficie' | 'analisis_suelo' | 'campanas' | 'rindes' | 'labores' | 'lluvias' | 'gastos'
  titulo: string
  /** Por qué conviene cargarlo; null si ya está. */
  detalle: string | null
  completo: boolean
}

/** GET /api/v1/fields/{id}/ficha: todo lo cargado del lote en una sola respuesta. */
export interface FichaLoteResponse {
  lote: UserField
  campanas: FieldCampaign[]
  campana_en_curso: FieldCampaign | null
  labores: Labor[]
  balance_nutrientes: BalanceNutrientesResponse
  suelo: { ultimo_analisis: AnalisisSuelo | null; analisis: AnalisisSuelo[] }
  humedad: MedicionHumedad[]
  lluvias: ResumenLluvias
  gastos: { totales: TotalGasto[]; ultimos: Gasto[] }
  registros: { por_tipo: Record<string, number>; ultimos: RegistroLibre[] }
  cantidades: Record<string, number>
  /** Las frases de los ítems pendientes de `carga`. */
  datos_faltantes: string[]
  /** Falta si el backend es anterior a este campo. */
  carga?: ItemCarga[]
  advertencias: string[]
}

// ============================================================================
// IMPORTADOR DE PLANILLAS (módulo de gestión)
// ============================================================================

export type TipoImportacion =
  | 'analisis_suelo'
  | 'mediciones_humedad'
  | 'lluvias'
  | 'gastos'
  | 'labores'
  | 'registros'
export type EstadoImportacion = 'vista_previa' | 'confirmada' | 'deshecha'
/** estructurada: detección por nombres de columna. libre: un modelo de lenguaje propone tipo y columnas. */
export type ModoImportacion = 'estructurada' | 'libre'
export type ConfianzaInterpretacion = 'alta' | 'media' | 'baja'
export type FormatoHoja = 'largo' | 'lluvia_diaria' | 'lluvia_mensual'

export interface ColumnaImportacion {
  indice: number
  encabezado: string
  /** Campo destino; null = la columna se guarda igual, en los datos adicionales. */
  campo: string | null
  /** 1 = coincidencia exacta; menos = parecida, conviene revisarla. */
  confianza: number | null
  ejemplos: string[]
}

export interface CampoImportacion {
  campo: string
  etiqueta: string
  requerido: boolean
  clase: string
  opciones: string[] | null
  ayuda: string | null
}

export interface HojaImportacion {
  nombre: string
  incluir: boolean
  tipo: TipoImportacion
  tipo_detectado: TipoImportacion
  formato: FormatoHoja
  fila_encabezado: number | null
  columnas: ColumnaImportacion[]
  campos_disponibles: CampoImportacion[]
  valores_fijos: Record<string, unknown>
  faltantes: CampoImportacion[]
  total_filas: number
  filas_validas: number
  muestra: { fila: number; lote: string | null; datos: Record<string, unknown> }[]
  errores: { fila: number; mensaje: string }[]
  errores_total: number
  avisos: string[]
  /** Solo en modo libre: lo que entendió el sistema de la hoja. */
  titulo?: string | null
  descripcion?: string | null
  confianza?: ConfianzaInterpretacion | null
}

/** Vista previa, revisión o resultado de confirmar una importación. */
export interface ImportacionResponse {
  id: string
  archivo_nombre: string
  estado: EstadoImportacion
  modo: ModoImportacion
  field_id: string | null
  created_at: string
  filas_ok: number
  filas_error: number
  hojas: HojaImportacion[]
  tipos_disponibles: { tipo: TipoImportacion; etiqueta: string }[]
  insertados: Partial<Record<TipoImportacion, number>>
  avisos: string[]
}

export interface ImportacionResumen {
  id: string
  archivo_nombre: string
  estado: EstadoImportacion
  field_id: string | null
  tipos: TipoImportacion[]
  filas_ok: number
  filas_error: number
  insertados: Partial<Record<TipoImportacion, number>>
  created_at: string
  confirmada_at: string | null
  deshecha_at: string | null
}

export interface RevisionHoja {
  nombre: string
  incluir?: boolean
  tipo?: TipoImportacion | null
  /** Índice de columna (como texto) -> campo destino, o null para los datos adicionales. */
  mapeo?: Record<string, string | null> | null
  valores_fijos?: Record<string, unknown>
}

export interface RevisionImportacion {
  field_id?: string | null
  hojas?: RevisionHoja[]
}

// ============================================================================
// SEGUIMIENTO DE CAMPAÑA (BACK-29 / ML-18)
// ============================================================================

export type EtapaSeguimiento = 'previa' | 'en_curso' | 'terminado'

export interface PuntoSeguimiento {
  fecha: string
  dias_observados: number
  avance: number
  promedio: number
  prob_anio_malo: number | null
  puntaje_anio_malo: number | null
  puntaje_anio_bueno: number | null
  rinde_kg_ha: RindeKgHa | null
}

export interface ClimaObservado {
  desde: string
  dias: number
  lluvia_mm: number
  lluvia_normal_mm: number | null
  dias_calor: number
  heladas: number
  tormentas: number
}

export interface SeguimientoResponse {
  campana_id: string
  cultivo: string
  campana: Campana
  fecha_siembra: string
  etapa: EtapaSeguimiento
  inicio_periodo_critico: string
  fin_periodo_critico: string
  dias_observados: number
  dias_periodo_critico: number
  fecha_ultimo_dato: string
  serie: PuntoSeguimiento[]
  observado: ClimaObservado | null
  prob_anio_malo_tipica: number | null
  anticipa_diferencias: boolean | null
  rinde_normal_kg_ha: number | null
  fase_enso_siembra: { fase: FaseEnsoId; oni: number } | null
  departamento_referencia: DepartamentoReferencia | null
  anios_analogos: number
  rango_por_avance: boolean
  calculado_el: string
  advertencias: string[]
}

export interface SubScores {
  hidroclimatico: number
  suelo: number
}

/** ML-17: rinde del departamento de referencia en kg/ha (redondeado a 50). */
export interface RindeKgHa {
  esperado: number | null
  anio_malo: number | null
  anio_bueno: number | null
  normal: number | null
  motivo_sin_dato: string | null
}

/**
 * ML-16: distribución predictiva con el error real del modelo (CONTEXT §4.8).
 * Todos opcionales: respuestas viejas o el modo de ejemplo no los traen.
 */
export interface CamposDistribucionPredictiva {
  /** Probabilidad (0–1) de rinde 15% o más bajo lo normal. null si el cultivo no anticipa diferencias. */
  prob_anio_malo?: number | null
  /** Frecuencia habitual (0–1) de años malos del cultivo. */
  prob_anio_malo_tipica?: number | null
  /** Si el sistema anticipa diferencias entre años para este cultivo (hoy: maíz y soja). */
  anticipa_diferencias?: boolean | null
  puntaje_anio_malo?: number | null
  puntaje_anio_bueno?: number | null
  rinde_kg_ha?: RindeKgHa | null
}

export interface DistribucionHidroclimatica extends CamposDistribucionPredictiva {
  promedio: number
  /** P10 del clima de los años análogos (no es el peor 10% de los rindes). */
  p10: number
  p90: number
  anios_desfavorables: number
  anios_evaluados: number
  umbral_desfavorable: number
}

export interface DepartamentoReferencia {
  codigo: string
  nombre: string
  provincia: string
  distancia_km: number
}

export type FaseEnsoId = 'nina' | 'neutro' | 'nino'

export interface FaseEnso {
  fase: FaseEnsoId
  oni: number
  anios_analogos_desde: number
}

export interface RecomendacionPrincipal {
  cultivo: CultivoId | string
  secuencia_sugerida: string
  score_final: number
  sub_scores: SubScores
  distribucion_hidroclimatica?: DistribucionHidroclimatica | null
  rinde_kg_ha?: RindeKgHa | null
  factores_clave_ml: string[]
  explicacion: string
}

/** Puntaje final del cultivo con los pesos (clima, suelo) de cada enfoque. */
export interface PuntajePorObjetivo {
  resiliencia_hidroclimatica: number
  equilibrio: number
  conservacion_suelo: number
}

/** Mejor cultivo sembrable de un enfoque. ML-28 va a sumar el enfoque `mayor_margen`. */
export interface AnalisisObjetivo {
  objetivo: ObjetivoProductor
  cultivo: CultivoId | string
  score_final: number
  riesgo: RiesgoNivel
  rinde_kg_ha?: RindeKgHa | null
  /** Si coincide con el cultivo de `recomendacion_principal`. */
  es_recomendado: boolean
}

export interface RankingCultivoItem extends CamposDistribucionPredictiva {
  cultivo: CultivoId | string
  /** Puntaje con igual peso para clima y suelo (enfoque de equilibrio). */
  score_final: number
  puntaje_por_objetivo?: PuntajePorObjetivo | null
  riesgo: RiesgoNivel
  sub_scores?: SubScores
  /** La ventana de siembra de este cultivo ya terminó (ML-7). */
  fuera_de_ventana_siembra?: boolean
  /** Motivo por el que hoy no se puede sembrar (lote ocupado o ventana cerrada); null si se puede (ML-11). */
  motivo_no_sembrable?: string | null
  score_hidroclimatico_p10?: number
  anios_desfavorables?: number
  anios_evaluados?: number
}

export interface SimulateResponse {
  ubicacion: Coordenadas
  telemetria_nasa: TelemetriaNasa
  perfil_suelo: PerfilSuelo
  recomendacion_principal: RecomendacionPrincipal
  /** Ganador de cada enfoque (resistir el clima, equilibrio, cuidar el suelo). Opcional: resultados guardados viejos no lo traen. */
  analisis_objetivos?: AnalisisObjetivo[]
  /** Qué se gana y qué se resigna con cada enfoque, en lenguaje de productor. */
  resumen_objetivos?: string
  ranking_cultivos: RankingCultivoItem[]
  advertencias?: string[]
  /** ML-17: departamento MAGyP de referencia; null fuera de cobertura. */
  departamento_referencia?: DepartamentoReferencia | null
  /** BACK-27: fase ENSO con la que se eligieron los años análogos. */
  fase_enso?: FaseEnso | null
  /** Solo del front: respuesta del modo demostración (datos de ejemplo, no del lote). */
  es_ejemplo?: boolean
}

// ============================================================================
// TIPOS DE SOPORTE GIS, LOTES DEMO Y CAPAS NASA GIBS
// ============================================================================

export type SelectionMode = 'demo' | 'polygon'

export type GibsLayerId =
  | 'none'
  | 'smap_root_zone'
  | 'modis_ndvi'
  | 'modis_lst_day'
  | 'imerg_precip'
  | 'modis_true_color'

export interface GibsLayerConfig {
  id: GibsLayerId
  name: string
  shortLabel: string
  nasaLayerIdentifier: string
  description: string
  format: 'png' | 'jpg'
  tileMatrixSet: string
  maxNativeZoom: number
  defaultOpacity: number
  category: 'water' | 'vegetation' | 'heat' | 'satellite'
  legendMinLabel?: string
  legendMaxLabel?: string
  legendGradient?: string
}

export interface DemoField {
  id: string
  nombre: string
  localidad: string
  provincia: string
  superficieHa: number
  centroide: Coordenadas
  poligono: [number, number][]
  cultivoAnteriorDefault: CultivoId
  campanaDefault: Campana
  descripcionAgronomica: string
  telemetriaBase: TelemetriaNasa & {
    arcilla_pct: number
    limo_pct: number
    arena_pct: number
    evapotranspiracion_mm_dia: number
  }
  sueloBase: PerfilSuelo
}

// ============================================================================
// CONTRATOS DE AUTENTICACIÓN (BACK-3: /api/v1/auth/*)
// ============================================================================

export interface AuthRegisterRequest {
  email: string
  password: string
  nombre: string
}

export interface AuthLoginRequest {
  email: string
  password: string
}

export interface UserProfile {
  id: string
  email: string
  nombre: string
  /** null/[] = el usuario aún no completó el filtro inicial de provincias. */
  provincias?: string[] | null
  created_at?: string | null
}

export interface UserUpdateRequest {
  nombre?: string
  email?: string
  password?: string
}

export interface AuthResponse {
  access_token: string | null
  refresh_token?: string | null
  token_type?: string
  user?: UserProfile
  profile?: UserProfile
  requiere_confirmacion_email?: boolean
}

// ============================================================================
// CONTRATOS DE GESTIÓN DE CAMPOS / LOTES (BACK-4: /api/v1/fields)
// ============================================================================

export interface UserField {
  id: string
  user_id?: string
  nombre: string
  lat: number
  lon: number
  hectareas: number | null
  created_at?: string
  polygon?: [number, number][] | null
  // Datos propios de suelo (SoilGrids / respaldo regional + materia orgánica)
  ph?: number | null
  limo_pct?: number | null
  arena_pct?: number | null
  arcilla_pct?: number | null
  textura_predominante?: string | null
  carbono_organico_g_kg?: number | null
  materia_organica_g_kg?: number | null
  suelo_fuente?: string | null
  suelo_advertencias?: string[]
  suelo_localidad_fallback?: string | null
  suelo_distancia_fuente_km?: number | null
  reintentar_soilgrids?: boolean
  // Datos propios de topografía (SRTM / respaldo regional)
  elevacion_m?: number | null
  pendiente_terreno_pct?: number | null
  fuente_elevacion?: string | null
  topo_fuente?: string | null
  topo_advertencias?: string[]
  topo_localidad_fallback?: string | null
  topo_distancia_fuente_km?: number | null
  reintentar_srtm?: boolean
  // BACK-28: departamento MAGyP de referencia para el rinde normal; null fuera de cobertura
  departamento_codigo?: string | null
  departamento_nombre?: string | null
  departamento_provincia?: string | null
  departamento_distancia_km?: number | null
  reintento_en_curso?: boolean
}

export interface FieldCreateRequest {
  nombre: string
  lat: number
  lon: number
  hectareas?: number | null
  polygon?: [number, number][] | null
}

export interface FieldUpdateRequest {
  nombre?: string
  lat?: number
  lon?: number
  hectareas?: number | null
  polygon?: [number, number][] | null
}

// ============================================================================
// HISTORIAL DEL LOTE POR CAMPAÑA (BACK-31: GET /api/v1/historial)
// ============================================================================

export interface RindeZona {
  /** Cultivo MAGyP: trigo, cebada, maiz, soja_primera, soja_segunda, girasol, sorgo. */
  cultivo: string
  rinde_kg_ha: number
  normal_kg_ha: number | null
  vs_normal_pct: number | null
}

export interface CosechaLote {
  id: string
  cultivo: string
  fecha_siembra: string
  fecha_cosecha: string | null
  rinde_kg_ha: number | null
  en_curso: boolean
}

export interface CampanaHistorial {
  anio: number
  etiqueta: string
  completa: boolean
  meses_con_dato: number
  lluvia_mm: number | null
  lluvia_vs_normal_pct: number | null
  /** Campaña en curso: último mes completo comparado contra lo normal ("AAAA-MM"). */
  lluvia_comparada_hasta: string | null
  agua_raices_promedio_pct: number | null
  mes_mas_seco: string | null
  agua_raices_mes_mas_seco_pct: number | null
  agua_raices_mes_mas_seco_normal_pct: number | null
  rinde_zona: RindeZona[]
  cosechas_lote: CosechaLote[]
}

export interface MesSatelital {
  /** "AAAA-MM". */
  mes: string
  /** false para el mes en curso o con días sin dato. */
  completo: boolean
  lluvia_mm: number | null
  lluvia_normal_mm: number | null
  agua_raices_pct: number | null
  agua_raices_normal_pct: number | null
}

export interface HistorialResponse {
  ubicacion: Coordenadas
  departamento_referencia: DepartamentoReferencia | null
  normales: { lluvia_mm: number | null; agua_raices_pct: number | null; campanas_completas: number }
  campanas: CampanaHistorial[]
  /** Últimos 12 meses, del más viejo al actual. Falta si el backend es anterior a este dato. */
  ultimos_meses?: MesSatelital[]
  advertencias: string[]
}

/** `GET /fields/{id}/relieve`: forma del terreno para la vista 3D. */
export interface RelieveResponse {
  estado: 'disponible' | 'sin_datos'
  /** Bordes exteriores de la grilla: [sur, oeste, norte, este]. */
  limites: [number, number, number, number] | null
  filas: number | null
  columnas: number | null
  /** Una altura por celda, de norte a sur y de oeste a este. */
  alturas_m: number[]
  /** Diferencia entre el punto más alto y el más bajo dentro del contorno. */
  desnivel_m: number | null
  advertencias: string[]
}

/** Relieve con su grilla: `estado === 'disponible'`. */
export interface RelieveCampo extends RelieveResponse {
  limites: [number, number, number, number]
  filas: number
  columnas: number
}

/** `GET /fields/{id}/agua`: agua en superficie que vio el satélite. Que no la haya visto no asegura que no se encharque. */
export interface AguaCampoResponse {
  estado: 'disponible' | 'sin_datos'
  desde_anio: number | null
  hasta_anio: number | null
  /** Bordes exteriores de la grilla: [sur, oeste, norte, este]. */
  limites: [number, number, number, number] | null
  filas: number | null
  columnas: number | null
  /** Porcentaje de las imágenes con agua en cada celda, de norte a sur y de oeste a este. */
  frecuencia_pct: number[]
  /** Parte del campo donde se vio agua al menos una vez. */
  superficie_pct: number | null
  advertencias: string[]
}

/** Agua con su grilla: `estado === 'disponible'`. */
export interface AguaCampo extends AguaCampoResponse {
  desde_anio: number
  hasta_anio: number
  limites: [number, number, number, number]
  filas: number
  columnas: number
  superficie_pct: number
}
