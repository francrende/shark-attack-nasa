import { useState, type FormEvent } from 'react'
import { Sprout } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { CULTIVOS_CATALOGO } from '../data/demoFields'
import type { Campana, CultivoId } from '../types/api'
import { Aviso } from './Aviso'
import { Selector } from './Selector'

/** Cultivos con rinde MAGyP: los únicos con seguimiento (ML-18). */
const CULTIVOS_SEGUIBLES: CultivoId[] = [
  'trigo',
  'cebada',
  'maiz_temprano',
  'maiz_tardio',
  'soja_primera',
  'soja_segunda',
  'girasol',
  'sorgo',
]
const MAX_DIAS_ATRAS = 270

export interface DatosSiembra {
  cultivo: CultivoId
  campana: Campana
  fechaSiembra: string
}

function isoLocal(d: Date): string {
  const mm = String(d.getMonth() + 1).padStart(2, '0')
  const dd = String(d.getDate()).padStart(2, '0')
  return `${d.getFullYear()}-${mm}-${dd}`
}

function opcionesDe(campana: Campana) {
  return CULTIVOS_SEGUIBLES.filter((c) => CULTIVOS_CATALOGO[c]?.campana === campana).map((c) => ({
    valor: c,
    etiqueta: CULTIVOS_CATALOGO[c].nombre,
  }))
}

interface Props {
  abierto: boolean
  onAbiertoChange: (abierto: boolean) => void
  /** Cultivo ya elegido al abrir, si tiene seguimiento. Se puede cambiar. */
  cultivoSugerido?: string
  /** Registra la campaña; la promesa rechaza con un mensaje para mostrar. */
  onRegistrar: (datos: DatosSiembra) => Promise<void>
}

/**
 * La campaña sale del cultivo; se ofrecen los 8 cultivos con rinde (no solo los de la campaña vigente: en
 * noviembre un trigo sembrado en junio está en su período crítico).
 */
export function RegistrarSiembraDialog({ abierto, onAbiertoChange, cultivoSugerido, onRegistrar }: Props) {
  return (
    <Dialog open={abierto} onOpenChange={onAbiertoChange}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Registrar siembra</DialogTitle>
          <DialogDescription>Con la siembra cargada puede seguir la campaña semana a semana.</DialogDescription>
        </DialogHeader>
        {/* Se monta al abrir: el formulario arranca limpio y con la fecha de hoy al día. */}
        <Formulario cultivoSugerido={cultivoSugerido} onRegistrar={onRegistrar} onCerrar={() => onAbiertoChange(false)} />
      </DialogContent>
    </Dialog>
  )
}

function Formulario({
  cultivoSugerido,
  onRegistrar,
  onCerrar,
}: Pick<Props, 'cultivoSugerido' | 'onRegistrar'> & { onCerrar: () => void }) {
  const [{ hoy, minimo }] = useState(() => {
    const ahora = new Date()
    const desde = new Date(ahora)
    desde.setDate(desde.getDate() - MAX_DIAS_ATRAS)
    return { hoy: isoLocal(ahora), minimo: isoLocal(desde) }
  })
  const [cultivo, setCultivo] = useState<CultivoId | ''>(
    () => CULTIVOS_SEGUIBLES.find((c) => c === cultivoSugerido) ?? ''
  )
  const [fecha, setFecha] = useState('')
  const [enviando, setEnviando] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const fechaValida = fecha !== '' && fecha <= hoy && fecha >= minimo

  const enviar = async (e: FormEvent) => {
    e.preventDefault()
    if (!cultivo || !fechaValida) return
    setEnviando(true)
    setError(null)
    try {
      await onRegistrar({ cultivo, campana: CULTIVOS_CATALOGO[cultivo].campana, fechaSiembra: fecha })
      toast.success(`Se registró la siembra de ${CULTIVOS_CATALOGO[cultivo].nombre}.`)
      onCerrar()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No fue posible registrar la siembra.')
      setEnviando(false)
    }
  }

  return (
    <form className="flex flex-col gap-4" onSubmit={enviar}>
      <div className="flex flex-col gap-1.5">
        <label htmlFor="siembra-cultivo" className="text-sm font-medium">
          Cultivo
        </label>
        <Selector
          id="siembra-cultivo"
          valor={cultivo}
          onCambiar={(v) => setCultivo(v as CultivoId)}
          placeholder="Seleccione el cultivo"
          grupos={[
            { titulo: 'Cultivos de verano', opciones: opcionesDe('verano') },
            { titulo: 'Cultivos de invierno', opciones: opcionesDe('invierno') },
          ]}
        />
      </div>
      <div className="flex flex-col gap-1.5">
        <label htmlFor="siembra-fecha" className="text-sm font-medium">
          Fecha de siembra
        </label>
        <Input
          id="siembra-fecha"
          type="date"
          value={fecha}
          min={minimo}
          max={hoy}
          onChange={(e) => setFecha(e.target.value)}
          aria-invalid={fecha !== '' && !fechaValida}
          required
        />
        {fecha !== '' && !fechaValida && (
          <p className="text-sm text-destructive" role="alert">
            La fecha de siembra no puede ser futura ni de hace más de 9 meses.
          </p>
        )}
      </div>
      {error && <Aviso tono="error">{error}</Aviso>}
      <div className="flex justify-end gap-2">
        <Button type="button" variant="ghost" onClick={onCerrar}>
          Cancelar
        </Button>
        <Button type="submit" variant="action" disabled={!cultivo || !fechaValida || enviando}>
          <Sprout aria-hidden="true" />
          {enviando ? 'Registrando…' : 'Registrar siembra'}
        </Button>
      </div>
    </form>
  )
}
