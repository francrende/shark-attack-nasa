import { AlertTriangle, CircleCheck, CircleMinus, ShieldAlert } from 'lucide-react'
import { Badge } from '@/components/ui/badge'
import type { RiesgoNivel } from '../types/api'

const RIESGOS = {
  bajo: { texto: 'Riesgo bajo', Icono: CircleCheck },
  medio: { texto: 'Riesgo medio', Icono: CircleMinus },
  alto: { texto: 'Riesgo alto', Icono: AlertTriangle },
  critico: { texto: 'Riesgo muy alto', Icono: ShieldAlert },
} as const

export function RiesgoBadge({ riesgo }: { riesgo: RiesgoNivel }) {
  const { texto, Icono } = RIESGOS[riesgo]
  return (
    <Badge variant={riesgo}>
      <Icono aria-hidden="true" />
      {texto}
    </Badge>
  )
}
