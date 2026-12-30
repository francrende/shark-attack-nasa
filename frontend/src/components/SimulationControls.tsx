import { CalendarClock, Play, RotateCcw, Snowflake, Sun } from 'lucide-react'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { cn } from '@/lib/utils'
import { CULTIVOS_CATALOGO } from '../data/demoFields'
import type {
  Campana,
  CultivoAnterior,
  SimulacionWhatIf,
} from '../types/api'
import { campanaVigente, proximaHabilitacion } from '../utils/campana'
import { Seccion } from './Seccion'
import { Selector } from './Selector'

interface CampaignConfigProps {
  campana: Campana | null
  cultivoAnterior: CultivoAnterior | null
  canPlan: boolean
  isPlanning: boolean
  isHistoricalReady: boolean
  onChangeCampana: (campana: Campana) => void
  onChangeCultivoAnterior: (cultivo: CultivoAnterior) => void
  onPlan: () => void
}

interface WhatIfPanelProps {
  whatIf: SimulacionWhatIf
  /** Agua en las raíces medida por satélite; null si todavía no hay dato del lote. */
  aguaRaicesRealPct: number | null
  /** Primer cultivo del ranking con el escenario actual: el ranking queda fuera de la vista. */
  primero: { nombre: string; rinde: string | null } | null
  calculando: boolean
  onChangeWhatIf: (whatIf: SimulacionWhatIf) => void
  onResetWhatIf: () => void
}

const CAMPANAS = [
  { id: 'verano', label: 'Verano', titulo: 'Campaña gruesa', Icono: Sun },
  { id: 'invierno', label: 'Invierno', titulo: 'Campaña fina', Icono: Snowflake },
] as const

function cultivosDe(campana: Campana) {
  return Object.values(CULTIVOS_CATALOGO)
    .filter((c) => c.campana === campana)
    .map((c) => ({ valor: c.id, etiqueta: c.nombre }))
}

const GRUPOS_ANTECESOR = [
  { opciones: [{ valor: 'barbecho', etiqueta: 'Barbecho (lote sin cultivo previo)' }] },
  { titulo: 'Campaña gruesa (verano)', opciones: cultivosDe('verano') },
  { titulo: 'Campaña fina (invierno y coberturas)', opciones: cultivosDe('invierno') },
]

/**
 * Tipo de campaña y cultivo antecesor. La prioridad de manejo no se elige: la recomendación analiza los
 * tres enfoques.
 */
export function CampaignConfigPanel({
  campana,
  cultivoAnterior,
  canPlan,
  isPlanning,
  isHistoricalReady,
  onChangeCampana,
  onChangeCultivoAnterior,
  onPlan,
}: CampaignConfigProps) {
  // Solo se habilita la campaña vigente para la fecha (misma regla que el backend).
  const vigente = campanaVigente()
  const bloqueada = CAMPANAS.find((c) => c.id !== vigente)
  const ayuda = !canPlan
    ? 'Seleccione el cultivo antecesor.'
    : isHistoricalReady
      ? null
      : 'Cargando datos históricos del lote…'

  return (
    <Seccion titulo="Planificación de campaña">
      <div className="grid gap-4 xl:grid-cols-2">
        <div className="flex flex-col gap-1.5">
          <span id="campana-label" className="text-sm font-medium">
            Campaña a planificar
          </span>
          <div role="group" aria-labelledby="campana-label" className="grid grid-cols-2 gap-1 rounded-md bg-muted p-1">
            {CAMPANAS.map(({ id, label, titulo, Icono }) => (
              <button
                key={id}
                type="button"
                title={titulo}
                aria-pressed={campana === id}
                disabled={id !== vigente}
                onClick={() => onChangeCampana(id)}
                className={cn(
                  'flex h-8 cursor-pointer items-center justify-center gap-1.5 rounded-sm text-sm font-medium text-muted-foreground transition-colors outline-none hover:text-foreground focus-visible:ring-[3px] focus-visible:ring-ring/50 disabled:cursor-not-allowed disabled:opacity-60 pointer-coarse:h-11',
                  campana === id && 'bg-card font-semibold text-primary-dark shadow-sm'
                )}
              >
                <Icono size={16} aria-hidden="true" />
                {label}
              </button>
            ))}
          </div>
          {bloqueada && (
            <p className="flex items-center gap-1.5 text-xs text-muted-foreground">
              <CalendarClock size={12} className="shrink-0" aria-hidden="true" />
              {bloqueada.label} se habilita el{' '}
              {proximaHabilitacion(bloqueada.id).toLocaleDateString('es-AR', { day: 'numeric', month: 'short' })}.
            </p>
          )}
        </div>
        <div className="flex min-w-0 flex-col gap-1.5">
          <label htmlFor="cultivo-antecesor" className="text-sm font-medium">
            Cultivo antecesor en el lote
          </label>
          <Selector
            id="cultivo-antecesor"
            valor={cultivoAnterior ?? ''}
            onCambiar={(v) => onChangeCultivoAnterior(v as CultivoAnterior)}
            placeholder="Seleccione el cultivo"
            grupos={GRUPOS_ANTECESOR}
          />
        </div>
      </div>
      <div className="flex flex-wrap items-center justify-end gap-3">
        {ayuda && <p className="mr-auto text-sm text-muted-foreground">{ayuda}</p>}
        <Button type="button" variant="action" disabled={!canPlan || isPlanning} onClick={onPlan}>
          <Play aria-hidden="true" />
          {isPlanning ? 'Planificando…' : 'Planificar'}
        </Button>
      </div>
    </Seccion>
  )
}

/** Qué pasaría con más o menos agua al sembrar y con más o menos lluvia. */
export function WhatIfPanel({
  whatIf,
  aguaRaicesRealPct,
  primero,
  calculando,
  onChangeWhatIf,
  onResetWhatIf,
}: WhatIfPanelProps) {
  const isWhatIfModified =
    whatIf.override_humedad_radicular_pct !== null ||
    whatIf.variacion_lluvia_esperada_pct !== 0

  // Sin dato satelital el control arranca en el medio, sin presentarlo como real.
  const effectiveHumidity = Math.round(
    whatIf.override_humedad_radicular_pct ?? aguaRaicesRealPct ?? 50
  )
  const rotuloHumedad =
    whatIf.override_humedad_radicular_pct !== null
      ? `${effectiveHumidity} % · Simulado`
      : aguaRaicesRealPct !== null
        ? `${effectiveHumidity} % · Dato real`
        : 'Sin dato satelital'
  const rainVariation = Math.round(whatIf.variacion_lluvia_esperada_pct)

  const rotuloLluvia =
    rainVariation === 0 ? 'Normal' : `${rainVariation > 0 ? '+' : '−'}${Math.abs(rainVariation)} % · Simulado`

  return (
    <Seccion
      titulo="Simulación de escenarios"
      accion={isWhatIfModified ? <Badge variant="medio">Escenario simulado</Badge> : undefined}
    >
      <Deslizador
        etiqueta="Agua en las raíces al sembrar"
        lectura={rotuloHumedad}
        min={10}
        max={95}
        paso={1}
        valor={effectiveHumidity}
        marcas={['Poca agua', 'Mucha agua']}
        onCambiar={(v) => onChangeWhatIf({ ...whatIf, override_humedad_radicular_pct: v })}
      />
      <Deslizador
        etiqueta="Lluvias esperadas en la campaña"
        lectura={rotuloLluvia}
        min={-50}
        max={50}
        paso={5}
        valor={rainVariation}
        marcas={['Más seco (−50 %)', 'Más lluvioso (+50 %)']}
        onCambiar={(v) => onChangeWhatIf({ ...whatIf, variacion_lluvia_esperada_pct: v })}
      />
      {primero && (
        <p className="rounded-md bg-muted px-3 py-2 text-sm tabular-nums" aria-live="polite">
          {calculando ? (
            'Calculando el escenario…'
          ) : (
            <>
              {isWhatIfModified ? 'Con este escenario conviene ' : 'Con los datos actuales conviene '}
              <strong className="font-semibold">{primero.nombre}</strong>
              {primero.rinde && ` · ${primero.rinde}`}
            </>
          )}
        </p>
      )}
      {isWhatIfModified && (
        <Button type="button" variant="outline" size="sm" className="self-start" onClick={onResetWhatIf}>
          <RotateCcw aria-hidden="true" />
          Restablecer datos satelitales
        </Button>
      )}
    </Seccion>
  )
}

function Deslizador({
  etiqueta,
  lectura,
  min,
  max,
  paso,
  valor,
  marcas,
  onCambiar,
}: {
  etiqueta: string
  lectura: string
  min: number
  max: number
  paso: number
  valor: number
  marcas: [string, string]
  onCambiar: (valor: number) => void
}) {
  return (
    <div className="flex flex-col gap-1">
      <div className="flex flex-wrap justify-between gap-x-3 text-sm">
        <span className="font-medium">{etiqueta}</span>
        <strong className="font-semibold text-water-rain-dark tabular-nums">{lectura}</strong>
      </div>
      <input
        type="range"
        aria-label={etiqueta}
        aria-valuetext={lectura}
        min={min}
        max={max}
        step={paso}
        value={valor}
        onChange={(e) => onCambiar(Number(e.target.value))}
        className="h-6 w-full cursor-pointer accent-water-rain outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50 pointer-coarse:h-11"
      />
      <div className="flex justify-between text-xs text-muted-foreground">
        <span>{marcas[0]}</span>
        <span>{marcas[1]}</span>
      </div>
    </div>
  )
}
