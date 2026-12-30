import type { ReactNode } from 'react'
import { AlertTriangle, CircleAlert, Info, RotateCw } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { cn } from '@/lib/utils'

const TONOS = {
  info: { clase: 'bg-water-rain-soft', icono: 'text-water-rain-dark', Icono: Info },
  atencion: { clase: 'bg-gold-yellow-soft', icono: 'text-earth-brown-dark', Icono: AlertTriangle },
  error: { clase: 'bg-risk-critical-bg', icono: 'text-risk-critical', Icono: CircleAlert },
} as const

interface Props {
  tono?: keyof typeof TONOS
  children: ReactNode
  onReintentar?: () => void
  className?: string
}

/** Mensaje dentro de la vista. Lo que solo confirma una acción va en un toast. */
export function Aviso({ tono = 'atencion', children, onReintentar, className }: Props) {
  const { clase, icono, Icono } = TONOS[tono]
  return (
    <div
      role={tono === 'error' ? 'alert' : 'status'}
      className={cn('flex items-start gap-2.5 rounded-sm px-3 py-2.5 text-sm text-foreground', clase, className)}
    >
      <Icono size={16} className={cn('mt-0.5 shrink-0', icono)} aria-hidden="true" />
      <div className="min-w-0 flex-1">{children}</div>
      {onReintentar && (
        <Button type="button" variant="outline" size="sm" onClick={onReintentar}>
          <RotateCw aria-hidden="true" />
          Reintentar
        </Button>
      )}
    </div>
  )
}
