import { useEffect, useState } from 'react'
import { Pause, Play, Wheat } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Skeleton } from '@/components/ui/skeleton'
import { cn } from '@/lib/utils'
import {
  HISTORICAL_METRICS,
  TEXTO_NIVEL_LLUVIA,
  nivelLluvia,
  nombreCultivoMagyp,
  nombreMes,
  nombreMesCorto,
  textoDesvio,
  type HistoricalMetricId,
} from '../data/historicalData'
import type { CampanaHistorial, HistorialResponse } from '../types/api'
import { formatQq } from '../utils/formatters'
import { diaMes } from '../utils/lenguajeProductor'
import { AvisoEstadoDatos, type EstadoDatos } from './AvisoEstadoDatos'
import { EstadoVacio } from './EstadoVacio'
import { Seccion } from './Seccion'
import { Selector } from './Selector'

interface HistoricalPanelProps {
  historial: HistorialResponse | null
  cargando: boolean
  aviso: EstadoDatos | null
  onReintentar: () => void
  selectedYear: number | null
  selectedMetric: HistoricalMetricId
  onChangeYear: (anio: number) => void
  onChangeMetric: (metric: HistoricalMetricId) => void
  onCargarCampanas: () => void
  /** Nombre legible de un cultivo del catálogo del front (campañas guardadas del lote). */
  nombreCultivo: (id: string) => string
}

function claseDesvio(pct: number | null): string {
  if (pct == null || Math.abs(pct) <= 5) return 'text-muted-foreground'
  return pct > 0 ? 'font-semibold text-risk-low' : 'font-semibold text-heat-soil-dark'
}

/** Barras por campaña con la línea de lo normal (SVG propio, sin librerías). */
function GraficoCampanas({
  campanas,
  valor,
  normal,
  unidad,
  colorDe,
  seleccionada,
  onSeleccionar,
  titulo,
}: {
  campanas: CampanaHistorial[]
  valor: (c: CampanaHistorial) => number | null
  normal: number | null
  unidad: string
  colorDe: (c: CampanaHistorial) => string
  seleccionada: number | null
  onSeleccionar: (anio: number) => void
  titulo: string
}) {
  const ancho = 320
  const alto = 120
  const izq = 28
  const abajo = 16
  const valores = campanas.map(valor).filter((v): v is number => v != null)
  const max = Math.max(...valores, normal ?? 0, 1) * 1.08
  const paso = (ancho - izq) / Math.max(campanas.length, 1)
  const y = (v: number) => (alto - abajo) * (1 - v / max)
  return (
    <svg className="w-full" viewBox={`0 0 ${ancho} ${alto}`} role="img" aria-label={titulo}>
      <text className="fill-muted-foreground text-[10px]" x={0} y={y(max / 1.08) + 8}>{Math.round(max / 1.08)}</text>
      <text className="fill-muted-foreground text-[10px]" x={0} y={alto - abajo}>0</text>
      {campanas.map((c, i) => {
        const v = valor(c)
        const x = izq + i * paso
        const sel = c.anio === seleccionada
        return (
          <g key={c.anio} onClick={() => onSeleccionar(c.anio)} className="cursor-pointer">
            {v != null && (
              <rect
                className={cn(sel && 'stroke-foreground stroke-[1.5]', !c.completa && 'opacity-55')}
                x={x + paso * 0.15}
                y={y(v)}
                width={paso * 0.7}
                height={Math.max(1, alto - abajo - y(v))}
                style={{ fill: colorDe(c) }}
              >
                <title>{`${c.etiqueta}: ${v} ${unidad}${c.completa ? '' : ' (campaña en curso)'}`}</title>
              </rect>
            )}
            {(i % 3 === 0 || sel) && (
              <text className={cn('text-[10px]', sel ? 'fill-foreground font-bold' : 'fill-muted-foreground')} x={x + paso / 2} y={alto - 3} textAnchor="middle">
                {String(c.anio).slice(2)}
              </text>
            )}
          </g>
        )
      })}
      {normal != null && (
        <line className="stroke-muted-foreground [stroke-dasharray:3_3]" x1={izq} x2={ancho} y1={y(normal)} y2={y(normal)}>
          <title>{`Normal: ${normal} ${unidad}`}</title>
        </line>
      )}
    </svg>
  )
}

const COLOR_NIVEL: Record<string, string> = {
  muy_seca: 'var(--color-risk-critical)',
  seca: 'var(--color-heat-soil)',
  normal: 'var(--color-water-rain-light)',
  humeda: 'var(--color-water-rain)',
  muy_humeda: 'var(--color-water-rain-dark)',
}

function RindeZona({ c }: { c: CampanaHistorial }) {
  if (c.rinde_zona.length === 0) {
    return (
      <p className="text-sm text-muted-foreground">
        {c.completa
          ? 'Todavía no hay rindes publicados por el Ministerio de Agricultura para esta campaña en la zona.'
          : 'La campaña está en curso: el rinde de la zona se publica después de la cosecha.'}
      </p>
    )
  }
  return (
    <table className="w-full text-left text-sm tabular-nums [&_td]:py-2 [&_td]:pr-3 [&_th]:py-2 [&_th]:pr-3">
      <thead className="border-b text-xs text-muted-foreground">
        <tr>
          <th scope="col">Cultivo</th>
          <th scope="col">Rinde de la zona</th>
          <th scope="col">Contra lo normal</th>
        </tr>
      </thead>
      <tbody className="divide-y">
        {c.rinde_zona.map((r) => (
          <tr key={r.cultivo}>
            <td>{nombreCultivoMagyp(r.cultivo)}</td>
            <td>{formatQq(r.rinde_kg_ha)}</td>
            <td className={claseDesvio(r.vs_normal_pct)}>{textoDesvio(r.vs_normal_pct) || '—'}</td>
          </tr>
        ))}
      </tbody>
    </table>
  )
}

function CosechasLote({ c, nombreCultivo }: { c: CampanaHistorial; nombreCultivo: (id: string) => string }) {
  if (c.cosechas_lote.length === 0) return <p className="text-sm text-muted-foreground">Sin campañas guardadas en este lote.</p>
  return (
    <ul className="text-sm">
      {c.cosechas_lote.map((x) => (
        <li key={x.id}>
          <strong>{nombreCultivo(x.cultivo)}</strong> · sembrado el {diaMes(x.fecha_siembra)}
          {x.en_curso
            ? ' · en curso'
            : `${x.fecha_cosecha ? ` · cosechado el ${diaMes(x.fecha_cosecha)}` : ''}${x.rinde_kg_ha != null ? ` · ${formatQq(x.rinde_kg_ha)}` : ''}`}
        </li>
      ))}
    </ul>
  )
}

export function HistoricalPanel({
  historial,
  cargando,
  aviso,
  onReintentar,
  selectedYear,
  selectedMetric,
  onChangeYear,
  onChangeMetric,
  onCargarCampanas,
  nombreCultivo,
}: HistoricalPanelProps) {
  const [isPlaying, setIsPlaying] = useState<boolean>(false)
  const campanas = historial?.campanas ?? []
  const anios = campanas.map((c) => c.anio)
  const sinCosechas = campanas.every((c) => c.cosechas_lote.length === 0)
  const actual = campanas.find((c) => c.anio === selectedYear) ?? campanas[campanas.length - 1] ?? null
  const meta = HISTORICAL_METRICS.find((m) => m.id === selectedMetric) ?? HISTORICAL_METRICS[0]
  const normales = historial?.normales

  // Reproducción automática campaña por campaña
  useEffect(() => {
    if (!isPlaying || anios.length === 0) return
    const timer = window.setInterval(() => {
      const idx = anios.indexOf(selectedYear ?? anios[0])
      onChangeYear(anios[(idx + 1) % anios.length])
    }, 1400)
    return () => window.clearInterval(timer)
  }, [isPlaying, selectedYear, onChangeYear, anios])

  const seleccionar = (anio: number) => {
    setIsPlaying(false)
    onChangeYear(anio)
  }

  const nivel = actual ? nivelLluvia(actual.lluvia_vs_normal_pct) : null

  const zona = historial?.departamento_referencia
  const agua = actual?.agua_raices_promedio_pct

  return (
    <>
      {aviso && <AvisoEstadoDatos estado={aviso} onReintentar={onReintentar} />}
      {cargando && !historial && (
        <div aria-busy="true" aria-label="Consultando 20 campañas de datos satelitales" className="flex flex-col gap-4">
          <Skeleton className="h-36 w-full" />
          <Skeleton className="h-64 w-full" />
        </div>
      )}

      {actual && (
        <>
          {sinCosechas && (
            <EstadoVacio
              Icono={Wheat}
              accion={
                <Button type="button" variant="secondary" size="sm" onClick={onCargarCampanas}>
                  Cargar campañas
                </Button>
              }
            >
              No hay campañas cargadas en este lote. Cargue lo que sembró para compararlo con el clima y los rindes de la
              zona.
            </EstadoVacio>
          )}
          <div className="grid grid-cols-1 items-start gap-5 lg:grid-cols-2">
          <div className="flex min-w-0 flex-col gap-5">
          <Seccion
            titulo={`Campaña ${actual.etiqueta}`}
            descripcion={actual.completa ? 'De julio a junio' : 'De julio a junio, en curso'}
            accion={
              <Button type="button" variant="outline" size="sm" onClick={() => setIsPlaying((v) => !v)}>
                {isPlaying ? <Pause aria-hidden="true" /> : <Play aria-hidden="true" />}
                {isPlaying ? 'Pausar' : 'Reproducir'}
              </Button>
            }
          >
            <div>
              <input
                type="range"
                className="h-6 w-full cursor-pointer accent-primary outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50 pointer-coarse:h-11"
                aria-label="Campaña"
                aria-valuetext={actual.etiqueta}
                min={anios[0]}
                max={anios[anios.length - 1]}
                step={1}
                value={actual.anio}
                onChange={(e) => seleccionar(Number(e.target.value))}
              />
              <div className="flex justify-between text-xs text-muted-foreground tabular-nums">
                <span>{campanas[0].etiqueta}</span>
                <span>{campanas[campanas.length - 1].etiqueta}</span>
              </div>
            </div>

            <p className="text-base font-semibold">{nivel ? TEXTO_NIVEL_LLUVIA[nivel] : 'Campaña en curso'}</p>
            <dl className="grid gap-4 text-sm sm:grid-cols-2">
              <div>
                <dt className="text-muted-foreground">Lluvia</dt>
                <dd>
                  <span className="text-xl font-semibold tabular-nums">
                    {actual.lluvia_mm != null ? `${actual.lluvia_mm} mm` : '—'}
                  </span>{' '}
                  {actual.lluvia_vs_normal_pct != null && (
                    <span className={claseDesvio(actual.lluvia_vs_normal_pct)}>{textoDesvio(actual.lluvia_vs_normal_pct)}</span>
                  )}
                  <span className="block text-xs text-muted-foreground">
                    {actual.completa
                      ? `Lo normal es ${normales?.lluvia_mm ?? '—'} mm`
                      : actual.lluvia_comparada_hasta
                        ? `Hasta ahora. De julio a ${nombreMesCorto(actual.lluvia_comparada_hasta)}, contra lo normal de esos meses.`
                        : 'Hasta ahora (todavía sin un mes completo para comparar).'}
                  </span>
                </dd>
              </div>
              <div>
                <dt className="text-muted-foreground">Agua en las raíces, promedio</dt>
                <dd>
                  <span className="text-xl font-semibold tabular-nums">{agua != null ? `${agua}%` : '—'}</span>
                  {actual.mes_mas_seco && (
                    <span className="block text-xs text-muted-foreground">
                      Mes más seco: {nombreMes(actual.mes_mas_seco)}, {actual.agua_raices_mes_mas_seco_pct}% (lo normal ese
                      mes es {actual.agua_raices_mes_mas_seco_normal_pct}%)
                    </span>
                  )}
                </dd>
              </div>
              {!sinCosechas && (
                <div className="sm:col-span-2">
                  <dt className="text-muted-foreground">Este lote</dt>
                  <dd>
                    <CosechasLote c={actual} nombreCultivo={nombreCultivo} />
                  </dd>
                </div>
              )}
            </dl>
          </Seccion>

          <Seccion titulo="Cómo le fue a la zona" descripcion={zona ? `${zona.nombre}, ${zona.provincia}` : undefined}>
            <RindeZona c={actual} />
          </Seccion>

          </div>
          <Seccion titulo="Comparar campañas">
            <div className="flex flex-col gap-1.5">
              <label htmlFor="dato-historico" className="text-sm font-medium">
                Dato a comparar
              </label>
              <Selector
                id="dato-historico"
                valor={selectedMetric}
                onCambiar={(v) => onChangeMetric(v as HistoricalMetricId)}
                grupos={[{ opciones: HISTORICAL_METRICS.map((m) => ({ valor: m.id, etiqueta: m.label })) }]}
              />
              <p className="text-xs text-muted-foreground">{meta.helperText}</p>
            </div>
            {selectedMetric === 'lluvias' && (
              <GraficoCampanas
                campanas={campanas}
                valor={(c) => c.lluvia_mm}
                normal={normales?.lluvia_mm ?? null}
                unidad="mm"
                colorDe={(c) => COLOR_NIVEL[nivelLluvia(c.lluvia_vs_normal_pct) ?? 'normal']}
                seleccionada={actual.anio}
                onSeleccionar={seleccionar}
                titulo="Lluvia por campaña contra lo normal"
              />
            )}
            {selectedMetric === 'suelo' && (
              <GraficoCampanas
                campanas={campanas}
                valor={(c) => c.agua_raices_promedio_pct}
                normal={normales?.agua_raices_pct ?? null}
                unidad="% de agua en raíces (promedio; el color marca el bache del mes más seco)"
                colorDe={(c) => {
                  const d = (c.agua_raices_mes_mas_seco_pct ?? 0) - (c.agua_raices_mes_mas_seco_normal_pct ?? 0)
                  return d <= -8 ? 'var(--color-heat-soil)' : d <= -3 ? 'var(--color-gold-yellow)' : 'var(--color-water-rain)'
                }}
                seleccionada={actual.anio}
                onSeleccionar={seleccionar}
                titulo="Agua en las raíces por campaña; en naranja, las campañas con un mes muy seco"
              />
            )}
            {selectedMetric === 'cultivos' && (
              <ul className="-mx-2 max-h-96 overflow-y-auto">
                {[...campanas].reverse().map((c) => {
                  const rindes = c.rinde_zona
                    .filter((r) => r.vs_normal_pct != null)
                    .slice(0, 3)
                    .map((r) => `${nombreCultivoMagyp(r.cultivo)} ${textoDesvio(r.vs_normal_pct)}`)
                    .join(' · ')
                  const elegida = c.anio === actual.anio
                  return (
                    <li key={c.anio}>
                      <button
                        type="button"
                        aria-pressed={elegida}
                        className={cn(
                          'flex w-full cursor-pointer gap-3 rounded-sm px-2 py-2 text-left text-sm outline-none hover:bg-accent focus-visible:ring-[3px] focus-visible:ring-ring/50 focus-visible:ring-inset',
                          elegida && 'bg-primary-soft hover:bg-primary-soft'
                        )}
                        onClick={() => seleccionar(c.anio)}
                      >
                        <span className="w-16 shrink-0 font-semibold tabular-nums">{c.etiqueta}</span>
                        <span className="min-w-0">
                          {c.cosechas_lote.length > 0 && (
                            <span className="block font-medium">
                              {c.cosechas_lote.map((x) => nombreCultivo(x.cultivo)).join(' → ')}
                            </span>
                          )}
                          <span className="block text-xs/5 text-muted-foreground">
                            {rindes ? `Zona: ${rindes}` : 'Sin rindes de la zona'}
                          </span>
                        </span>
                      </button>
                    </li>
                  )
                })}
              </ul>
            )}
          </Seccion>
          </div>

          <p className="text-xs text-muted-foreground">
            {historial?.advertencias.join(' ')} Rinde de la zona: Ministerio de Agricultura (MAGyP), promedio del
            departamento.
          </p>
        </>
      )}
    </>
  )
}
