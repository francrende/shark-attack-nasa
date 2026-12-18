import type { RutaRegistro } from '../services/gestionClient'

/**
 * Definición de cada tipo de dato del lote: de acá salen el formulario y la tabla genéricos.
 * Las claves son las del backend (schemas.py); las etiquetas, en lenguaje de productor.
 */

export interface Opcion {
  valor: string
  etiqueta: string
}

export type TipoCampo = 'fecha' | 'numero' | 'texto' | 'textoLargo' | 'opciones' | 'siNo' | 'campana'

export interface CampoFormulario {
  clave: string
  etiqueta: string
  tipo: TipoCampo
  requerido?: boolean
  unidad?: string
  min?: number
  max?: number
  opciones?: Opcion[]
  ayuda?: string
  /** Valor inicial al crear. */
  inicial?: string | boolean
}

export interface ColumnaTabla {
  clave: string
  etiqueta: string
  /** Cómo se muestra el valor: número con unidad, opción traducida, etc. */
  formato?: 'fecha' | 'numero' | 'opcion' | 'siNo' | 'monto' | 'campana'
  unidad?: string
  opciones?: Opcion[]
}

export interface DefinicionRegistro {
  ruta: RutaRegistro
  titulo: string
  /** En singular, para botones y mensajes: "Agregar análisis". */
  singular: string
  vacio: string
  campos: CampoFormulario[]
  columnas: ColumnaTabla[]
}

export const TIPOS_LABOR: Opcion[] = [
  { valor: 'siembra', etiqueta: 'Siembra' },
  { valor: 'fertilizacion', etiqueta: 'Fertilización' },
  { valor: 'pulverizacion', etiqueta: 'Pulverización' },
  { valor: 'labranza', etiqueta: 'Labranza' },
  { valor: 'riego', etiqueta: 'Riego' },
  { valor: 'cosecha', etiqueta: 'Cosecha' },
  { valor: 'otra', etiqueta: 'Otra' },
]

export const UNIDADES_DOSIS: Opcion[] = [
  { valor: 'kg_ha', etiqueta: 'kg/ha' },
  { valor: 'l_ha', etiqueta: 'litros/ha' },
  { valor: 't_ha', etiqueta: 't/ha' },
  { valor: 'mm', etiqueta: 'mm' },
  { valor: 'otra', etiqueta: 'Otra' },
]

export const CATEGORIAS_GASTO: Opcion[] = [
  { valor: 'semilla', etiqueta: 'Semilla' },
  { valor: 'fertilizante', etiqueta: 'Fertilizante' },
  { valor: 'agroquimicos', etiqueta: 'Agroquímicos' },
  { valor: 'labores', etiqueta: 'Labores' },
  { valor: 'cosecha', etiqueta: 'Cosecha' },
  { valor: 'flete', etiqueta: 'Flete' },
  { valor: 'comercializacion', etiqueta: 'Comercialización' },
  { valor: 'arrendamiento', etiqueta: 'Arrendamiento' },
  { valor: 'seguro', etiqueta: 'Seguro' },
  { valor: 'estructura', etiqueta: 'Estructura' },
  { valor: 'otros', etiqueta: 'Otros' },
]

export const MONEDAS: Opcion[] = [
  { valor: 'USD', etiqueta: 'Dólares' },
  { valor: 'ARS', etiqueta: 'Pesos' },
]

export const METODOS_FOSFORO: Opcion[] = [
  { valor: 'bray_1', etiqueta: 'Bray 1' },
  { valor: 'olsen', etiqueta: 'Olsen' },
  { valor: 'mehlich_3', etiqueta: 'Mehlich 3' },
  { valor: 'otro', etiqueta: 'Otro' },
]

export const TIPOS_HUMEDAD: Opcion[] = [
  { valor: 'volumetrica', etiqueta: 'Volumétrica' },
  { valor: 'gravimetrica', etiqueta: 'Gravimétrica' },
]

const FECHA: CampoFormulario = { clave: 'fecha', etiqueta: 'Fecha', tipo: 'fecha', requerido: true }
const CAMPANA: CampoFormulario = {
  clave: 'campaign_id',
  etiqueta: 'Campaña',
  tipo: 'campana',
  ayuda: 'Opcional. Asocia el dato a una campaña del lote.',
}
const NOTAS: CampoFormulario = { clave: 'notas', etiqueta: 'Notas', tipo: 'textoLargo' }
const PROFUNDIDAD: CampoFormulario[] = [
  { clave: 'profundidad_desde_cm', etiqueta: 'Profundidad desde', tipo: 'numero', unidad: 'cm', min: 0, max: 500 },
  { clave: 'profundidad_hasta_cm', etiqueta: 'Profundidad hasta', tipo: 'numero', unidad: 'cm', min: 0, max: 500 },
]

export const LABORES: DefinicionRegistro = {
  ruta: 'labores',
  titulo: 'Labores',
  singular: 'labor',
  vacio: 'Todavía no hay labores cargadas. Registre siembras, fertilizaciones y pulverizaciones para tener la historia del lote.',
  campos: [
    FECHA,
    { clave: 'tipo', etiqueta: 'Tipo de labor', tipo: 'opciones', requerido: true, opciones: TIPOS_LABOR, inicial: 'fertilizacion' },
    CAMPANA,
    { clave: 'producto', etiqueta: 'Producto', tipo: 'texto', ayuda: 'Por ejemplo: Urea, fosfato monoamónico, glifosato.' },
    { clave: 'dosis', etiqueta: 'Dosis', tipo: 'numero', min: 0 },
    { clave: 'unidad', etiqueta: 'Unidad de la dosis', tipo: 'opciones', opciones: UNIDADES_DOSIS, inicial: 'kg_ha' },
    {
      clave: 'n_kg_ha', etiqueta: 'Nitrógeno aportado', tipo: 'numero', unidad: 'kg/ha', min: 0, max: 2000,
      ayuda: 'Déjelo vacío y, si el producto es conocido, se calcula con la dosis.',
    },
    { clave: 'p_kg_ha', etiqueta: 'Fósforo aportado', tipo: 'numero', unidad: 'kg/ha', min: 0, max: 2000 },
    NOTAS,
  ],
  columnas: [
    { clave: 'fecha', etiqueta: 'Fecha', formato: 'fecha' },
    { clave: 'tipo', etiqueta: 'Labor', formato: 'opcion', opciones: TIPOS_LABOR },
    { clave: 'producto', etiqueta: 'Producto' },
    { clave: 'dosis', etiqueta: 'Dosis', formato: 'numero' },
    { clave: 'n_kg_ha', etiqueta: 'Nitrógeno', formato: 'numero', unidad: 'kg/ha' },
    { clave: 'p_kg_ha', etiqueta: 'Fósforo', formato: 'numero', unidad: 'kg/ha' },
  ],
}

export const ANALISIS_SUELO: DefinicionRegistro = {
  ruta: 'analisis-suelo',
  titulo: 'Análisis de suelo',
  singular: 'análisis',
  vacio: 'No hay análisis de laboratorio cargados. Con uno, el suelo del lote deja de ser una estimación regional.',
  campos: [
    FECHA,
    ...PROFUNDIDAD,
    { clave: 'laboratorio', etiqueta: 'Laboratorio', tipo: 'texto' },
    { clave: 'p_ppm', etiqueta: 'Fósforo', tipo: 'numero', unidad: 'ppm', min: 0, max: 1000 },
    { clave: 'p_metodo', etiqueta: 'Método del fósforo', tipo: 'opciones', opciones: METODOS_FOSFORO, inicial: 'bray_1' },
    { clave: 'n_nitratos_ppm', etiqueta: 'Nitratos', tipo: 'numero', unidad: 'ppm', min: 0, max: 1000 },
    { clave: 'materia_organica_pct', etiqueta: 'Materia orgánica', tipo: 'numero', unidad: '%', min: 0, max: 100 },
    { clave: 'ph', etiqueta: 'Acidez del suelo (pH)', tipo: 'numero', min: 0, max: 14 },
    { clave: 'k_ppm', etiqueta: 'Potasio', tipo: 'numero', unidad: 'ppm', min: 0, max: 10000 },
    { clave: 's_sulfatos_ppm', etiqueta: 'Azufre (sulfatos)', tipo: 'numero', unidad: 'ppm', min: 0, max: 1000 },
    { clave: 'zn_ppm', etiqueta: 'Zinc', tipo: 'numero', unidad: 'ppm', min: 0, max: 1000 },
    CAMPANA,
    NOTAS,
  ],
  columnas: [
    { clave: 'fecha', etiqueta: 'Fecha', formato: 'fecha' },
    { clave: 'p_ppm', etiqueta: 'Fósforo', formato: 'numero', unidad: 'ppm' },
    { clave: 'materia_organica_pct', etiqueta: 'Materia orgánica', formato: 'numero', unidad: '%' },
    { clave: 'ph', etiqueta: 'pH', formato: 'numero' },
    { clave: 'n_nitratos_ppm', etiqueta: 'Nitratos', formato: 'numero', unidad: 'ppm' },
  ],
}

export const HUMEDAD: DefinicionRegistro = {
  ruta: 'humedad',
  titulo: 'Humedad medida',
  singular: 'medición',
  vacio: 'No hay mediciones de humedad. Cargue las de barreno o sensor para compararlas con el dato satelital.',
  campos: [
    FECHA,
    ...PROFUNDIDAD,
    { clave: 'agua_util_mm', etiqueta: 'Agua útil', tipo: 'numero', unidad: 'mm', min: 0, max: 2000 },
    { clave: 'humedad_pct', etiqueta: 'Humedad', tipo: 'numero', unidad: '%', min: 0, max: 100 },
    { clave: 'tipo_humedad', etiqueta: 'Tipo de humedad', tipo: 'opciones', opciones: TIPOS_HUMEDAD },
    { clave: 'metodo', etiqueta: 'Cómo se midió', tipo: 'texto', ayuda: 'Barreno, sensor, sonda.' },
    NOTAS,
  ],
  columnas: [
    { clave: 'fecha', etiqueta: 'Fecha', formato: 'fecha' },
    { clave: 'profundidad_hasta_cm', etiqueta: 'Hasta', formato: 'numero', unidad: 'cm' },
    { clave: 'agua_util_mm', etiqueta: 'Agua útil', formato: 'numero', unidad: 'mm' },
    { clave: 'humedad_pct', etiqueta: 'Humedad', formato: 'numero', unidad: '%' },
  ],
}

export const LLUVIAS: DefinicionRegistro = {
  ruta: 'lluvias',
  titulo: 'Lluvias registradas',
  singular: 'lluvia',
  vacio: 'No hay lluvias registradas. Cargue las del pluviómetro del campo.',
  campos: [
    FECHA,
    { clave: 'mm', etiqueta: 'Lluvia', tipo: 'numero', unidad: 'mm', requerido: true, min: 0, max: 500 },
    { clave: 'fuente', etiqueta: 'Fuente', tipo: 'texto', inicial: 'pluviometro', ayuda: 'Si ya hay una lluvia ese día de esa fuente, se reemplaza.' },
    NOTAS,
  ],
  columnas: [
    { clave: 'fecha', etiqueta: 'Fecha', formato: 'fecha' },
    { clave: 'mm', etiqueta: 'Lluvia', formato: 'numero', unidad: 'mm' },
    { clave: 'fuente', etiqueta: 'Fuente' },
  ],
}

export const GASTOS: DefinicionRegistro = {
  ruta: 'gastos',
  titulo: 'Gastos',
  singular: 'gasto',
  vacio: 'No hay gastos cargados. Con ellos puede ver cuánto costó cada campaña del lote.',
  campos: [
    FECHA,
    { clave: 'categoria', etiqueta: 'Categoría', tipo: 'opciones', requerido: true, opciones: CATEGORIAS_GASTO, inicial: 'semilla' },
    { clave: 'monto', etiqueta: 'Monto', tipo: 'numero', requerido: true, min: 0 },
    { clave: 'moneda', etiqueta: 'Moneda', tipo: 'opciones', requerido: true, opciones: MONEDAS, inicial: 'USD' },
    { clave: 'por_hectarea', etiqueta: 'El monto es por hectárea', tipo: 'siNo', inicial: false, ayuda: 'Si no lo marca, se toma como el total del lote.' },
    CAMPANA,
    { clave: 'descripcion', etiqueta: 'Descripción', tipo: 'texto' },
    { clave: 'proveedor', etiqueta: 'Proveedor', tipo: 'texto' },
    NOTAS,
  ],
  columnas: [
    { clave: 'fecha', etiqueta: 'Fecha', formato: 'fecha' },
    { clave: 'categoria', etiqueta: 'Categoría', formato: 'opcion', opciones: CATEGORIAS_GASTO },
    { clave: 'monto', etiqueta: 'Monto', formato: 'monto' },
    { clave: 'por_hectarea', etiqueta: 'Por ha', formato: 'siNo' },
    { clave: 'descripcion', etiqueta: 'Descripción' },
  ],
}

export const OTROS_REGISTROS: DefinicionRegistro = {
  ruta: 'registros',
  titulo: 'Otros registros',
  singular: 'registro',
  vacio: 'Acá puede anotar cualquier otro dato del lote: monitoreos, napa, observaciones.',
  campos: [
    FECHA,
    { clave: 'tipo', etiqueta: 'Tipo', tipo: 'texto', requerido: true, ayuda: 'Por ejemplo: monitoreo de plagas, nivel de napa.' },
    { clave: 'titulo', etiqueta: 'Título', tipo: 'texto' },
    CAMPANA,
    NOTAS,
  ],
  columnas: [
    { clave: 'fecha', etiqueta: 'Fecha', formato: 'fecha' },
    { clave: 'tipo', etiqueta: 'Tipo' },
    { clave: 'titulo', etiqueta: 'Título' },
    { clave: 'notas', etiqueta: 'Notas' },
  ],
}

export function etiquetaOpcion(opciones: Opcion[] | undefined, valor: unknown): string {
  const encontrada = opciones?.find((o) => o.valor === valor)
  return encontrada ? encontrada.etiqueta : String(valor ?? '')
}
