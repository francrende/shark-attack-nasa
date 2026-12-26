import { useState, type FormEvent } from 'react'
import { Check, Pentagon, Plus, Trash2, Undo2 } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Skeleton } from '@/components/ui/skeleton'
import { cn } from '@/lib/utils'
import type { MapSearchResult } from '../services/geocodeClient'
import { getFieldColorByIndex } from '../theme/mapColors'
import type { UserField } from '../types/api'
import { calculatePolygonAreaHa } from '../utils/geo'
import { formatNumero } from '../utils/formatters'
import { Aviso } from './Aviso'
import { MapSearchBar } from './MapSearchBar'

/** Hasta esta cantidad los lotes van a la vista; con más, en una lista desplegable. */
const LOTES_A_LA_VISTA = 4
const VERTICES_MINIMOS = 3

interface Props {
  fields: UserField[]
  selectedFieldId: string | null
  selectedProvinces: string[]
  isLoading: boolean
  isSaving: boolean
  errorMsg: string | null
  isDrawing: boolean
  editingField: UserField | null
  customPolygon: [number, number][]
  onOpenMapSettings: () => void
  onSelectSearchLocation: (result: MapSearchResult) => void
  onSelectField: (field: UserField) => void
  onStartDrawing: () => void
  onCancelDrawing: () => void
  onUndoVertex: () => void
  onClearPolygon: () => void
  onSaveField: (nombre: string) => Promise<void>
}

/** Controles que flotan sobre el mapa: buscar y elegir lote, o marcar el polígono de uno. */
export function BarraLotes(props: Props) {
  const { isDrawing, editingField, errorMsg } = props
  return (
    <div className="absolute inset-x-3 top-3 z-[450] flex flex-col gap-2 sm:inset-x-4 sm:top-4">
      {isDrawing ? <BarraDibujo key={editingField?.id ?? 'nuevo'} {...props} /> : <BarraSeleccion {...props} />}
      {errorMsg && (
        <Aviso tono="error" className="shadow-md">
          {errorMsg}
        </Aviso>
      )}
    </div>
  )
}

function Punto({ indice }: { indice: number }) {
  return (
    <span
      className="size-2.5 shrink-0 rounded-full"
      style={{ backgroundColor: getFieldColorByIndex(indice).hex }}
      aria-hidden="true"
    />
  )
}

function BarraSeleccion({
  fields,
  selectedFieldId,
  selectedProvinces,
  isLoading,
  onOpenMapSettings,
  onSelectSearchLocation,
  onSelectField,
  onStartDrawing,
}: Props) {
  return (
    <div className="flex flex-wrap items-center gap-2 sm:gap-3">
      <MapSearchBar
        selectedProvinces={selectedProvinces}
        onOpenMapSettings={onOpenMapSettings}
        onSelectLocation={onSelectSearchLocation}
      />
      <div className="flex min-w-0 flex-1 items-center gap-2 max-sm:basis-full">
        {isLoading ? (
          <Skeleton className="h-10 w-48 shadow-md" aria-label="Cargando campos" />
        ) : fields.length > LOTES_A_LA_VISTA ? (
          <Select
            value={selectedFieldId ?? ''}
            onValueChange={(id) => {
              const elegido = fields.find((f) => f.id === id)
              if (elegido) onSelectField(elegido)
            }}
          >
            <SelectTrigger aria-label="Lote" className="w-full max-w-60 border-transparent bg-popover font-medium shadow-md data-[size=default]:h-10">
              <SelectValue placeholder="Seleccione un lote" />
            </SelectTrigger>
            <SelectContent className="max-h-80">
              {fields.map((f, i) => (
                <SelectItem key={f.id} value={f.id}>
                  <Punto indice={i} />
                  {f.nombre}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        ) : (
          fields.length > 0 && (
            <div role="group" aria-label="Lotes" className="scroll-discreto flex max-w-full gap-1 rounded-md bg-popover p-1 shadow-md">
              {fields.map((f, i) => {
                const elegido = f.id === selectedFieldId
                return (
                  <button
                    key={f.id}
                    type="button"
                    aria-pressed={elegido}
                    onClick={() => onSelectField(f)}
                    className={cn(
                      'flex h-8 max-w-44 shrink-0 cursor-pointer items-center gap-2 rounded-sm px-3 text-sm font-medium transition-colors outline-none hover:bg-accent focus-visible:ring-[3px] focus-visible:ring-ring/50 pointer-coarse:h-11',
                      elegido && 'bg-primary-soft font-semibold text-primary-dark hover:bg-primary-soft'
                    )}
                  >
                    <Punto indice={i} />
                    <span className="truncate">{f.nombre}</span>
                  </button>
                )
              })}
            </div>
          )
        )}
        <Button type="button" variant="secondary" className="h-10 shrink-0 shadow-md" onClick={onStartDrawing} aria-label="Nuevo campo" title="Nuevo campo">
          <Plus aria-hidden="true" />
          {fields.length === 0 && 'Nuevo campo'}
        </Button>
      </div>
    </div>
  )
}

function BarraDibujo({ editingField, customPolygon, isSaving, onCancelDrawing, onUndoVertex, onClearPolygon, onSaveField }: Props) {
  const [nombre, setNombre] = useState(editingField?.nombre ?? '')
  const vertices = customPolygon.length
  const completo = vertices >= VERTICES_MINIMOS
  const titulo = editingField ? 'Editar polígono del campo' : 'Delimitar nuevo campo'

  const enviar = (e: FormEvent) => {
    e.preventDefault()
    if (completo && nombre.trim()) void onSaveField(nombre.trim())
  }

  return (
    <form aria-label={titulo} onSubmit={enviar} className="flex flex-wrap items-center gap-2 rounded-lg bg-popover p-3 shadow-md">
      <Input
        value={nombre}
        onChange={(e) => setNombre(e.target.value)}
        placeholder="Nombre del campo, por ejemplo: Lote Norte"
        aria-label="Nombre del campo"
        disabled={isSaving}
        className="min-w-48 flex-1"
      />
      <div className="flex flex-wrap gap-1">
        <Button type="button" variant="ghost" onClick={onUndoVertex} disabled={vertices === 0 || isSaving}>
          <Undo2 aria-hidden="true" />
          Deshacer
        </Button>
        <Button type="button" variant="ghost" onClick={onClearPolygon} disabled={vertices === 0 || isSaving}>
          <Trash2 aria-hidden="true" />
          Limpiar
        </Button>
        <Button type="button" variant="ghost" onClick={onCancelDrawing} disabled={isSaving}>
          Cancelar
        </Button>
        <Button type="submit" variant="action" disabled={!completo || !nombre.trim() || isSaving}>
          <Check aria-hidden="true" />
          {isSaving ? 'Guardando…' : editingField ? 'Guardar cambios' : 'Guardar campo'}
        </Button>
      </div>
      <p className="flex w-full items-center gap-1.5 text-sm text-muted-foreground tabular-nums" aria-live="polite">
        <Pentagon size={14} aria-hidden="true" />
        {completo
          ? `${vertices} esquinas · ${formatNumero(Math.round(calculatePolygonAreaHa(customPolygon)))} ha. Arrastre las esquinas para ajustar.`
          : `Marque las esquinas en el mapa: ${vertices} de ${VERTICES_MINIMOS} como mínimo.`}
      </p>
    </form>
  )
}
