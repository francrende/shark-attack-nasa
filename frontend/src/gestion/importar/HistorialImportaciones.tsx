import { useCallback, useEffect, useState } from 'react'
import { RotateCw, Undo2 } from 'lucide-react'
import type { ImportacionResumen, UserField } from '../../types/api'
import { deshacerImportacion, listarImportaciones } from '../../services/gestionClient'
import { formatHumanDate, formatNumero } from '../../utils/formatters'
import { ETIQUETAS_TIPO, plural } from './etiquetas'

interface Props {
  token: string
  lotes: UserField[]
  /** Con lote, solo las importaciones de ese lote. */
  fieldId: string | null
  /** Cambia cuando hay una importación nueva, para recargar la lista. */
  version: number
}

export function HistorialImportaciones({ token, lotes, fieldId, version }: Props) {
  const [importaciones, setImportaciones] = useState<ImportacionResumen[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [aConfirmar, setAConfirmar] = useState<string | null>(null)
  const [deshaciendo, setDeshaciendo] = useState(false)

  const cargar = useCallback(() => {
    listarImportaciones(token, fieldId)
      .then((lista) => {
        setImportaciones(lista)
        setError(null)
      })
      .catch((err: unknown) => {
        setError(err instanceof Error ? err.message : 'No fue posible cargar las importaciones.')
      })
  }, [token, fieldId])

  useEffect(() => {
    cargar()
  }, [cargar, version])

  const deshacer = async (id: string) => {
    setDeshaciendo(true)
    try {
      const actualizada = await deshacerImportacion(token, id)
      setImportaciones((lista) => lista?.map((i) => (i.id === id ? actualizada : i)) ?? null)
      setAConfirmar(null)
      setError(null)
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'No fue posible deshacer la importación.')
    } finally {
      setDeshaciendo(false)
    }
  }

  const nombreLote = (id: string | null) =>
    id ? (lotes.find((l) => l.id === id)?.nombre ?? 'Lote borrado') : 'Varios lotes'

  return (
    <section className="gestion-seccion" aria-label="Importaciones anteriores">
      <div className="gestion-seccion-encabezado">
        <h3>Importaciones anteriores</h3>
        {error && (
          <button type="button" className="gestion-btn-secundario" onClick={cargar}>
            <RotateCw size={14} aria-hidden="true" />
            <span>Reintentar</span>
          </button>
        )}
      </div>
      {error && (
        <p className="gestion-error" role="alert">
          {error}
        </p>
      )}
      {importaciones === null && !error && (
        <div className="gestion-skeleton" aria-hidden="true">
          <span />
        </div>
      )}
      {importaciones?.length === 0 && <p className="gestion-vacio">Todavía no importó ninguna planilla.</p>}
      {importaciones && importaciones.length > 0 && (
        <div className="gestion-tabla-wrap">
          <table className="gestion-tabla">
            <thead>
              <tr>
                <th>Archivo</th>
                <th>Fecha</th>
                <th>Datos</th>
                {!fieldId && <th>Lote</th>}
                <th>Filas guardadas</th>
                <th>
                  <span className="sr-only">Acciones</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {importaciones.map((imp) => (
                <tr key={imp.id} className={imp.estado === 'deshecha' ? 'importar-fila-deshecha' : undefined}>
                  <td>{imp.archivo_nombre}</td>
                  <td>{formatHumanDate(imp.created_at.slice(0, 10))}</td>
                  <td>{imp.tipos.map((t) => ETIQUETAS_TIPO[t]).join(', ') || '—'}</td>
                  {!fieldId && <td>{nombreLote(imp.field_id)}</td>}
                  <td className="numero">{formatNumero(imp.filas_ok)}</td>
                  <td className="gestion-acciones-fila">
                    {imp.estado === 'deshecha' && <span className="gestion-etiqueta-suave">Deshecha</span>}
                    {imp.estado === 'confirmada' && aConfirmar !== imp.id && (
                      <button type="button" className="gestion-btn-secundario" onClick={() => setAConfirmar(imp.id)}>
                        <Undo2 size={14} aria-hidden="true" />
                        <span>Deshacer</span>
                      </button>
                    )}
                    {imp.estado === 'confirmada' && aConfirmar === imp.id && (
                      <>
                        <span>¿Borrar {plural(imp.filas_ok, 'dato', 'datos')}?</span>
                        <button
                          type="button"
                          className="gestion-btn-peligro"
                          onClick={() => deshacer(imp.id)}
                          disabled={deshaciendo}
                        >
                          Sí, deshacer
                        </button>
                        <button type="button" className="gestion-btn-secundario" onClick={() => setAConfirmar(null)}>
                          Cancelar
                        </button>
                      </>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  )
}
