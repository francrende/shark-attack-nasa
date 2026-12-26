import type { ReactNode } from 'react'
import { Card, CardAction, CardContent, CardHeader, CardTitle } from '@/components/ui/card'

interface Props {
  titulo: string
  descripcion?: ReactNode
  /** Botón o dato a la derecha del título. */
  accion?: ReactNode
  children: ReactNode
  className?: string
}

/** Superficie con título. No va dentro de otra sección: para agrupar adentro alcanza con espacio. */
export function Seccion({ titulo, descripcion, accion, children, className }: Props) {
  return (
    <Card role="region" aria-label={titulo} className={className}>
      <CardHeader className="items-center gap-1">
        <CardTitle>
          <h3 className="text-lg leading-tight text-primary-dark">{titulo}</h3>
        </CardTitle>
        {descripcion && <p className="text-sm text-muted-foreground">{descripcion}</p>}
        {accion && <CardAction className="self-center">{accion}</CardAction>}
      </CardHeader>
      <CardContent className="flex flex-col gap-4">{children}</CardContent>
    </Card>
  )
}
