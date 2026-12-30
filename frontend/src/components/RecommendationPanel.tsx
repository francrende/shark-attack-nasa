import { useState } from 'react'
import { ChevronDown, CircleCheck } from 'lucide-react'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { cn } from '@/lib/utils'
import { CULTIVOS_CATALOGO, OBJETIVOS_PRODUCTOR_META } from '../data/demoFields'
import type {
  AnalisisObjetivo,
  CultivoId,
  DepartamentoReferencia,
  FaseEnso,
  RankingCultivoItem,
  RecomendacionPrincipal,
  TipoPrecio,
} from '../types/api'
import { formatQq, formatRangoQq, humanizeAgronomicWarnings } from '../utils/formatters'
import {
  textoAporteSuelo,
  textoDesvioNormal,
  textoRiesgoAnioMalo,
} from '../utils/lenguajeProductor'
import { Aviso } from './Aviso'
import { BotonDetalle } from './BotonDetalle'
import { Desplegable } from './Desplegable'
import { MargenCultivos } from './MargenCultivos'
import { Medidor } from './Medidor'
import { RiesgoBadge } from './RiesgoBadge'
import { RiesgoRindeResumen } from './RiesgoRindeResumen'
import { Seccion } from './Seccion'

/** Cuántos cultivos se muestran antes de pedir ver todos. */
const CULTIVOS_A_LA_VISTA = 3

interface RecommendationPanelProps {
  recomendacion: RecomendacionPrincipal | null
  ranking: RankingCultivoItem[]
  advertencias?: readonly string[]
  isWhatIfActive?: boolean
  errorMessage?: string | null
  onRetry?: () => void
  /** BACK-27: fase ENSO de los años con los que se compara. */
  faseEnso?: FaseEnso | null
  /** ML-17: departamento cuyo rinde normal es la referencia. */
  departamento?: DepartamentoReferencia | null
  /** Ganador de cada enfoque (resistir el clima, equilibrio, cuidar el suelo). */
  analisisObjetivos?: readonly AnalisisObjetivo[]
  resumenObjetivos?: string
  /** Precio con el que se comparan los márgenes de todos los cultivos. */
  precioParaComparar?: TipoPrecio | null
  /** Lote al que pertenece el alquiler que carga el productor. */
  lote?: string
}

function getCultivoDisplayName(idOrRaw: string): string {
  return (
    CULTIVOS_CATALOGO[idOrRaw as CultivoId]?.nombre ??
    idOrRaw.replace(/_/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase())
  )
}

function esCobertura(cultivo: string): boolean {
  return cultivo.endsWith('_cobertura')
}

/** Fila compacta: "34 qq/ha · 3 de cada 10 con rinde bajo" (o lo que haya disponible). */
function resumenCompacto(item: RankingCultivoItem, nombre: string, hidro: number): string {
  const partes: string[] = []
  const esperado = item.rinde_kg_ha?.esperado
  if (esperado != null) partes.push(formatQq(esperado))
  const riesgo = textoRiesgoAnioMalo(item, nombre)
  if (riesgo) partes.push(riesgo.corto)
  if (partes.length === 0) partes.push(textoDesvioNormal(hidro).texto)
  return partes.join(' · ')
}

function porcentaje(p: number | null | undefined): string {
  return p == null ? '—' : `${Math.round(p * 100)}%`
}

function kg(v: number | null | undefined): string {
  return v == null ? '—' : `${Math.round(v).toLocaleString('es-AR')} kg/ha`
}

function DetalleTecnico({
  item,
  departamento,
}: {
  item: RankingCultivoItem
  departamento?: DepartamentoReferencia | null
}) {
  const r = item.rinde_kg_ha
  const filas: [string, string][] = [
    ['Probabilidad de año malo', porcentaje(item.prob_anio_malo)],
    ['Probabilidad típica del cultivo', porcentaje(item.prob_anio_malo_tipica)],
    [
      'Anticipa diferencias entre años',
      item.anticipa_diferencias == null ? '—' : item.anticipa_diferencias ? 'Sí' : 'No',
    ],
    ['Rinde esperado', kg(r?.esperado)],
    ['Rinde en un año malo / bueno', `${kg(r?.anio_malo)} / ${kg(r?.anio_bueno)}`],
    ['Rinde normal del departamento', kg(r?.normal)],
    ['Puntaje general (clima y suelo con igual peso)', `${Math.round(item.score_final)}`],
    [
      'Puntaje priorizando clima / suelo',
      item.puntaje_por_objetivo
        ? `${Math.round(item.puntaje_por_objetivo.resiliencia_hidroclimatica)} / ${Math.round(item.puntaje_por_objetivo.conservacion_suelo)}`
        : '—',
    ],
    [
      'Puntaje agua y clima / suelo',
      `${item.sub_scores ? Math.round(item.sub_scores.hidroclimatico) : '—'} / ${item.sub_scores ? Math.round(item.sub_scores.suelo) : '—'}`,
    ],
    [
      'Puntaje en año malo / bueno (con error real)',
      `${item.puntaje_anio_malo ?? '—'} / ${item.puntaje_anio_bueno ?? '—'}`,
    ],
    ['P10 del clima de los años comparados', `${item.score_hidroclimatico_p10 ?? '—'}`],
    [
      'Años comparados / desfavorables',
      `${item.anios_evaluados ?? '—'} / ${item.anios_desfavorables ?? '—'}`,
    ],
    [
      'Departamento de referencia',
      departamento
        ? `${departamento.codigo} · ${departamento.nombre} (${Math.round(departamento.distancia_km)} km)`
        : '—',
    ],
  ]
  return (
    <table className="w-full text-xs tabular-nums">
      <tbody className="divide-y">
        {filas.map(([k, v]) => (
          <tr key={k}>
            <th scope="row" className="py-1.5 pr-3 text-left font-normal text-muted-foreground">{k}</th>
            <td className="py-1.5 text-right font-medium">{v}</td>
          </tr>
        ))}
      </tbody>
    </table>
  )
}

/**
 * Qué cultivo conviene según qué se priorice. Si los tres enfoques coinciden, alcanza con una línea.
 * La fila del enfoque de equilibrio es la recomendación principal.
 */
function SegunPrioridad({
  analisis,
  resumen,
}: {
  analisis: readonly AnalisisObjetivo[]
  resumen?: string
}) {
  const coinciden = new Set(analisis.map((a) => a.cultivo)).size === 1
  return (
    <Seccion titulo="Según qué priorice">
      {!coinciden && (
        <ul className="-my-2 divide-y text-sm">
          {analisis.map((a) => {
            const meta = OBJETIVOS_PRODUCTOR_META[a.objetivo]
            const rango = formatRangoQq(a.rinde_kg_ha)
            return (
              <li key={a.objetivo} className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 py-3">
                <div className="min-w-0">
                  <p className="text-muted-foreground" title={meta.subtitulo}>
                    {meta.titulo}
                  </p>
                  <p className="tabular-nums">
                    <strong className="font-semibold">{getCultivoDisplayName(a.cultivo)}</strong>
                    {rango && <span className="text-muted-foreground"> · {rango}</span>}
                  </p>
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {a.es_recomendado && <Badge variant="suave">Recomendado</Badge>}
                  <RiesgoBadge riesgo={a.riesgo} />
                </div>
              </li>
            )
          })}
        </ul>
      )}
      {resumen && <p className="text-sm">{resumen}</p>}
    </Seccion>
  )
}

export function RecommendationPanel({
  recomendacion,
  ranking,
  advertencias = [],
  isWhatIfActive = false,
  errorMessage = null,
  onRetry,
  faseEnso,
  departamento,
  analisisObjetivos = [],
  resumenObjetivos,
  precioParaComparar = null,
  lote = '',
}: RecommendationPanelProps) {
  const [abierto, setAbierto] = useState<string | null>(null)
  const [verTodos, setVerTodos] = useState(false)

  if (errorMessage || !recomendacion) {
    return (
      <Seccion titulo="Estrategia de rotación">
        <Aviso tono="error" onReintentar={onRetry}>
          {errorMessage ?? 'No fue posible completar la simulación para el campo seleccionado.'}
        </Aviso>
      </Seccion>
    )
  }

  // Solo se rankean los cultivos que hoy se pueden sembrar; el resto se agrupa por motivo debajo.
  const sembrables = ranking.filter((item) => !item.motivo_no_sembrable)
  const noSembrablesPorMotivo = ranking.reduce<Map<string, string[]>>((grupos, item) => {
    if (item.motivo_no_sembrable) {
      const cultivos = grupos.get(item.motivo_no_sembrable) ?? []
      cultivos.push(getCultivoDisplayName(item.cultivo))
      grupos.set(item.motivo_no_sembrable, cultivos)
    }
    return grupos
  }, new Map())

  const visibles = verTodos ? sembrables : sembrables.slice(0, CULTIVOS_A_LA_VISTA)
  const avisos = humanizeAgronomicWarnings([advertencias])
  // Un resultado guardado antes de que existiera el margen no lo trae: la sección no aparece.
  const conMargen = sembrables.flatMap((item) =>
    item.margen ? [{ cultivo: item.cultivo, nombre: getCultivoDisplayName(item.cultivo), margen: item.margen }] : []
  )

  return (
    <>
      <Seccion
        titulo="Estrategia de rotación"
        descripcion="Toque un cultivo para ver su riesgo y su rinde."
        accion={isWhatIfActive ? <Badge variant="medio">Escenario simulado</Badge> : undefined}
      >
        <p className="sr-only" role="status">
          Cultivo recomendado: {getCultivoDisplayName(recomendacion.cultivo)}
        </p>
        {avisos.length > 0 && (
          <Aviso>
            {avisos.map((texto) => (
              <p key={texto}>{texto}</p>
            ))}
          </Aviso>
        )}

        <ol className="divide-y border-y">
          {visibles.map((item, i) => (
            <FilaCultivo
              key={item.cultivo}
              item={item}
              puesto={i + 1}
              recomendacion={item.cultivo === recomendacion.cultivo ? recomendacion : null}
              abierto={abierto === item.cultivo}
              onAlternar={() => setAbierto((previo) => (previo === item.cultivo ? null : item.cultivo))}
              faseEnso={faseEnso}
              departamento={departamento}
            />
          ))}
        </ol>

        {sembrables.length > CULTIVOS_A_LA_VISTA && (
          <Button type="button" variant="outline" size="sm" className="self-center" onClick={() => setVerTodos((v) => !v)}>
            {verTodos ? `Mostrar solo los ${CULTIVOS_A_LA_VISTA} primeros` : `Ver todos los cultivos (${sembrables.length})`}
          </Button>
        )}

        {noSembrablesPorMotivo.size > 0 && (
          <div className="flex flex-col gap-3">
            <h4 className="font-sans text-sm font-semibold text-muted-foreground">Cultivos no disponibles</h4>
            {[...noSembrablesPorMotivo.entries()].map(([motivo, cultivos]) => (
              <div key={motivo} className="flex flex-col gap-1.5">
                <div className="flex flex-wrap gap-1.5">
                  {cultivos.map((nombre) => (
                    <Badge key={nombre} variant="outline" className="font-normal text-muted-foreground">
                      {nombre}
                    </Badge>
                  ))}
                </div>
                <p className="text-xs text-muted-foreground">{motivo}</p>
              </div>
            ))}
          </div>
        )}
      </Seccion>

      {conMargen.length > 0 && (
        <MargenCultivos key={lote} cultivos={conMargen} precioParaComparar={precioParaComparar} lote={lote} />
      )}

      {analisisObjetivos.length > 0 && <SegunPrioridad analisis={analisisObjetivos} resumen={resumenObjetivos} />}
    </>
  )
}

function FilaCultivo({
  item,
  puesto,
  recomendacion,
  abierto,
  onAlternar,
  faseEnso,
  departamento,
}: {
  item: RankingCultivoItem
  puesto: number
  /** Solo en el cultivo recomendado: trae la explicación y los factores. */
  recomendacion: RecomendacionPrincipal | null
  abierto: boolean
  onAlternar: () => void
  faseEnso?: FaseEnso | null
  departamento?: DepartamentoReferencia | null
}) {
  const [masInfo, setMasInfo] = useState(false)
  const [tecnico, setTecnico] = useState(false)
  const nombre = getCultivoDisplayName(item.cultivo)
  const meta = CULTIVOS_CATALOGO[item.cultivo as CultivoId]
  const agua = item.sub_scores?.hidroclimatico ?? recomendacion?.sub_scores.hidroclimatico ?? item.score_final
  const suelo = item.sub_scores?.suelo ?? recomendacion?.sub_scores.suelo ?? item.score_final
  const aporteSuelo = textoAporteSuelo(suelo)
  const primero = puesto === 1
  const motivo = recomendacion
    ? (recomendacion.factores_clave_ml[0] ??
      'Mayor aptitud frente a la disponibilidad hídrica del lote y el balance del suelo.')
    : meta
      ? `${meta.aporteCarbonoLabel} · Demanda hídrica: ${meta.demandaHidricaLabel}.`
      : `Puesto ${puesto} para las condiciones actuales del lote.`

  return (
    <li>
      <button
        type="button"
        aria-expanded={abierto}
        onClick={onAlternar}
        className="flex w-full cursor-pointer items-start gap-3 rounded-sm py-3 text-left outline-none hover:bg-accent focus-visible:ring-[3px] focus-visible:ring-ring/50"
      >
        <span
          className={cn(
            'flex size-9 shrink-0 items-center justify-center rounded-full text-sm font-bold tabular-nums',
            primero ? 'bg-primary text-primary-foreground' : 'bg-muted text-muted-foreground'
          )}
        >
          #{puesto}
        </span>
        <span className="flex min-w-0 flex-1 flex-col gap-1.5">
          <span className="flex flex-wrap items-center gap-2">
            <strong className={cn('font-semibold', primero ? 'text-lg leading-tight' : 'text-base')}>{nombre}</strong>
            {recomendacion && <Badge variant="suave">Recomendado</Badge>}
            {/* Sin una frecuencia publicada, la categoría es la única referencia de riesgo. */}
            {item.prob_anio_malo_tipica == null && <RiesgoBadge riesgo={item.riesgo} />}
          </span>
          <span className="text-sm text-muted-foreground tabular-nums">{resumenCompacto(item, nombre, agua)}</span>
          <span
            className="h-1.5 overflow-hidden rounded-full bg-muted"
            title="Posición relativa con igual peso para agua y clima y aporte al suelo"
          >
            <span
              className={cn('block h-full rounded-full', primero ? 'bg-primary' : 'bg-primary-lighter')}
              style={{ width: `${Math.min(100, Math.max(6, Math.round(item.score_final)))}%` }}
            />
          </span>
        </span>
        <ChevronDown
          size={18}
          className={cn('mt-2 shrink-0 text-muted-foreground transition-transform', abierto && 'rotate-180')}
          aria-hidden="true"
        />
      </button>

      <Desplegable abierto={abierto}>
        <div className="flex flex-col gap-4 pb-5 sm:pl-12">
          <p className="text-sm">{motivo}</p>
          <RiesgoRindeResumen
            datos={item}
            nombreCultivo={nombre}
            esCobertura={esCobertura(item.cultivo)}
            hidroclimatico={agua}
            aniosEvaluados={item.anios_evaluados}
            fase={faseEnso}
            departamento={departamento}
          />
          <Medidor etiqueta="Aporte al suelo y la rotación" lectura={aporteSuelo.texto} pct={suelo} color={aporteSuelo.nivel === 'neutro' ? 'medio' : aporteSuelo.nivel} />

          <BotonDetalle abierto={masInfo} onCambiar={() => setMasInfo((v) => !v)}>
            {masInfo ? 'Ver menos' : 'Por qué este puesto'}
          </BotonDetalle>
          <Desplegable abierto={masInfo}>
            <div className="flex flex-col gap-3 text-sm">
              <p>
                {recomendacion
                  ? recomendacion.explicacion
                  : `${nombre} queda en el puesto ${puesto}: ${resumenCompacto(item, nombre, agua)}; aporte al suelo ${aporteSuelo.texto.toLowerCase()}.`}
              </p>
              {recomendacion && recomendacion.factores_clave_ml.length > 0 && (
                <ul className="flex flex-col gap-1.5">
                  {recomendacion.factores_clave_ml.map((factor) => (
                    <li key={factor} className="flex items-start gap-2">
                      <CircleCheck size={16} className="mt-0.5 shrink-0 text-primary" aria-hidden="true" />
                      {factor}
                    </li>
                  ))}
                </ul>
              )}
              {meta && (
                <p className="text-muted-foreground">
                  Aporte al lote: {meta.aporteCarbonoLabel}. Consumo de agua: {meta.demandaHidricaLabel}.
                </p>
              )}
              <BotonDetalle abierto={tecnico} onCambiar={() => setTecnico((v) => !v)}>
                {tecnico ? 'Ocultar detalle técnico' : 'Ver detalle técnico'}
              </BotonDetalle>
              <Desplegable abierto={tecnico}>
                <DetalleTecnico item={item} departamento={departamento} />
              </Desplegable>
            </div>
          </Desplegable>
        </div>
      </Desplegable>
    </li>
  )
}
