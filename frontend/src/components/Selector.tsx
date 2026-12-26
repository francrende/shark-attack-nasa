import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectLabel,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { cn } from '@/lib/utils'

export interface OpcionSelector {
  valor: string
  etiqueta: string
  deshabilitada?: boolean
}

export interface GrupoSelector {
  titulo?: string
  opciones: OpcionSelector[]
}

interface Props {
  id?: string
  valor: string
  onCambiar: (valor: string) => void
  grupos: GrupoSelector[]
  /** Texto de la opción que deja el dato sin elegir (valor ""). */
  vacio?: string
  placeholder?: string
  disabled?: boolean
  size?: 'sm' | 'default'
  className?: string
  'aria-label'?: string
  'aria-invalid'?: boolean
}

// El Select de Radix no admite "" como valor de una opción.
const SIN_VALOR = '__sin_valor__'

/** Lista desplegable del proyecto: opciones agrupadas y, si hace falta, una para dejar el dato vacío. */
export function Selector({ id, valor, onCambiar, grupos, vacio, placeholder, disabled, size, className, ...aria }: Props) {
  return (
    <Select
      value={valor === '' && vacio !== undefined ? SIN_VALOR : valor}
      onValueChange={(v) => onCambiar(v === SIN_VALOR ? '' : v)}
      disabled={disabled}
    >
      <SelectTrigger id={id} size={size} className={cn('w-full', className)} {...aria}>
        <SelectValue placeholder={placeholder} />
      </SelectTrigger>
      <SelectContent className="max-h-80 max-w-[calc(100vw-2rem)]">
        {vacio !== undefined && <SelectItem value={SIN_VALOR}>{vacio}</SelectItem>}
        {grupos.map((g, i) => (
          <SelectGroup key={g.titulo ?? i}>
            {g.titulo && <SelectLabel>{g.titulo}</SelectLabel>}
            {g.opciones.map((o) => (
              <SelectItem key={o.valor} value={o.valor} disabled={o.deshabilitada}>
                {o.etiqueta}
              </SelectItem>
            ))}
          </SelectGroup>
        ))}
      </SelectContent>
    </Select>
  )
}
