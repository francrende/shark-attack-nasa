import type { CampoImportacion, TipoImportacion } from '../../types/api'
import { formatHumanDate, formatNumero } from '../../utils/formatters'
import {
  CATEGORIAS_GASTO,
  METODOS_FOSFORO,
  MONEDAS,
  TIPOS_HUMEDAD,
  TIPOS_LABOR,
  UNIDADES_DOSIS,
  type Opcion,
} from '../definiciones'

export const ETIQUETAS_TIPO: Record<TipoImportacion, string> = {
  analisis_suelo: 'Análisis de suelo',
  mediciones_humedad: 'Humedad del suelo',
  lluvias: 'Lluvias',
  gastos: 'Gastos',
  labores: 'Labores y fertilización',
  registros: 'Otros registros',
}

export const TIPOS_IMPORTACION = Object.keys(ETIQUETAS_TIPO) as TipoImportacion[]

const OPCIONES_POR_CAMPO: Record<string, Opcion[]> = {
  categoria: CATEGORIAS_GASTO,
  moneda: MONEDAS,
  tipo: TIPOS_LABOR,
  unidad: UNIDADES_DOSIS,
  p_metodo: METODOS_FOSFORO,
  tipo_humedad: TIPOS_HUMEDAD,
}

/** Nombre legible de una opción guardada ("agroquimicos" -> "Agroquímicos"). */
export function etiquetaDeOpcion(campo: string, valor: unknown): string {
  const encontrada = OPCIONES_POR_CAMPO[campo]?.find((o) => o.valor === valor)
  return encontrada ? encontrada.etiqueta : String(valor)
}

/** Valor de la muestra como lo ve el productor. */
export function mostrarValor(campo: CampoImportacion | undefined, valor: unknown): string {
  if (valor === null || valor === undefined || valor === '') return '—'
  if (typeof valor === 'boolean') return valor ? 'Sí' : 'No'
  if (campo?.clase === 'fecha' && typeof valor === 'string') return formatHumanDate(valor)
  if (typeof valor === 'number') return formatNumero(valor)
  if (campo?.clase === 'categoria') return etiquetaDeOpcion(campo.campo, valor)
  return String(valor)
}

export function plural(n: number, singular: string, pluralTexto: string): string {
  return `${formatNumero(n)} ${n === 1 ? singular : pluralTexto}`
}
