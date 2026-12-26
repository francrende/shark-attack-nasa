import { useCallback, useEffect, useMemo, useState } from 'react'
import { NotebookPen, Pencil, Plus, Trash2 } from 'lucide-react'
import { toast } from 'sonner'
import { Aviso } from '@/components/Aviso'
import { EstadoVacio } from '@/components/EstadoVacio'
import { Seccion } from '@/components/Seccion'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Skeleton } from '@/components/ui/skeleton'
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
import { TablaDatos, type ColumnaDatos, type ValorOrdenable } from './TablaDatos'

interface Props {
  definicion: DefinicionRegistro
  token: string
  fieldId: string
  campanas: FieldCampaign[]
  /** Abre el formulario al entrar (cuando se llega desde «Cargar»). */
  abrirFormulario?: boolean
  /** Avisa que cambiaron los datos, para recargar la ficha. */
  onCambio: () => void
}

function celda(columna: ColumnaTabla, registro: RegistroGuardado): string {
  const valor = registro[columna.clave]
  if (valor === null || valor === undefined || valor === '') return '—'
  if (columna.texto) return columna.texto(registro)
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

function valorDeOrden(columna: ColumnaTabla, registro: RegistroGuardado): ValorOrdenable {
  const valor = registro[columna.clave]
  if (valor === null || valor === undefined || valor === '') return null
  if (columna.formato === 'numero' || columna.formato === 'monto') return Number(valor)
  return columna.formato === 'opcion' ? celda(columna, registro) : String(valor)
}

export function TablaRegistros({ definicion, token, fieldId, campanas, abrirFormulario = false, onCambio }: Props) {
  const [registros, setRegistros] = useState<RegistroGuardado[] | null>(null)
  const [errorCarga, setErrorCarga] = useState<string | null>(null)
  const [formulario, setFormulario] = useState<'nuevo' | RegistroGuardado | null>(abrirFormulario ? 'nuevo' : null)
  const [confirmarBorrado, setConfirmarBorrado] = useState<string | null>(null)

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

  const columnas = useMemo<ColumnaDatos<RegistroGuardado>[]>(
    () =>
      definicion.columnas.map((c) => ({
        id: c.clave,
        titulo: c.etiqueta,
        numerica: c.formato === 'numero' || c.formato === 'monto',
        // Pesos y dólares no se comparan entre sí: el monto no se ordena.
        orden: c.formato === 'monto' ? undefined : (r) => valorDeOrden(c, r),
        celda: (r) => celda(c, r),
      })),
    [definicion]
  )

  const guardar = async (datos: Record<string, unknown>) => {
    const editado = formulario !== null && formulario !== 'nuevo' ? formulario : null
    const guardado = editado
      ? await editarRegistro(token, fieldId, definicion.ruta, editado.id, datos)
      : await crearRegistro(token, fieldId, definicion.ruta, datos)
    setFormulario(null)
    toast.success(editado ? 'Se guardaron los cambios.' : 'Se guardó el dato.')
    if (typeof guardado.aviso === 'string') toast.warning(guardado.aviso, { duration: 10_000 })
    cargar()
    onCambio()
  }

  const borrar = async (id: string) => {
    try {
      await borrarRegistro(token, fieldId, definicion.ruta, id)
      setConfirmarBorrado(null)
      toast.success('Se borró el dato.')
      cargar()
      onCambio()
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'No fue posible borrar el dato.')
    }
  }

  const botonAgregar = (
    <Button type="button" variant="secondary" size="sm" onClick={() => setFormulario('nuevo')}>
      <Plus aria-hidden="true" />
      Agregar {definicion.singular}
    </Button>
  )
  const hayRegistros = registros !== null && registros.length > 0

  return (
    <Seccion titulo={definicion.titulo} accion={hayRegistros ? botonAgregar : undefined}>
      {errorCarga && (
        <Aviso tono="error" onReintentar={cargar}>
          {errorCarga}
        </Aviso>
      )}

      {registros === null && !errorCarga && (
        <div className="flex flex-col gap-2" aria-busy="true" aria-label={`Cargando ${definicion.titulo.toLowerCase()}`}>
          <Skeleton className="h-6" />
          <Skeleton className="h-10" />
          <Skeleton className="h-10" />
        </div>
      )}

      {registros?.length === 0 && (
        <EstadoVacio Icono={NotebookPen} accion={botonAgregar}>
          {definicion.vacio}
        </EstadoVacio>
      )}

      {hayRegistros && (
        <TablaDatos
          etiqueta={definicion.titulo}
          columnas={columnas}
          filas={registros}
          idDe={(r) => r.id}
          acciones={(r) => {
            const cual = `${definicion.singular} del ${formatHumanDate(r.fecha)}`
            return confirmarBorrado === r.id ? (
              <>
                <span className="text-sm font-medium">¿Borrar?</span>
                <Button type="button" variant="destructive" size="sm" onClick={() => borrar(r.id)}>
                  Borrar
                </Button>
                <Button type="button" variant="ghost" size="sm" onClick={() => setConfirmarBorrado(null)}>
                  Cancelar
                </Button>
              </>
            ) : (
              <>
                <Button type="button" variant="ghost" size="icon-sm" aria-label={`Editar ${cual}`} onClick={() => setFormulario(r)}>
                  <Pencil aria-hidden="true" />
                </Button>
                <Button type="button" variant="ghost" size="icon-sm" aria-label={`Borrar ${cual}`} onClick={() => setConfirmarBorrado(r.id)}>
                  <Trash2 aria-hidden="true" />
                </Button>
              </>
            )
          }}
        />
      )}

      <Dialog open={formulario !== null} onOpenChange={(abierto) => !abierto && setFormulario(null)}>
        <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-2xl">
          <DialogHeader>
            <DialogTitle>
              {formulario === 'nuevo' ? 'Agregar' : 'Editar'} {definicion.singular}
            </DialogTitle>
            <DialogDescription>Los datos con * son obligatorios.</DialogDescription>
          </DialogHeader>
          {formulario && (
            <FormularioRegistro
              definicion={definicion}
              campanas={campanas}
              registro={formulario === 'nuevo' ? null : formulario}
              ultimo={registros?.[0]}
              onGuardar={guardar}
              onCancelar={() => setFormulario(null)}
            />
          )}
        </DialogContent>
      </Dialog>
    </Seccion>
  )
}
