import { cn } from '@/lib/utils'

const COLORES = {
  agua: 'bg-water-rain',
  bueno: 'bg-risk-low',
  medio: 'bg-risk-medium',
  malo: 'bg-risk-high',
} as const

interface Props {
  etiqueta: string
  /** null cuando el dato no está: se dice, y la barra queda vacía. */
  lectura: string | null
  /** Posición en la barra, de 0 a 100. */
  pct: number
  /** Agua en azul, porque la barra es una cantidad; lo demás se pinta según si es bueno, medio o malo. */
  color: keyof typeof COLORES
  ayuda?: string
}

/** Un dato con su lectura en palabras y una barra que lo ubica. La barra es decorativa. */
export function Medidor({ etiqueta, lectura, pct, color, ayuda }: Props) {
  return (
    <div className="flex flex-col gap-1.5 text-sm">
      <div className="flex flex-wrap justify-between gap-x-3">
        <span className="font-medium">{etiqueta}</span>
        {lectura ? (
          <strong className="font-semibold tabular-nums">{lectura}</strong>
        ) : (
          <span className="text-muted-foreground">No disponible en este momento</span>
        )}
      </div>
      <div className="h-2 overflow-hidden rounded-full bg-muted" aria-hidden="true">
        <div
          className={cn('h-full rounded-full transition-[width] duration-300', COLORES[color])}
          style={{ width: lectura ? `${Math.min(100, Math.max(4, pct))}%` : 0 }}
        />
      </div>
      {ayuda && <p className="text-xs text-muted-foreground">{ayuda}</p>}
    </div>
  )
}
