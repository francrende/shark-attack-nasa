import { useState } from 'react'
import { HistoricalPanel } from '@/components/HistoricalPanel'
import { campanaInicial, type HistoricalMetricId } from '../data/historicalData'
import type { UserField } from '../types/api'
import { nombreCultivo } from './campanas'
import { useHistorial } from './useHistorial'

/** Campañas pasadas del lote y de la zona. Se piden al abrir la pestaña. */
export function PestanaHistorica({
  token,
  lote,
  onCargarCampanas,
}: {
  token: string
  lote: UserField
  onCargarCampanas: () => void
}) {
  const { historial, aviso, cargando, reintentar } = useHistorial(token, lote)
  const [anio, setAnio] = useState<number | null>(null)
  const [metrica, setMetrica] = useState<HistoricalMetricId>('cultivos')

  return (
    <HistoricalPanel
      historial={historial}
      cargando={cargando}
      aviso={aviso}
      onReintentar={reintentar}
      selectedYear={anio ?? (historial ? campanaInicial(historial) : null)}
      selectedMetric={metrica}
      onChangeYear={setAnio}
      onChangeMetric={setMetrica}
      onCargarCampanas={onCargarCampanas}
      nombreCultivo={nombreCultivo}
    />
  )
}
