import { useState, type FormEvent } from 'react'
import { Aviso } from '@/components/Aviso'
import { Selector } from '@/components/Selector'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import { Input } from '@/components/ui/input'
import { cn } from '@/lib/utils'
import type { FieldCampaign } from '../types/api'
import type { RegistroGuardado } from '../services/gestionClient'
import type { CampoFormulario, DefinicionRegistro, Opcion, ValoresFormulario as Valores } from './definiciones'
import { etiquetaCampana } from './campanas'
import { hoyIso } from '../utils/formatters'

interface Props {
  definicion: DefinicionRegistro
  campanas: FieldCampaign[]
  /** Si viene, el formulario edita ese registro; si no, crea uno nuevo. */
  registro?: RegistroGuardado | null
  /** El último cargado, para arrancar con los campos que se recuerdan. */
  ultimo?: RegistroGuardado | null
  onGuardar: (datos: Record<string, unknown>) => Promise<void>
  onCancelar: () => void
}

function valorInicial(campo: CampoFormulario, registro?: RegistroGuardado | null, ultimo?: RegistroGuardado | null): string | boolean {
  const guardado = registro?.[campo.clave]
  if (campo.tipo === 'siNo') return typeof guardado === 'boolean' ? guardado : Boolean(campo.inicial)
  if (guardado !== null && guardado !== undefined) return String(guardado)
  if (registro) return ''
  if (campo.tipo === 'fecha') return hoyIso()
  if (campo.recordar && typeof ultimo?.[campo.clave] === 'string') return String(ultimo[campo.clave])
  return typeof campo.inicial === 'string' ? campo.inicial : ''
}

/** Un valor guardado que no está en la lista (de una importación) se sigue viendo y se puede conservar. */
function opcionesCon(opciones: Opcion[], valor: string): Opcion[] {
  return !valor || opciones.some((o) => o.valor === valor) ? opciones : [...opciones, { valor, etiqueta: valor }]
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

export function FormularioRegistro({ definicion, campanas, registro, ultimo, onGuardar, onCancelar }: Props) {
  const [iniciales] = useState<Valores>(() =>
    Object.fromEntries(definicion.campos.map((c) => [c.clave, valorInicial(c, registro, ultimo)]))
  )
  const ajustar = definicion.ajustar ?? ((v: Valores) => v)
  const [valores, setValores] = useState<Valores>(() => ajustar(iniciales))
  const [error, setError] = useState<string | null>(null)
  const [guardando, setGuardando] = useState(false)
  const editando = Boolean(registro)

  const cambiar = (clave: string, valor: string | boolean) => setValores((v) => ajustar({ ...v, [clave]: valor }))
  const campos = definicion.campos.map((c) => (c.segun ? { ...c, ...c.segun(valores) } : c))

  const enviar = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    for (const campo of campos) {
      const problema = validar(campo, valores[campo.clave])
      if (problema) {
        setError(problema)
        return
      }
    }
    const datos = aDatos(campos, valores, editando ? iniciales : null)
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
    <form className="flex flex-col gap-5" onSubmit={enviar} noValidate>
      <div className="grid gap-4 sm:grid-cols-2">
        {campos.map((campo) => {
          const id = `campo-${definicion.ruta}-${campo.clave}`
          const idAyuda = campo.ayuda ? `${id}-ayuda` : undefined
          const valor = valores[campo.clave]
          return (
            <div
              key={campo.clave}
              className={cn('flex flex-col gap-1.5', campo.tipo === 'textoLargo' && 'sm:col-span-2', campo.tipo === 'siNo' && 'justify-center')}
            >
              {campo.tipo === 'siNo' ? (
                <label className="flex cursor-pointer items-center gap-2 text-sm font-medium pointer-coarse:min-h-11" htmlFor={id}>
                  <Checkbox id={id} checked={Boolean(valor)} onCheckedChange={(v) => cambiar(campo.clave, v === true)} />
                  {campo.etiqueta}
                </label>
              ) : (
                <>
                  <label className="text-sm font-medium" htmlFor={id}>
                    {campo.etiqueta}
                    {campo.unidad ? ` (${campo.unidad})` : ''}
                    {campo.requerido ? ' *' : ''}
                  </label>
                  {campo.tipo === 'opciones' || campo.tipo === 'campana' ? (
                    <Selector
                      id={id}
                      valor={String(valor)}
                      onCambiar={(v) => cambiar(campo.clave, v)}
                      vacio={!campo.requerido || campo.tipo === 'campana' ? 'Sin especificar' : undefined}
                      grupos={[
                        {
                          opciones:
                            campo.tipo === 'campana'
                              ? campanas.map((c) => ({ valor: c.id, etiqueta: etiquetaCampana(c) }))
                              : opcionesCon(campo.opciones ?? [], String(valor)),
                        },
                      ]}
                    />
                  ) : campo.tipo === 'textoLargo' ? (
                    <textarea
                      id={id}
                      rows={2}
                      value={String(valor)}
                      onChange={(e) => cambiar(campo.clave, e.target.value)}
                      className="w-full rounded-md border border-input bg-card px-3 py-2 text-sm outline-none focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50"
                    />
                  ) : (
                    <Input
                      id={id}
                      type={campo.tipo === 'fecha' ? 'date' : 'text'}
                      inputMode={campo.tipo === 'numero' ? 'decimal' : undefined}
                      aria-describedby={idAyuda}
                      value={String(valor)}
                      onChange={(e) => cambiar(campo.clave, e.target.value)}
                    />
                  )}
                </>
              )}
              {campo.ayuda && (
                <span id={idAyuda} className="text-xs text-muted-foreground">
                  {campo.ayuda}
                </span>
              )}
            </div>
          )
        })}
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
