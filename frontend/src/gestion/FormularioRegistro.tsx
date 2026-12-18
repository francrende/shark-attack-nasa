import { useState, type FormEvent } from 'react'
import type { FieldCampaign } from '../types/api'
import type { RegistroGuardado } from '../services/gestionClient'
import type { CampoFormulario, DefinicionRegistro } from './definiciones'
import { etiquetaCampana } from './campanas'

type Valores = Record<string, string | boolean>

interface Props {
  definicion: DefinicionRegistro
  campanas: FieldCampaign[]
  /** Si viene, el formulario edita ese registro; si no, crea uno nuevo. */
  registro?: RegistroGuardado | null
  onGuardar: (datos: Record<string, unknown>) => Promise<void>
  onCancelar: () => void
}

function valorInicial(campo: CampoFormulario, registro?: RegistroGuardado | null): string | boolean {
  const guardado = registro?.[campo.clave]
  if (campo.tipo === 'siNo') return typeof guardado === 'boolean' ? guardado : Boolean(campo.inicial)
  if (guardado !== null && guardado !== undefined) return String(guardado)
  if (registro) return ''
  if (campo.tipo === 'fecha') return new Date().toISOString().slice(0, 10)
  return typeof campo.inicial === 'string' ? campo.inicial : ''
}

/** Acepta coma decimal y punto de miles ("1.234,5") o punto decimal ("12.5"). */
function aNumero(texto: string): number | null {
  const t = texto.trim()
  const limpio = t.includes(',') ? t.replace(/\./g, '').replace(',', '.') : t
  if (limpio === '') return null
  const n = Number(limpio)
  return Number.isFinite(n) ? n : Number.NaN
}

function validar(campo: CampoFormulario, valor: string | boolean): string | null {
  if (campo.tipo === 'siNo') return null
  const texto = String(valor).trim()
  if (!texto) return campo.requerido ? `Complete ${campo.etiqueta.toLowerCase()}.` : null
  if (campo.tipo === 'numero') {
    const n = aNumero(texto)
    if (n === null || Number.isNaN(n)) return `${campo.etiqueta}: ingrese un número.`
    if (campo.min !== undefined && n < campo.min) return `${campo.etiqueta} no puede ser menor que ${campo.min}.`
    if (campo.max !== undefined && n > campo.max) return `${campo.etiqueta} no puede ser mayor que ${campo.max}.`
  }
  return null
}

/**
 * Arma el cuerpo del pedido. Al editar manda solo lo que cambió: así un dato calculado por el
 * sistema (por ejemplo, el nitrógeno de una fertilización) se sigue recalculando y no queda
 * marcado como cargado a mano.
 */
function aDatos(campos: CampoFormulario[], valores: Valores, iniciales: Valores | null): Record<string, unknown> {
  const editando = iniciales !== null
  const datos: Record<string, unknown> = {}
  for (const campo of campos) {
    const valor = valores[campo.clave]
    if (editando && valor === iniciales[campo.clave]) continue
    if (campo.tipo === 'siNo') {
      datos[campo.clave] = Boolean(valor)
      continue
    }
    const texto = String(valor ?? '').trim()
    if (!texto) {
      // Al editar, vaciar un campo lo borra; al crear, se omite y queda el valor por defecto.
      if (editando) datos[campo.clave] = null
      continue
    }
    datos[campo.clave] = campo.tipo === 'numero' ? aNumero(texto) : texto
  }
  return datos
}

export function FormularioRegistro({ definicion, campanas, registro, onGuardar, onCancelar }: Props) {
  const [iniciales] = useState<Valores>(() =>
    Object.fromEntries(definicion.campos.map((c) => [c.clave, valorInicial(c, registro)]))
  )
  const [valores, setValores] = useState<Valores>(iniciales)
  const [error, setError] = useState<string | null>(null)
  const [guardando, setGuardando] = useState(false)
  const editando = Boolean(registro)

  const cambiar = (clave: string, valor: string | boolean) => setValores((v) => ({ ...v, [clave]: valor }))

  const enviar = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    for (const campo of definicion.campos) {
      const problema = validar(campo, valores[campo.clave])
      if (problema) {
        setError(problema)
        return
      }
    }
    const datos = aDatos(definicion.campos, valores, editando ? iniciales : null)
    if (editando && Object.keys(datos).length === 0) {
      onCancelar()
      return
    }
    setError(null)
    setGuardando(true)
    try {
      await onGuardar(datos)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No fue posible guardar el dato.')
      setGuardando(false)
    }
  }

  return (
    <form className="gestion-form" onSubmit={enviar} noValidate>
      <p className="gestion-form-titulo">
        {editando ? `Editar ${definicion.singular}` : `Agregar ${definicion.singular}`}
      </p>
      <div className="gestion-form-grid">
        {definicion.campos.map((campo) => {
          const id = `campo-${definicion.ruta}-${campo.clave}`
          const valor = valores[campo.clave]
          const ancho = campo.tipo === 'textoLargo' ? 'gestion-campo ancho-completo' : 'gestion-campo'
          return (
            <div key={campo.clave} className={ancho}>
              {campo.tipo === 'siNo' ? (
                <label className="gestion-check" htmlFor={id}>
                  <input id={id} type="checkbox" checked={Boolean(valor)} onChange={(e) => cambiar(campo.clave, e.target.checked)} />
                  <span>{campo.etiqueta}</span>
                </label>
              ) : (
                <>
                  <label htmlFor={id}>
                    {campo.etiqueta}
                    {campo.unidad ? ` (${campo.unidad})` : ''}
                    {campo.requerido ? ' *' : ''}
                  </label>
                  {campo.tipo === 'opciones' || campo.tipo === 'campana' ? (
                    <select id={id} value={String(valor)} onChange={(e) => cambiar(campo.clave, e.target.value)}>
                      {(!campo.requerido || campo.tipo === 'campana') && <option value="">Sin especificar</option>}
                      {campo.tipo === 'campana'
                        ? campanas.map((c) => (
                            <option key={c.id} value={c.id}>
                              {etiquetaCampana(c)}
                            </option>
                          ))
                        : campo.opciones?.map((o) => (
                            <option key={o.valor} value={o.valor}>
                              {o.etiqueta}
                            </option>
                          ))}
                    </select>
                  ) : campo.tipo === 'textoLargo' ? (
                    <textarea id={id} rows={2} value={String(valor)} onChange={(e) => cambiar(campo.clave, e.target.value)} />
                  ) : (
                    <input
                      id={id}
                      type={campo.tipo === 'fecha' ? 'date' : 'text'}
                      inputMode={campo.tipo === 'numero' ? 'decimal' : undefined}
                      value={String(valor)}
                      onChange={(e) => cambiar(campo.clave, e.target.value)}
                    />
                  )}
                </>
              )}
              {campo.ayuda && <span className="gestion-ayuda">{campo.ayuda}</span>}
            </div>
          )
        })}
      </div>
      {error && (
        <p className="gestion-error" role="alert">
          {error}
        </p>
      )}
      <div className="gestion-form-acciones">
        <button type="button" className="gestion-btn-secundario" onClick={onCancelar} disabled={guardando}>
          Cancelar
        </button>
        <button type="submit" className="gestion-btn-primario" disabled={guardando}>
          {guardando ? 'Guardando...' : 'Guardar'}
        </button>
      </div>
    </form>
  )
}
