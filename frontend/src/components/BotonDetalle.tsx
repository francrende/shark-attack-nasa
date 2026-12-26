import type { ReactNode } from 'react'
import { ChevronDown } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { cn } from '@/lib/utils'

interface Props {
  abierto: boolean
  onCambiar: () => void
  children: ReactNode
}

/** Botón que muestra u oculta un `Desplegable`. */
export function BotonDetalle({ abierto, onCambiar, children }: Props) {
  return (
    <Button type="button" variant="ghost" size="sm" className="-ml-2 self-start" aria-expanded={abierto} onClick={onCambiar}>
      {children}
      <ChevronDown className={cn('transition-transform', abierto && 'rotate-180')} aria-hidden="true" />
    </Button>
  )
}
