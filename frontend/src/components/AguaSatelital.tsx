import { cn } from '@/lib/utils'
import type { TelemetriaNasa, TelemetriaNasaInfo } from '../types/api'
import { formatSignedAnomalyPct } from '../utils/formatters'
import { Medidor } from './Medidor'

function lecturaRaices(pct: number): string {
  if (pct < 38) return 'Reserva ajustada'
  if (pct < 55) return 'Reserva intermedia'
  return 'Buena reserva'
}

function lecturaSuperficie(pct: number): string {
  if (pct < 32) return 'Seco en superficie'
  if (pct < 52) return 'Humedad justa'
  return 'Óptimo para sembrar'
}

/** Estado actual del agua según el satélite: raíces, superficie y lluvia de 3 meses contra lo normal. */
export function AguaSatelital({ telemetria }: { telemetria: TelemetriaNasa | TelemetriaNasaInfo | null }) {
  const raices = telemetria ? Math.round(telemetria.indice_humedad_radicular_pct) : null
  const superficie = telemetria ? Math.round(telemetria.indice_humedad_superficial_pct) : null
  const anomalia = telemetria?.anomalia_lluvia_90d_pct
  const lluvia = anomalia !== null && anomalia !== undefined ? Math.round(anomalia) : null

  return (
    <>
      <Medidor
        etiqueta="Agua en las raíces"
        lectura={raices !== null ? `${raices}% · ${lecturaRaices(raices)}` : null}
        pct={raices ?? 0}
        color="agua"
        ayuda="Humedad guardada hasta 1 m de profundidad."
      />
      <Medidor
        etiqueta="Humedad para sembrar"
        lectura={superficie !== null ? `${superficie}% · ${lecturaSuperficie(superficie)}` : null}
        pct={superficie ?? 0}
        color="agua"
        ayuda="Humedad en los primeros 5 cm del suelo."
      />
      <div className="flex flex-wrap justify-between gap-x-3 border-t pt-3 text-sm">
        <span className="font-medium">Lluvias de los últimos 3 meses</span>
        {lluvia !== null ? (
          <strong className={cn('font-semibold tabular-nums', lluvia < 0 ? 'text-heat-soil-dark' : 'text-water-rain-dark')}>
            {formatSignedAnomalyPct(lluvia)}
          </strong>
        ) : (
          <span className="text-muted-foreground">No disponible en este momento</span>
        )}
        <p className="w-full text-xs text-muted-foreground">Comparado con el promedio de los últimos 20 años en la zona.</p>
      </div>
    </>
  )
}
