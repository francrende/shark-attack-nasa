import { useState } from 'react'
import { CircleCheck, FlaskConical, Sparkles, Undo2, Upload } from 'lucide-react'
import { toast } from 'sonner'
import { Aviso } from '@/components/Aviso'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Separator } from '@/components/ui/separator'
import { cn } from '@/lib/utils'
import type { ImportacionResponse, RevisionImportacion, TipoImportacion, UserField } from '../../types/api'
import {
  confirmarImportacion,
  deshacerImportacion,
  revisarImportacion,
  subirPlanilla,
} from '../../services/gestionClient'
import { ETIQUETAS_TIPO, plural } from './etiquetas'
import { HistorialImportaciones } from './HistorialImportaciones'
import { Plantillas } from './Plantillas'
import { SubirArchivo } from './SubirArchivo'
import { VistaPrevia } from './VistaPrevia'

interface Props {
  abierto: boolean
  onAbiertoChange: (abierto: boolean) => void
  token: string
  lotes: UserField[]
  /** Lote que se está viendo: queda elegido al abrir. null = varios lotes. */
  fieldId: string | null
  /** Avisa que se guardaron o se borraron datos importados. */
  onImportado: () => void
  onVerLote: (lote: UserField) => void
}

/** suelo: informe de laboratorio, con reglas. libre: cualquier planilla, interpretada por el sistema. */
type Opcion = 'suelo' | 'libre'

const AVISO_LIBRE =
  'Para entender el archivo se envía una muestra de hasta 20 filas a un servicio de inteligencia artificial ' +
  '(Anthropic). No se guarda nada hasta que usted confirme.'

const OPCIONES = [
  {
    id: 'suelo',
    Icono: FlaskConical,
    titulo: 'Análisis de suelo de laboratorio',
    detalle: 'El informe que le manda el laboratorio, con fósforo, materia orgánica, pH y otros nutrientes.',
  },
  {
    id: 'libre',
    Icono: Sparkles,
    titulo: 'Otra planilla',
    detalle: 'Gastos, labores, lluvias, un cuaderno de campo o cualquier registro propio. El sistema propone cómo guardarla.',
  },
] as const

function mensaje(err: unknown, porDefecto: string): string {
  return err instanceof Error ? err.message : porDefecto
}

/** Lote al que conviene ir después de importar: el elegido o el primero que aparece en las filas. */
function loteDestino(importacion: ImportacionResponse, lotes: UserField[]): UserField | null {
  if (importacion.field_id) return lotes.find((l) => l.id === importacion.field_id) ?? null
  for (const hoja of importacion.hojas) {
    const nombre = hoja.muestra.find((f) => f.lote)?.lote
    const lote = nombre ? lotes.find((l) => l.nombre === nombre) : undefined
    if (lote) return lote
  }
  return null
}

/** Modal para importar: elegir el tipo, subir el archivo, revisar cómo se interpretó y confirmar. */
export function ImportarPlanilla({ abierto, onAbiertoChange, ...props }: Props) {
  return (
    <Dialog open={abierto} onOpenChange={onAbiertoChange}>
      <DialogContent
        className="flex max-h-[92dvh] flex-col gap-0 p-0 sm:max-w-4xl"
        // Un clic afuera no descarta una planilla a medio revisar.
        onInteractOutside={(e) => e.preventDefault()}
      >
        <DialogHeader className="border-b px-6 py-4 text-left">
          <DialogTitle className="text-xl">Importar planilla</DialogTitle>
          <DialogDescription>Nada se guarda hasta que confirme, y después lo puede deshacer.</DialogDescription>
        </DialogHeader>
        <Contenido {...props} />
      </DialogContent>
    </Dialog>
  )
}

function Contenido({ token, lotes, fieldId, onImportado, onVerLote }: Omit<Props, 'abierto' | 'onAbiertoChange'>) {
  const [importacion, setImportacion] = useState<ImportacionResponse | null>(null)
  const [opcion, setOpcion] = useState<Opcion | null>(null)
  const [ocupado, setOcupado] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [confirmarDeshacer, setConfirmarDeshacer] = useState(false)

  const ejecutar = async (accion: () => Promise<void>, porDefecto: string) => {
    setOcupado(true)
    setError(null)
    try {
      await accion()
    } catch (err: unknown) {
      setError(mensaje(err, porDefecto))
    } finally {
      setOcupado(false)
    }
  }

  const subir = (archivo: File, destino: string | null) =>
    ejecutar(async () => {
      const opciones =
        opcion === 'libre'
          ? { modo: 'libre' as const }
          : { modo: 'estructurada' as const, tipo: 'analisis_suelo' as const }
      setImportacion(await subirPlanilla(token, archivo, destino, opciones))
    }, 'No fue posible leer el archivo.')

  const revisar = (revision: RevisionImportacion) => {
    if (!importacion) return
    void ejecutar(
      async () => setImportacion(await revisarImportacion(token, importacion.id, revision)),
      'No fue posible aplicar el cambio.'
    )
  }

  const confirmar = () => {
    if (!importacion) return
    void ejecutar(async () => {
      const guardada = await confirmarImportacion(token, importacion.id)
      setImportacion(guardada)
      toast.success(`Planilla importada: ${plural(guardada.filas_ok, 'dato guardado', 'datos guardados')}.`)
      onImportado()
    }, 'No fue posible guardar la planilla.')
  }

  const volverAlInicio = () => {
    setImportacion(null)
    setError(null)
    setConfirmarDeshacer(false)
  }

  const descartarODeshacer = () => {
    if (!importacion) return
    const estabaGuardada = importacion.estado === 'confirmada'
    void ejecutar(async () => {
      await deshacerImportacion(token, importacion.id)
      if (estabaGuardada) {
        toast.success('Se deshizo la importación.')
        onImportado()
      }
      volverAlInicio()
    }, 'No fue posible deshacer la importación.')
  }

  const destino = importacion ? loteDestino(importacion, lotes) : null

  if (importacion?.estado === 'vista_previa') {
    return (
      <VistaPrevia
        importacion={importacion}
        lotes={lotes}
        ocupado={ocupado}
        error={error}
        onRevisar={revisar}
        onConfirmar={confirmar}
        onDescartar={descartarODeshacer}
      />
    )
  }

  if (importacion?.estado === 'confirmada') {
    return (
      <div className="flex flex-col gap-4 overflow-y-auto px-6 py-5" aria-live="polite">
        <h3 className="flex items-center gap-2 text-lg text-primary-dark">
          <CircleCheck size={20} className="text-risk-low" aria-hidden="true" />
          Se guardaron {plural(importacion.filas_ok, 'dato', 'datos')}
        </h3>
        <ul className="list-disc pl-5 text-sm">
          {(Object.entries(importacion.insertados) as [TipoImportacion, number][]).map(([tipo, n]) => (
            <li key={tipo}>
              {ETIQUETAS_TIPO[tipo]}: {plural(n, 'registro', 'registros')}
            </li>
          ))}
        </ul>
        {importacion.filas_error > 0 && (
          <p className="text-sm text-muted-foreground">
            {plural(importacion.filas_error, 'fila con error no se guardó', 'filas con error no se guardaron')}.
          </p>
        )}
        {importacion.avisos.map((a) => (
          <Aviso key={a}>{a}</Aviso>
        ))}
        {error && <Aviso tono="error">{error}</Aviso>}
        {confirmarDeshacer ? (
          <div className="flex flex-wrap items-center justify-end gap-2">
            <p className="mr-auto text-sm">Se borran todos los datos que se acaban de guardar.</p>
            <Button type="button" variant="ghost" onClick={() => setConfirmarDeshacer(false)}>
              Cancelar
            </Button>
            <Button type="button" variant="destructive" onClick={descartarODeshacer} disabled={ocupado}>
              Sí, deshacer
            </Button>
          </div>
        ) : (
          <div className="flex flex-wrap items-center justify-end gap-2">
            <Button type="button" variant="ghost" className="sm:mr-auto" onClick={() => setConfirmarDeshacer(true)}>
              <Undo2 aria-hidden="true" />
              Deshacer esta importación
            </Button>
            <Button type="button" variant="outline" onClick={volverAlInicio}>
              <Upload aria-hidden="true" />
              Importar otra planilla
            </Button>
            {destino && (
              <Button type="button" variant="action" onClick={() => onVerLote(destino)}>
                Ver el lote {destino.nombre}
              </Button>
            )}
          </div>
        )}
      </div>
    )
  }

  return (
    <div className="flex flex-col gap-5 overflow-y-auto px-6 py-5">
      <div className="grid gap-3 sm:grid-cols-2" role="radiogroup" aria-label="Qué planilla quiere importar">
        {OPCIONES.map(({ id, Icono, titulo, detalle }) => (
          <button
            key={id}
            type="button"
            role="radio"
            aria-checked={opcion === id}
            onClick={() => setOpcion(id)}
            disabled={ocupado}
            className={cn(
              'flex cursor-pointer items-start gap-3 rounded-md border bg-card p-4 text-left transition-colors outline-none hover:border-primary focus-visible:ring-[3px] focus-visible:ring-ring/50 disabled:cursor-default',
              opcion === id && 'border-primary bg-primary-soft'
            )}
          >
            <Icono size={20} className="mt-0.5 shrink-0 text-earth-brown-dark" aria-hidden="true" />
            <span className="flex flex-col gap-1">
              <span className="text-sm font-semibold">{titulo}</span>
              <span className="text-sm text-muted-foreground">{detalle}</span>
            </span>
          </button>
        ))}
      </div>
      {opcion && (
        <SubirArchivo
          key={opcion}
          lotes={lotes}
          fieldIdInicial={fieldId}
          ocupado={ocupado}
          aviso={opcion === 'libre' ? AVISO_LIBRE : null}
          textoOcupado={opcion === 'libre' ? 'Interpretando el archivo…' : 'Leyendo el archivo…'}
          onSubir={subir}
        />
      )}
      {error && <Aviso tono="error">{error}</Aviso>}
      {opcion === 'suelo' && <Plantillas tipos={['analisis_suelo']} />}
      <Separator />
      <HistorialImportaciones token={token} lotes={lotes} onDeshecha={onImportado} />
    </div>
  )
}
