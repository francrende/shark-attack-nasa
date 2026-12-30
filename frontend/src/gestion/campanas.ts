import { CULTIVOS_CATALOGO } from '../data/demoFields'
import type { CultivoId, FieldCampaign } from '../types/api'
import { formatHumanDate } from '../utils/formatters'

/** "soja_primera" → "Soja de primera" (o el id tal cual si no está en el catálogo). */
export function nombreCultivo(cultivo: string): string {
  return CULTIVOS_CATALOGO[cultivo as CultivoId]?.nombre ?? cultivo
}

/** "Soja de primera · siembra 10 nov. 2025" */
export function etiquetaCampana(campana: FieldCampaign): string {
  return `${nombreCultivo(campana.cultivo)} · siembra ${formatHumanDate(campana.fecha_inicio)}`
}
