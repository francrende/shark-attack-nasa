import { useCallback, useEffect, useState } from 'react'
import { Pencil, Plus, RotateCw, Trash2 } from 'lucide-react'
import type { FieldCampaign } from '../types/api'
import {
  borrarRegistro,
  crearRegistro,
  editarRegistro,
  listarRegistros,
  type RegistroGuardado,
} from '../services/gestionClient'
import { formatHumanDate, formatMonto, formatNumero } from '../utils/formatters'
import { etiquetaOpcion, type ColumnaTabla, type DefinicionRegistro } from './definiciones'
import { FormularioRegistro } from './FormularioRegistro'

interface Props {
  definicion: DefinicionRegistro
  token: string
  fieldId: string
  campanas: FieldCampaign[]
  /** Avisa que cambiaron los datos, para recargar la ficha. */
  onCambio: () => void
}

function celda(columna: ColumnaTabla, registro: RegistroGuardado): string {
  const valor = registro[columna.clave]
  if (valor === null || valor === undefined || valor === '') return '—'
  switch (columna.formato) {
    case 'fecha':
      return formatHumanDate(String(valor))
    case 'numero':
      return `${formatNumero(Number(valor))}${columna.unidad ? ` ${columna.unidad}` : ''}`
    case 'monto':
      return formatMonto(Number(valor), registro.moneda === 'ARS' ? 'ARS' : 'USD')
    case 'opcion':
      return etiquetaOpcion(columna.opciones, valor)
    case 'siNo':
      return valor ? 'Sí' : 'No'
    default:
      return String(valor)
  }
}

export function TablaRegistros({ definicion, token, fieldId, campanas, onCambio }: Props) {
  const [registros, setRegistros] = useState<RegistroGuardado[] | null>(null)
  const [errorCarga, setErrorCarga] = useState<string | null>(null)
  const [formulario, setFormulario] = useState<'nuevo' | RegistroGuardado | null>(null)
  const [confirmarBorrado, setConfirmarBorrado] = useState<string | null>(null)
  const [aviso, setAviso] = useState<string | null>(null)

  const cargar = useCallback(() => {
    listarRegistros(token, fieldId, definicion.ruta)
      .then((filas) => {
        setRegistros(filas)
        setErrorCarga(null)
      })
      .catch((err: unknown) => {
        setErrorCarga(err instanceof Error ? err.message : 'No fue posible cargar los datos.')
      })
  }, [token, fieldId, definicion.ruta])

  useEffect(() => {
    cargar()
  }, [cargar])

  const guardar = async (datos: Record<string, unknown>) => {
    const guardado =
      formulario && formulario !== 'nuevo'
        ? await editarRegistro(token, fieldId, definicion.ruta, formulario.id, datos)
        : await crearRegistro(token, fieldId, definicion.ruta, datos)
    setAviso(typeof guardado.aviso === 'string' ? guardado.aviso : null)
    setFormulario(null)
    cargar()
    onCambio()
  }

  const borrar = async (id: string) => {
    try {
      await borrarRegistro(token, fieldId, definicion.ruta, id)
      setConfirmarBorrado(null)
      cargar()
      onCambio()
    } catch (err) {
      setErrorCarga(err instanceof Error ? err.message : 'No fue posible borrar el dato.')
    }
  }

  return (
    <section className="gestion-seccion" aria-label={definicion.titulo}>
      <div className="gestion-seccion-encabezado">
        <h3>{definicion.titulo}</h3>
        {!formulario && (
          <button type="button" className="gestion-btn-agregar" onClick={() => { setAviso(null); setFormulario('nuevo') }}>
            <Plus size={15} aria-hidden="true" />
            <span>Agregar {definicion.singular}</span>
          </button>
        )}
      </div>

      {formulario && (
        <FormularioRegistro
          key={formulario === 'nuevo' ? 'nuevo' : formulario.id}
          definicion={definicion}
          campanas={campanas}
          registro={formulario === 'nuevo' ? null : formulario}
          onGuardar={guardar}
          onCancelar={() => setFormulario(null)}
        />
      )}

      {aviso && (
        <p className="gestion-aviso" role="status">
          {aviso}
        </p>
      )}

      {errorCarga && (
        <div className="gestion-error-bloque" role="alert">
          <span>{errorCarga}</span>
          <button type="button" className="gestion-btn-secundario" onClick={cargar}>
            <RotateCw size={14} aria-hidden="true" />
            <span>Reintentar</span>
          </button>
        </div>
      )}

      {registros === null && !errorCarga && (
        <div className="gestion-skeleton" aria-hidden="true">
          <span />
          <span />
          <span />
        </div>
      )}

      {registros !== null && registros.length === 0 && !formulario && (
        <p className="gestion-vacio">{definicion.vacio}</p>
      )}

      {registros !== null && registros.length > 0 && (
        <div className="gestion-tabla-wrap">
          <table className="gestion-tabla">
            <thead>
              <tr>
                {definicion.columnas.map((c) => (
                  <th key={c.clave} scope="col">
                    {c.etiqueta}
                  </th>
                ))}
                <th scope="col">
                  <span className="sr-only">Acciones</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {registros.map((r) => (
                <tr key={r.id}>
                  {definicion.columnas.map((c) => (
                    <td key={c.clave} className={c.formato === 'numero' || c.formato === 'monto' ? 'numero' : undefined}>
                      {celda(c, r)}
                    </td>
                  ))}
                  <td className="gestion-acciones-fila">
                    {confirmarBorrado === r.id ? (
                      <>
                        <span>¿Borrar?</span>
                        <button type="button" className="gestion-btn-peligro" onClick={() => borrar(r.id)}>
                          Borrar
                        </button>
                        <button type="button" className="gestion-btn-secundario" onClick={() => setConfirmarBorrado(null)}>
                          No
                        </button>
                      </>
                    ) : (
                      <>
                        <button
                          type="button"
                          className="gestion-btn-icono"
                          aria-label={`Editar ${definicion.singular} del ${celda({ clave: 'fecha', etiqueta: '', formato: 'fecha' }, r)}`}
                          onClick={() => { setAviso(null); setFormulario(r) }}
                        >
                          <Pencil size={15} aria-hidden="true" />
                        </button>
                        <button
                          type="button"
                          className="gestion-btn-icono"
                          aria-label={`Borrar ${definicion.singular} del ${celda({ clave: 'fecha', etiqueta: '', formato: 'fecha' }, r)}`}
                          onClick={() => setConfirmarBorrado(r.id)}
                        >
                          <Trash2 size={15} aria-hidden="true" />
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
