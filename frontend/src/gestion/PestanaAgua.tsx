import { useMemo, useState, type ReactNode } from 'react'
import { AguaSatelital } from '@/components/AguaSatelital'
import { AvisoEstadoDatos } from '@/components/AvisoEstadoDatos'
import { BotonDetalle } from '@/components/BotonDetalle'
import { Desplegable } from '@/components/Desplegable'
import { Seccion } from '@/components/Seccion'
import { Skeleton } from '@/components/ui/skeleton'
import type { FichaLoteResponse, MesSatelital, TelemetriaNasa, TelemetriaNasaInfo, UserField } from '../types/api'
import { formatHumanDate, formatMesAnio, formatMm } from '../utils/formatters'
import { LluviasPorMes } from './LluviasPorMes'
import { Metrica, Metricas } from './Metrica'
import { TablaDatos, type ColumnaDatos } from './TablaDatos'
import { useHistorial } from './useHistorial'

const conMm = (mm: number | null) => (mm !== null ? formatMm(mm) : '—')
const conPct = (pct: number | null) => (pct !== null ? `${pct}%` : '—')

const COLUMNAS_MESES: ColumnaDatos<MesSatelital>[] = [
  {
    id: 'mes',
    titulo: 'Mes',
    orden: (m) => m.mes,
    celda: (m) => `${formatMesAnio(m.mes)}${m.completo ? '' : ' (incompleto)'}`,
  },
  { id: 'lluvia', titulo: 'Lluvia', numerica: true, orden: (m) => m.lluvia_mm, celda: (m) => conMm(m.lluvia_mm) },
  { id: 'lluvia_normal', titulo: 'Lluvia normal', numerica: true, celda: (m) => conMm(m.lluvia_normal_mm) },
  { id: 'agua', titulo: 'Agua en las raíces', numerica: true, orden: (m) => m.agua_raices_pct, celda: (m) => conPct(m.agua_raices_pct) },
  { id: 'agua_normal', titulo: 'Agua normal', numerica: true, celda: (m) => conPct(m.agua_raices_normal_pct) },
]

interface Props {
  token: string
  lote: UserField
  telemetria: TelemetriaNasa | TelemetriaNasaInfo | null
  cargandoTelemetria: boolean
  lluvias: FichaLoteResponse['lluvias']
  /** Tablas de lo que carga el productor, debajo del dato satelital. */
  children: ReactNode
}

/** Humedad y lluvias: primero lo que ya se sabe por satélite y después lo medido en el lote. */
export function PestanaAgua({ token, lote, telemetria, cargandoTelemetria, lluvias, children }: Props) {
  const { historial, aviso, cargando, reintentar } = useHistorial(token, lote)
  const [verMeses, setVerMeses] = useState(false)
  const meses = useMemo(() => historial?.ultimos_meses ?? [], [historial])
  const satelitalPorMes = new Map(meses.map((m) => [m.mes, m.lluvia_mm]))

  return (
    <>
      <Seccion
        titulo="Dato satelital"
        descripcion={`Es un valor de la zona, no una medición del lote.${
          telemetria ? ` Último dato: ${formatHumanDate(telemetria.fecha_ultimo_dato_valido)}.` : ''
        }`}
      >
        <div className="grid gap-x-10 gap-y-6 lg:grid-cols-[2fr_3fr]">
          <div className="flex flex-col gap-4">
            {cargandoTelemetria && !telemetria ? (
              <Skeleton className="h-52" aria-label="Cargando la humedad del lote" />
            ) : (
              <AguaSatelital telemetria={telemetria} />
            )}
          </div>
          <div className="flex min-w-0 flex-col gap-3">
            {cargando && <Skeleton className="h-52" aria-label="Cargando las lluvias por mes" />}
            {aviso && <AvisoEstadoDatos estado={aviso} onReintentar={reintentar} />}
            <LluviasPorMes
              titulo="Lluvia por mes"
              nombreBarra="Lluvia"
              nombreReferencia="Lo normal del mes"
              pie="Lo normal es el promedio de ese mes en los años anteriores, desde 2006."
              meses={meses.flatMap((m) =>
                m.lluvia_mm === null
                  ? []
                  : [{ mes: m.mes, mm: m.lluvia_mm, referencia: m.lluvia_normal_mm, nota: m.completo ? undefined : 'mes incompleto' }]
              )}
            />
            {meses.length > 0 && (
              <BotonDetalle abierto={verMeses} onCambiar={() => setVerMeses((v) => !v)}>
                {verMeses ? 'Ocultar detalle por mes' : 'Ver detalle por mes'}
              </BotonDetalle>
            )}
          </div>
        </div>
        <Desplegable abierto={verMeses}>
          <TablaDatos etiqueta="Dato satelital por mes" columnas={COLUMNAS_MESES} filas={meses} idDe={(m) => m.mes} />
        </Desplegable>
      </Seccion>

      {lluvias.fecha_ultimo_registro && (
        <Seccion titulo="Lluvia medida en el lote">
          <Metricas>
            <Metrica
              etiqueta="Últimos 30 días"
              valor={lluvias.mm_ultimos_30_dias !== null ? formatMm(lluvias.mm_ultimos_30_dias) : 'Sin registros'}
            />
            <Metrica
              etiqueta="Campaña en curso"
              valor={lluvias.mm_campana_en_curso !== null ? formatMm(lluvias.mm_campana_en_curso) : 'Sin registros'}
            />
            <Metrica etiqueta="Medido hasta" valor={formatHumanDate(lluvias.fecha_ultimo_registro)} />
          </Metricas>
          <LluviasPorMes
            titulo="Lluvia medida por mes"
            nombreBarra="Medida en el lote"
            nombreReferencia="Dato satelital"
            pie="Solo los meses con lluvias cargadas. Los totales por semana o por mes se reparten en partes iguales entre sus días."
            meses={lluvias.por_mes.map((m) => ({ ...m, referencia: satelitalPorMes.get(m.mes) ?? null }))}
          />
        </Seccion>
      )}
      {children}
    </>
  )
}
