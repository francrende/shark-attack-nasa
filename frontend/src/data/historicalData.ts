/**
 * Información histórica del lote (FRONT-39): solo datos reales de `GET /api/v1/historial` (BACK-31).
 *
 * Antes este archivo generaba una serie inventada (rotaciones escritas a mano y clima con factores
 * fijos). Ahora solo define las métricas de la pestaña y funciones puras que traducen los datos
 * reales a textos para el panel.
 */

import type { HistorialResponse } from '../types/api'

export type HistoricalMetricId = 'cultivos' | 'lluvias' | 'suelo'

export interface HistoricalMetricMeta {
  id: HistoricalMetricId
  label: string
  helperText: string
}

export const HISTORICAL_METRICS: HistoricalMetricMeta[] = [
  {
    id: 'cultivos',
    label: 'Cosechas del lote y rinde de la zona',
    helperText:
      'Lo sembrado en este lote según sus campañas guardadas, y el rinde de la zona en cada campaña.',
  },
  {
    id: 'lluvias',
    label: 'Lluvia por campaña',
    helperText:
      'Lluvia de julio a junio en la zona, contra lo normal. Es un dato regional, no medido en el lote.',
  },
  {
    id: 'suelo',
    label: 'Agua en las raíces',
    helperText:
      'Promedio de la campaña y mes más seco, contra lo normal.',
  },
]

const MESES = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre']

/** "2023-01" → "enero de 2023". */
export function nombreMes(aaaamm: string): string {
  const [a, m] = aaaamm.split('-').map(Number)
  return MESES[m - 1] ? `${MESES[m - 1]} de ${a}` : aaaamm
}

/** "2023-01" → "enero". */
export function nombreMesCorto(aaaamm: string): string {
  const m = Number(aaaamm.split('-')[1])
  return MESES[m - 1] ?? aaaamm
}

/** "+12%", "−37%" o "normal" (dentro de ±5%). */
export function textoDesvio(pct: number | null): string {
  if (pct == null) return ''
  if (Math.abs(pct) <= 5) return 'normal'
  return pct > 0 ? `+${pct}%` : `−${Math.abs(pct)}%`
}

export type NivelLluvia = 'muy_seca' | 'seca' | 'normal' | 'humeda' | 'muy_humeda'

export function nivelLluvia(pct: number | null): NivelLluvia | null {
  if (pct == null) return null
  if (pct <= -25) return 'muy_seca'
  if (pct <= -10) return 'seca'
  if (pct < 10) return 'normal'
  if (pct < 25) return 'humeda'
  return 'muy_humeda'
}

export const TEXTO_NIVEL_LLUVIA: Record<NivelLluvia, string> = {
  muy_seca: 'Campaña muy seca',
  seca: 'Campaña seca',
  normal: 'Lluvia normal',
  humeda: 'Campaña húmeda',
  muy_humeda: 'Campaña muy húmeda',
}

/** Campaña inicial al abrir la pestaña: la última completa (si no hay, la más reciente). */
export function campanaInicial(h: HistorialResponse | null): number | null {
  if (!h || h.campanas.length === 0) return null
  const completas = h.campanas.filter((c) => c.completa)
  return (completas[completas.length - 1] ?? h.campanas[h.campanas.length - 1]).anio
}

const NOMBRES_MAGYP: Record<string, string> = {
  trigo: 'Trigo',
  cebada: 'Cebada',
  maiz: 'Maíz',
  soja_primera: 'Soja de 1ra',
  soja_segunda: 'Soja de 2da',
  girasol: 'Girasol',
  sorgo: 'Sorgo',
}

export function nombreCultivoMagyp(cultivo: string): string {
  return NOMBRES_MAGYP[cultivo] ?? cultivo
}
