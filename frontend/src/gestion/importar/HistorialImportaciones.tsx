import { useCallback, useEffect, useMemo, useState } from 'react'
import { Undo2 } from 'lucide-react'
import { toast } from 'sonner'
import { Aviso } from '@/components/Aviso'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Skeleton } from '@/components/ui/skeleton'
import type { ImportacionResumen, UserField } from '../../types/api'
import { deshacerImportacion, listarImportaciones } from '../../services/gestionClient'
import { formatHumanDate, formatNumero } from '../../utils/formatters'
import { TablaDatos, type ColumnaDatos } from '../TablaDatos'
import { ETIQUETAS_TIPO, plural } from './etiquetas'

interface Props {
  token: string
  lotes: UserField[]
  /** Avisa que se borraron datos importados. */
  onDeshecha: () => void
}

/** Todas las importaciones, también las de varios lotes: desde acá se deshace cualquiera. */
export function HistorialImportaciones({ token, lotes, onDeshecha }: Props) {
  const [importaciones, setImportaciones] = useState<ImportacionResumen[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [aConfirmar, setAConfirmar] = useState<string | null>(null)
  const [deshaciendo, setDeshaciendo] = useState(false)

  const cargar = useCallback(() => {
    listarImportaciones(token, null)
      .then((lista) => {
        setImportaciones(lista)
        setError(null)
      })
      .catch((err: unknown) => {
        setError(err instanceof Error ? err.message : 'No fue posible cargar las importaciones.')
      })
  }, [token])

  useEffect(() => {
    cargar()
  }, [cargar])

  const deshacer = async (id: string) => {
    setDeshaciendo(true)
    try {
      const actualizada = await deshacerImportacion(token, id)
      setImportaciones((lista) => lista?.map((i) => (i.id === id ? actualizada : i)) ?? null)
      setAConfirmar(null)
      toast.success('Se deshizo la importación.')
      onDeshecha()
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : 'No fue posible deshacer la importación.')
    } finally {
      setDeshaciendo(false)
    }
  }

  const columnas = useMemo<ColumnaDatos<ImportacionResumen>[]>(() => {
    const nombreLote = (id: string | null) =>
      id ? (lotes.find((l) => l.id === id)?.nombre ?? 'Lote borrado') : 'Varios lotes'
    return [
      { id: 'archivo', titulo: 'Archivo', orden: (i) => i.archivo_nombre, celda: (i) => <span className="break-all">{i.archivo_nombre}</span> },
      { id: 'fecha', titulo: 'Fecha', orden: (i) => i.created_at, celda: (i) => formatHumanDate(i.created_at.slice(0, 10)) },
      { id: 'datos', titulo: 'Datos', celda: (i) => i.tipos.map((t) => ETIQUETAS_TIPO[t]).join(', ') || '—' },
      { id: 'lote', titulo: 'Lote', orden: (i) => nombreLote(i.field_id), celda: (i) => nombreLote(i.field_id) },
      { id: 'filas', titulo: 'Filas', numerica: true, orden: (i) => i.filas_ok, celda: (i) => formatNumero(i.filas_ok) },
    ]
  }, [lotes])

  return (
    <section aria-label="Importaciones anteriores" className="flex flex-col gap-2">
      <h3 className="font-sans text-sm font-semibold tracking-normal text-foreground">Importaciones anteriores</h3>
      {error && (
        <Aviso tono="error" onReintentar={cargar}>
          {error}
        </Aviso>
      )}
      {importaciones === null && !error && <Skeleton className="h-10" />}
      {importaciones?.length === 0 && <p className="text-sm text-muted-foreground">Todavía no importó ninguna planilla.</p>}
      {importaciones && importaciones.length > 0 && (
        <TablaDatos
          etiqueta="Importaciones anteriores"
          columnas={columnas}
          filas={importaciones}
          idDe={(i) => i.id}
          claseFila={(i) => (i.estado === 'deshecha' ? 'text-muted-foreground' : undefined)}
          acciones={(i) =>
            i.estado === 'deshecha' ? (
              <Badge variant="suave">Deshecha</Badge>
            ) : aConfirmar === i.id ? (
              <>
                <span className="text-sm font-medium">¿Borrar {plural(i.filas_ok, 'dato', 'datos')}?</span>
                <Button type="button" variant="destructive" size="sm" onClick={() => deshacer(i.id)} disabled={deshaciendo}>
                  Sí, deshacer
                </Button>
                <Button type="button" variant="ghost" size="sm" onClick={() => setAConfirmar(null)}>
                  Cancelar
                </Button>
              </>
            ) : i.estado === 'confirmada' ? (
              <Button type="button" variant="ghost" size="sm" onClick={() => setAConfirmar(i.id)}>
                <Undo2 aria-hidden="true" />
                Deshacer
              </Button>
            ) : null
          }
        />
      )}
    </section>
  )
}
