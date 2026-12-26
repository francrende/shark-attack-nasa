import { useState, type FormEvent } from 'react'
import { Trash2, Wheat } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { diaMes } from '../utils/lenguajeProductor'
import { Aviso } from './Aviso'

export interface DatosCierre {
  fechaFin: string
  /** Rinde cosechado en kg/ha (se carga en qq/ha); null si no se informa. */
  rindeKgHa: number | null
  notas: string | null
}

interface AccionesCampanaProps {
  nombreCultivo: string
  /** Fecha de siembra (ISO): la cosecha no puede ser anterior. */
  fechaSiembra: string
  onCerrar: (datos: DatosCierre) => Promise<void>
  onBorrar: () => Promise<void>
}

function hoyIso(): string {
  const d = new Date()
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}

/**
 * BACK-30 / FRONT-38: cerrar la campaña cuando se cosecha (fecha y, si se quiere, el rinde real)
 * o borrarla si se cargó por error. Cerrada, deja de aparecer como campaña en curso y pasa a
 * ser el "último cultivo" del lote.
 */
export function AccionesCampana({ nombreCultivo, fechaSiembra, onCerrar, onBorrar }: AccionesCampanaProps) {
  const [modo, setModo] = useState<'nada' | 'cerrar' | 'borrar'>('nada')
  const [hoy] = useState(hoyIso)
  const [fechaFin, setFechaFin] = useState<string>('')
  const [rindeQq, setRindeQq] = useState<string>('')
  const [notas, setNotas] = useState<string>('')
  const [enviando, setEnviando] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const rindeNum = rindeQq.trim() === '' ? null : Number(rindeQq.replace(',', '.'))
  const rindeValido = rindeNum === null || (Number.isFinite(rindeNum) && rindeNum >= 0 && rindeNum <= 250)
  const fechaValida = fechaFin !== '' && fechaFin >= fechaSiembra && fechaFin <= hoy

  const ejecutar = async (accion: () => Promise<void>, confirmacion: string) => {
    setEnviando(true)
    setError(null)
    try {
      await accion()
      setModo('nada')
      toast.success(confirmacion)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No fue posible guardar el cambio.')
    } finally {
      setEnviando(false)
    }
  }

  const cerrar = (e: FormEvent) => {
    e.preventDefault()
    if (!fechaValida || !rindeValido) return
    void ejecutar(() =>
      onCerrar({
        fechaFin,
        rindeKgHa: rindeNum === null ? null : Math.round(rindeNum * 100),
        notas: notas.trim() === '' ? null : notas.trim(),
      }),
      `Campaña de ${nombreCultivo} cerrada.`
    )
  }

  const abrir = (nuevo: 'cerrar' | 'borrar') => {
    setError(null)
    setModo(nuevo)
  }
  const alCambiar = (abierto: boolean) => {
    if (!abierto && !enviando) setModo('nada')
  }

  return (
    <div className="flex flex-wrap gap-2">
      <Button type="button" variant="outline" size="sm" onClick={() => abrir('cerrar')}>
        <Wheat aria-hidden="true" />
        Cerrar campaña
      </Button>
      <Button type="button" variant="ghost" size="sm" className="text-destructive" onClick={() => abrir('borrar')}>
        <Trash2 aria-hidden="true" />
        Borrar siembra
      </Button>

      <Dialog open={modo === 'cerrar'} onOpenChange={alCambiar}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Cerrar la campaña de {nombreCultivo}</DialogTitle>
            <DialogDescription>
              Con el rinde real del lote se puede comparar lo esperado con lo que pasó.
            </DialogDescription>
          </DialogHeader>
          <form className="flex flex-col gap-4" onSubmit={cerrar}>
            <label className="flex flex-col gap-1.5 text-sm font-medium">
              Fecha de cosecha
              <Input
                type="date"
                value={fechaFin}
                min={fechaSiembra}
                max={hoy}
                onChange={(e) => setFechaFin(e.target.value)}
                aria-invalid={fechaFin !== '' && !fechaValida}
                required
              />
              {fechaFin !== '' && !fechaValida && (
                <span className="font-normal text-destructive" role="alert">
                  La cosecha tiene que ser entre la siembra ({diaMes(fechaSiembra)}) y hoy.
                </span>
              )}
            </label>
            <label className="flex flex-col gap-1.5 text-sm font-medium">
              Rinde cosechado en qq/ha (opcional)
              <Input
                type="number"
                inputMode="decimal"
                min={0}
                max={250}
                step={0.5}
                value={rindeQq}
                onChange={(e) => setRindeQq(e.target.value)}
                aria-invalid={!rindeValido}
                placeholder="Ej.: 32"
              />
              {!rindeValido && (
                <span className="font-normal text-destructive" role="alert">
                  El rinde tiene que ser un número entre 0 y 250 qq/ha.
                </span>
              )}
            </label>
            <label className="flex flex-col gap-1.5 text-sm font-medium">
              Notas (opcional)
              <textarea
                rows={2}
                maxLength={1000}
                value={notas}
                onChange={(e) => setNotas(e.target.value)}
                placeholder="Ej.: granizo en febrero, se resembró una parte"
                className="w-full rounded-md border border-input bg-card px-3 py-2 text-sm font-normal outline-none focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50"
              />
            </label>
            {error && <Aviso tono="error">{error}</Aviso>}
            <div className="flex justify-end gap-2">
              <Button type="button" variant="ghost" onClick={() => setModo('nada')} disabled={enviando}>
                Cancelar
              </Button>
              <Button type="submit" variant="action" disabled={!fechaValida || !rindeValido || enviando}>
                {enviando ? 'Guardando…' : 'Cerrar campaña'}
              </Button>
            </div>
          </form>
        </DialogContent>
      </Dialog>

      <Dialog open={modo === 'borrar'} onOpenChange={alCambiar}>
        <DialogContent role="alertdialog">
          <DialogHeader>
            <DialogTitle>¿Borrar la siembra de {nombreCultivo}?</DialogTitle>
            <DialogDescription>
              Es la del {diaMes(fechaSiembra)}. Se borra también su seguimiento y no se puede deshacer.
            </DialogDescription>
          </DialogHeader>
          {error && <Aviso tono="error">{error}</Aviso>}
          <div className="flex justify-end gap-2">
            <Button type="button" variant="ghost" onClick={() => setModo('nada')} disabled={enviando}>
              Cancelar
            </Button>
            <Button
              type="button"
              variant="destructive"
              onClick={() => void ejecutar(onBorrar, `Siembra de ${nombreCultivo} borrada.`)}
              disabled={enviando}
            >
              {enviando ? 'Borrando…' : 'Sí, borrar'}
            </Button>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  )
}
