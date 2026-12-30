import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { formatMesAnio, formatMm } from '../utils/formatters'

export interface MesDeLluvia {
  mes: string
  mm: number
  /** Valor con el que se compara el mes. null = no está. */
  referencia: number | null
  /** Aclaración del mes, por ejemplo que todavía no terminó. */
  nota?: string
}

interface Props {
  titulo: string
  meses: MesDeLluvia[]
  /** Qué es la barra y qué es la marca, para la leyenda y el detalle de cada mes. */
  nombreBarra: string
  nombreReferencia: string
  pie: string
}

/**
 * Lluvia por mes en barras (agua = azul), con una marca horizontal para comparar cada mes.
 * El valor aparece al pasar el mouse o enfocar la barra, y solo el máximo lleva etiqueta.
 * Los meses sin dato no se dibujan como 0: no es lo mismo no medir que no llover.
 */
export function LluviasPorMes({ titulo, meses, nombreBarra, nombreReferencia, pie }: Props) {
  if (meses.length === 0) return null
  const maximo = Math.max(...meses.map((m) => Math.max(m.mm, m.referencia ?? 0)), 1)
  const mesMaximo = meses.reduce((a, b) => (b.mm > a.mm ? b : a)).mes
  const hayReferencia = meses.some((m) => m.referencia !== null)

  return (
    <figure aria-label={titulo}>
      <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
        <p className="text-sm font-medium">{titulo}</p>
        {hayReferencia && (
          <ul className="flex flex-wrap gap-x-4 text-xs text-muted-foreground" aria-label="Referencias">
            <li className="flex items-center gap-1.5">
              <span className="size-2.5 rounded-[2px] bg-water-rain" aria-hidden="true" />
              {nombreBarra}
            </li>
            <li className="flex items-center gap-1.5">
              <span className="h-0.5 w-3.5 bg-foreground" aria-hidden="true" />
              {nombreReferencia}
            </li>
          </ul>
        )}
      </div>
      {/* El margen de arriba deja lugar a la etiqueta de la barra más alta. */}
      <div className="mt-6 flex gap-0.5">
        {meses.map(({ mes, mm, referencia, nota }) => {
          const texto = [
            `${formatMesAnio(mes)}: ${formatMm(mm)}${nota ? ` (${nota})` : ''}`,
            referencia !== null ? `${nombreReferencia}: ${formatMm(referencia)}` : null,
          ].filter((t) => t !== null)
          const alto = Math.max((mm / maximo) * 100, 1.5)
          return (
            <div key={mes} className="min-w-0 flex-1">
              <Tooltip>
                <TooltipTrigger asChild>
                  <div
                    className="group relative h-32 border-b border-border-strong outline-none"
                    tabIndex={0}
                    role="img"
                    aria-label={texto.join('. ')}
                  >
                    <div
                      className="absolute inset-x-0 bottom-0 mx-auto w-full max-w-6 rounded-t-[4px] bg-water-rain group-hover:bg-water-rain-dark group-focus-visible:bg-water-rain-dark group-focus-visible:ring-[3px] group-focus-visible:ring-ring/50"
                      style={{ height: `${alto}%` }}
                    />
                    {referencia !== null && (
                      <div
                        className="absolute inset-x-0 mx-auto h-0.5 w-full max-w-8 bg-foreground ring-1 ring-card"
                        style={{ bottom: `${(referencia / maximo) * 100}%` }}
                      />
                    )}
                    {mes === mesMaximo && (
                      <span
                        className="absolute inset-x-0 mb-1 flex justify-center text-[11px] whitespace-nowrap text-muted-foreground tabular-nums"
                        style={{ bottom: `${Math.max(alto, ((referencia ?? 0) / maximo) * 100)}%` }}
                      >
                        {formatMm(mm)}
                      </span>
                    )}
                  </div>
                </TooltipTrigger>
                <TooltipContent>
                  {texto.map((t) => (
                    <span key={t} className="block">{t}</span>
                  ))}
                </TooltipContent>
              </Tooltip>
              <span className="mt-1 block text-center text-[11px] text-muted-foreground">{formatMesAnio(mes).split(' ')[0]}</span>
            </div>
          )
        })}
      </div>
      <figcaption className="mt-2 text-xs text-muted-foreground">{pie}</figcaption>
    </figure>
  )
}
