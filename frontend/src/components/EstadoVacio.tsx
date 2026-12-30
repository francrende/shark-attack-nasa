import type { ReactNode } from 'react'
import type { LucideIcon } from 'lucide-react'
import { cn } from '@/lib/utils'

interface Props {
  Icono: LucideIcon
  children: ReactNode
  /** Botón que resuelve lo que falta. */
  accion?: ReactNode
  className?: string
}

export function EstadoVacio({ Icono, children, accion, className }: Props) {
  return (
    <div className={cn('flex flex-col items-center gap-3 px-4 py-8 text-center', className)}>
      <span className="flex size-11 items-center justify-center rounded-full bg-muted text-earth-brown-dark">
        <Icono size={20} aria-hidden="true" />
      </span>
      <p className="max-w-md text-sm text-muted-foreground">{children}</p>
      {accion}
    </div>
  )
}
