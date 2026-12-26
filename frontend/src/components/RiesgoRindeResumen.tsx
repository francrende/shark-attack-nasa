import { Info, Minus, TrendingDown, TrendingUp } from 'lucide-react'
import type {
  CamposDistribucionPredictiva,
  DepartamentoReferencia,
  FaseEnso,
} from '../types/api'
import { cn } from '@/lib/utils'
import { formatQq } from '../utils/formatters'
import {
  DEFINICION_RINDE_BAJO,
  type Nivel,
  TEXTO_COBERTURA_SIN_RINDE,
  textoComparamosCon,
  textoDesvioNormal,
  textoReferenciaZona,
  textoRiesgoAnioMalo,
  textoRindeEsperado,
} from '../utils/lenguajeProductor'

interface RiesgoRindeResumenProps {
  datos: CamposDistribucionPredictiva
  nombreCultivo: string
  /** Cultivo de servicio (vicia, avena): no tiene rinde comercial. */
  esCobertura?: boolean
  /** Puntaje hidroclimático, solo para cuando no hay kg/ha. */
  hidroclimatico?: number | null
  aniosEvaluados?: number | null
  fase?: FaseEnso | null
  departamento?: DepartamentoReferencia | null
  /** Texto extra bajo el rango (FRONT-37: "El rango se achica a medida que avanza la campaña."). */
  notaRango?: string
}

function IconoNivel({ nivel }: { nivel: Nivel }) {
  if (nivel === 'malo') return <TrendingDown size={14} aria-hidden="true" />
  if (nivel === 'bueno') return <TrendingUp size={14} aria-hidden="true" />
  return <Minus size={14} aria-hidden="true" />
}

/** Barra año malo / año bueno con el esperado marcado y una línea en lo normal. */
function BarraRango({ malo, bueno, esperado, normal }: { malo: number; bueno: number; esperado: number; normal: number }) {
  const min = Math.min(malo, normal) * 0.9
  const max = Math.max(bueno, normal) * 1.05
  const pos = (v: number) => `${((v - min) / (max - min)) * 100}%`
  return (
    <div className="flex flex-col gap-1.5">
      <div
        className="relative h-2.5 rounded-full bg-muted"
        role="img"
        aria-label={`En un año malo cerca de ${formatQq(malo)}, en un año bueno cerca de ${formatQq(bueno)}; lo esperado es ${formatQq(esperado)} y lo normal ${formatQq(normal)}.`}
      >
        <div
          className="absolute inset-y-0 rounded-full bg-primary-lighter"
          style={{ left: pos(malo), width: `calc(${pos(bueno)} - ${pos(malo)})` }}
        />
        <div
          className="absolute -inset-y-1 w-0.5 -translate-x-1/2 bg-earth-brown-dark"
          style={{ left: pos(normal) }}
          title={`Normal en la zona: ${formatQq(normal)}`}
        />
        <div
          className="absolute top-1/2 size-4 -translate-x-1/2 -translate-y-1/2 rounded-full border-[3px] border-card bg-primary-dark shadow-sm"
          style={{ left: pos(esperado) }}
          title={`Esperado: ${formatQq(esperado)}`}
        />
      </div>
      <div className="flex justify-between gap-3 text-xs text-muted-foreground tabular-nums">
        <span>
          Año malo: <strong className="text-foreground">~{formatQq(malo)}</strong>
        </span>
        <span className="text-right">
          Año bueno: <strong className="text-foreground">~{formatQq(bueno)}</strong>
        </span>
      </div>
      <p className="flex flex-wrap gap-x-4 text-xs text-muted-foreground" aria-hidden="true">
        <span className="flex items-center gap-1.5">
          <span className="size-2.5 rounded-full bg-primary-dark" /> Esperado
        </span>
        <span className="flex items-center gap-1.5">
          <span className="h-3 w-0.5 bg-earth-brown-dark" /> Normal en la zona
        </span>
      </p>
    </div>
  )
}

const COLOR_NIVEL: Partial<Record<Nivel, string>> = { malo: 'text-heat-soil-dark', bueno: 'text-risk-low' }

/**
 * Bloque de FRONT-36: riesgo de año malo como frecuencia, rinde en qq/ha contra lo normal de la
 * zona y rango año malo / año bueno. Todos los textos salen de `utils/lenguajeProductor.ts`.
 */
export function RiesgoRindeResumen({
  datos,
  nombreCultivo,
  esCobertura = false,
  hidroclimatico,
  aniosEvaluados,
  fase,
  departamento,
  notaRango,
}: RiesgoRindeResumenProps) {
  const riesgo = textoRiesgoAnioMalo(datos, nombreCultivo)
  const rinde = datos.rinde_kg_ha
  const tieneRinde = rinde != null && rinde.esperado != null && rinde.normal != null
  const comparamos = textoComparamosCon(aniosEvaluados, fase)
  const referencia = tieneRinde ? textoReferenciaZona(departamento) : null

  return (
    <div className="flex flex-col gap-4 text-sm">
      {riesgo && (
        <div>
          <p>
            <strong className={cn('text-base tabular-nums', COLOR_NIVEL[riesgo.nivel])}>{riesgo.frecuencia}</strong>{' '}
            {riesgo.titulo}
            <span className="ml-1 inline-flex align-middle text-muted-foreground" role="img" title={DEFINICION_RINDE_BAJO} aria-label={DEFINICION_RINDE_BAJO}>
              <Info size={14} aria-hidden="true" />
            </span>
          </p>
          <p className="flex items-center gap-1.5 text-muted-foreground">
            <IconoNivel nivel={riesgo.nivel} />
            <span>{riesgo.detalle}</span>
          </p>
        </div>
      )}

      {tieneRinde && rinde ? (
        <div className="flex flex-col gap-3">
          <p>
            Rinde esperado: <strong className="tabular-nums">{textoRindeEsperado(rinde.esperado as number, rinde.normal as number)}</strong>
          </p>
          {rinde.anio_malo != null && rinde.anio_bueno != null && (
            <BarraRango
              malo={rinde.anio_malo}
              bueno={rinde.anio_bueno}
              esperado={rinde.esperado as number}
              normal={rinde.normal as number}
            />
          )}
          {notaRango && <p className="text-xs text-muted-foreground">{notaRango}</p>}
        </div>
      ) : (
        <p>
          {esCobertura
            ? TEXTO_COBERTURA_SIN_RINDE
            : (rinde?.motivo_sin_dato ?? (hidroclimatico != null ? textoDesvioNormal(hidroclimatico).texto : null))}
        </p>
      )}

      {(comparamos || referencia) && (
        <p className="text-xs text-muted-foreground">
          {comparamos} {referencia}
        </p>
      )}
    </div>
  )
}
