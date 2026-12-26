import { useMemo, useState, type FormEvent } from 'react'
import { Pencil, Plus, Wheat } from 'lucide-react'
import { toast } from 'sonner'
import { Aviso } from '@/components/Aviso'
import { EstadoVacio } from '@/components/EstadoVacio'
import { RegistrarSiembraDialog, type DatosSiembra } from '@/components/RegistrarSiembraDialog'
import { Seccion } from '@/components/Seccion'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { createCampaign, updateCampaign } from '../services/fieldsClient'
import type { CampaignUpdateRequest, FieldCampaign } from '../types/api'
import { formatHumanDate, formatQq } from '../utils/formatters'
import { etiquetaCampana, nombreCultivo } from './campanas'
import { TablaDatos, type ColumnaDatos } from './TablaDatos'

const RINDE_MAXIMO_QQ = 250

interface Props {
  token: string
  fieldId: string
  campanas: FieldCampaign[]
  /** Abre el alta de siembra al entrar (cuando se llega desde «Cargar»). */
  abrirSiembra?: boolean
  onCambio: () => void
}

export function CampanasLote({ token, fieldId, campanas, abrirSiembra = false, onCambio }: Props) {
  const [siembra, setSiembra] = useState(abrirSiembra)
  const [editando, setEditando] = useState<FieldCampaign | null>(null)

  const columnas = useMemo<ColumnaDatos<FieldCampaign>[]>(
    () => [
      {
        id: 'cultivo',
        titulo: 'Cultivo',
        orden: (c) => nombreCultivo(c.cultivo),
        celda: (c) => <span className="font-medium">{nombreCultivo(c.cultivo)}</span>,
      },
      { id: 'siembra', titulo: 'Siembra', orden: (c) => c.fecha_inicio, celda: (c) => formatHumanDate(c.fecha_inicio) },
      {
        id: 'cosecha',
        titulo: 'Cosecha',
        orden: (c) => c.fecha_fin,
        celda: (c) => (c.fecha_fin ? formatHumanDate(c.fecha_fin) : <Badge variant="suave">En curso</Badge>),
      },
      {
        id: 'rinde',
        titulo: 'Rinde',
        numerica: true,
        orden: (c) => c.rinde_kg_ha,
        celda: (c) => (c.rinde_kg_ha !== null ? formatQq(c.rinde_kg_ha) : c.fecha_fin ? 'Sin cargar' : '—'),
      },
      { id: 'cultivar', titulo: 'Cultivar o híbrido', orden: (c) => c.cultivar, celda: (c) => c.cultivar || '—' },
    ],
    []
  )

  const registrar = async ({ cultivo, campana, fechaSiembra }: DatosSiembra) => {
    await createCampaign(token, fieldId, { cultivo, campana, fecha_inicio: fechaSiembra })
    onCambio()
  }

  const botonSiembra = (
    <Button type="button" variant="secondary" size="sm" onClick={() => setSiembra(true)}>
      <Plus aria-hidden="true" />
      Registrar siembra
    </Button>
  )

  return (
    <Seccion titulo="Campañas" accion={campanas.length > 0 ? botonSiembra : undefined}>
      {campanas.length === 0 ? (
        <EstadoVacio Icono={Wheat} accion={botonSiembra}>
          No hay campañas cargadas. Con ellas puede seguir el cultivo y calcular el balance de nutrientes.
        </EstadoVacio>
      ) : (
        <TablaDatos
          etiqueta="Campañas"
          columnas={columnas}
          filas={campanas}
          idDe={(c) => c.id}
          acciones={(c) => (
            <Button
              type="button"
              variant="ghost"
              size="icon-sm"
              aria-label={`Editar ${etiquetaCampana(c)}`}
              onClick={() => setEditando(c)}
            >
              <Pencil aria-hidden="true" />
            </Button>
          )}
        />
      )}

      <RegistrarSiembraDialog abierto={siembra} onAbiertoChange={setSiembra} onRegistrar={registrar} />
      <Dialog open={editando !== null} onOpenChange={(abierto) => !abierto && setEditando(null)}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Editar campaña</DialogTitle>
            <DialogDescription>{editando && etiquetaCampana(editando)}</DialogDescription>
          </DialogHeader>
          {editando && (
            <EditarCampana
              campana={editando}
              onCancelar={() => setEditando(null)}
              onGuardar={async (cambios) => {
                await updateCampaign(token, fieldId, editando.id, cambios)
                setEditando(null)
                toast.success('Se guardaron los cambios.')
                onCambio()
              }}
            />
          )}
        </DialogContent>
      </Dialog>
    </Seccion>
  )
}

function EditarCampana({
  campana,
  onGuardar,
  onCancelar,
}: {
  campana: FieldCampaign
  onGuardar: (cambios: CampaignUpdateRequest) => Promise<void>
  onCancelar: () => void
}) {
  const rindeInicial = campana.rinde_kg_ha !== null ? String(campana.rinde_kg_ha / 100).replace('.', ',') : ''
  const [cultivar, setCultivar] = useState(campana.cultivar ?? '')
  const [rinde, setRinde] = useState(rindeInicial)
  const [guardando, setGuardando] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const enviar = async (e: FormEvent) => {
    e.preventDefault()
    const cambios: CampaignUpdateRequest = { cultivar: cultivar.trim() || null }
    // Solo se manda si cambió: así el redondeo a quintales no altera un rinde ya cargado.
    if (campana.fecha_fin && rinde !== rindeInicial) {
      const qq = rinde.trim() === '' ? null : Number(rinde.replace(',', '.'))
      if (qq !== null && !(qq >= 0 && qq <= RINDE_MAXIMO_QQ)) {
        setError(`El rinde tiene que ser un número entre 0 y ${RINDE_MAXIMO_QQ} qq/ha.`)
        return
      }
      cambios.rinde_kg_ha = qq === null ? null : Math.round(qq * 100)
    }
    setGuardando(true)
    setError(null)
    try {
      await onGuardar(cambios)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No fue posible guardar los cambios.')
      setGuardando(false)
    }
  }

  return (
    <form className="flex flex-col gap-4" onSubmit={enviar}>
      {campana.fecha_fin && (
        <div className="flex flex-col gap-1.5">
          <label htmlFor="campana-rinde" className="text-sm font-medium">
            Rinde cosechado (qq/ha)
          </label>
          <Input id="campana-rinde" inputMode="decimal" value={rinde} onChange={(e) => setRinde(e.target.value)} placeholder="Por ejemplo: 32" />
        </div>
      )}
      <div className="flex flex-col gap-1.5">
        <label htmlFor="campana-cultivar" className="text-sm font-medium">
          Cultivar o híbrido
        </label>
        <Input id="campana-cultivar" value={cultivar} onChange={(e) => setCultivar(e.target.value)} />
      </div>
      {error && <Aviso tono="error">{error}</Aviso>}
      <div className="flex justify-end gap-2">
        <Button type="button" variant="ghost" onClick={onCancelar} disabled={guardando}>
          Cancelar
        </Button>
        <Button type="submit" variant="action" disabled={guardando}>
          {guardando ? 'Guardando…' : 'Guardar'}
        </Button>
      </div>
    </form>
  )
}
