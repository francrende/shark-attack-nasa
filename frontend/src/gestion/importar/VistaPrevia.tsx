import { useId, useState, type ReactNode } from 'react'
import { AlertTriangle, Check, Loader2 } from 'lucide-react'
import { Aviso } from '@/components/Aviso'
import { Selector } from '@/components/Selector'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import { Input } from '@/components/ui/input'
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { cn } from '@/lib/utils'
import type {
  CampoImportacion,
  HojaImportacion,
  ImportacionResponse,
  RevisionHoja,
  RevisionImportacion,
  TipoImportacion,
  UserField,
} from '../../types/api'
import { formatNumero } from '../../utils/formatters'
import { ETIQUETAS_TIPO, etiquetaDeOpcion, mostrarValor, plural } from './etiquetas'

interface Props {
  importacion: ImportacionResponse
  lotes: UserField[]
  ocupado: boolean
  error: string | null
  onRevisar: (revision: RevisionImportacion) => void
  onConfirmar: () => void
  onDescartar: () => void
}

const FILAS_DE_EJEMPLO = 3

const CLASE_FALTA = 'border-gold-yellow-dark bg-gold-yellow-soft'

function Subtitulo({ children }: { children: ReactNode }) {
  return <h4 className="font-sans text-sm font-semibold tracking-normal text-foreground">{children}</h4>
}

function Campo({ id, etiqueta, ayuda, children }: { id: string; etiqueta: string; ayuda?: string; children: ReactNode }) {
  return (
    <div className="flex min-w-0 flex-col gap-1.5">
      <label htmlFor={id} className="text-sm font-medium">
        {etiqueta}
      </label>
      {children}
      {ayuda && <span className="text-xs text-muted-foreground">{ayuda}</span>}
    </div>
  )
}

const TABLA = 'w-full border-collapse text-sm'
const TH = 'px-2 py-2 text-left text-xs font-semibold whitespace-nowrap text-muted-foreground first:pl-0'
const TD = 'border-t px-2 py-2 first:pl-0'

/** Ajuste completo de una hoja: el backend reemplaza el de la hoja con lo que se manda. */
function ajusteDe(hoja: HojaImportacion, cambios: Partial<RevisionHoja>): RevisionHoja {
  const mapeo =
    hoja.formato === 'largo'
      ? Object.fromEntries(hoja.columnas.map((c) => [String(c.indice), c.campo]))
      : undefined
  return {
    nombre: hoja.nombre,
    incluir: hoja.incluir,
    tipo: hoja.tipo,
    mapeo,
    valores_fijos: { ...hoja.valores_fijos },
    ...cambios,
  }
}

function lugarDeLosDatos(importacion: ImportacionResponse, lotes: UserField[]): string {
  if (!importacion.field_id) return 'repartidos según la columna «Lote»'
  const lote = lotes.find((l) => l.id === importacion.field_id)
  return `lote ${lote?.nombre ?? 'elegido'}`
}

export function VistaPrevia({ importacion, lotes, ocupado, error, onRevisar, onConfirmar, onDescartar }: Props) {
  const [activa, setActiva] = useState(0)
  const idLote = useId()
  const hoja = importacion.hojas[Math.min(activa, importacion.hojas.length - 1)]
  const incluidas = importacion.hojas.filter((h) => h.incluir)
  const filasAGuardar = incluidas.reduce((n, h) => n + h.filas_validas, 0)
  const filasConError = incluidas.reduce((n, h) => n + h.errores_total, 0)
  const conFaltantes = incluidas.filter((h) => h.faltantes.length > 0)
  const faltaLote = importacion.hojas.some((h) => h.faltantes.some((f) => f.campo === 'lote'))

  const revisarHoja = (h: HojaImportacion, cambios: Partial<RevisionHoja>) => {
    onRevisar({ hojas: [ajusteDe(h, cambios)] })
  }

  return (
    <>
      <div className="flex min-h-0 flex-1 flex-col gap-5 overflow-y-auto px-6 py-5">
        <div className="grid items-end gap-4 sm:grid-cols-2">
          <div className="min-w-0">
            <p className="text-sm text-muted-foreground">Así se interpretó</p>
            <p className="font-semibold break-all">{importacion.archivo_nombre}</p>
          </div>
          <Campo
            id={idLote}
            etiqueta="¿De qué lote son los datos?"
            ayuda={faltaLote ? 'El archivo no tiene una columna con el lote: elija uno.' : undefined}
          >
            <Selector
              id={idLote}
              valor={importacion.field_id ?? ''}
              onCambiar={(v) => onRevisar({ field_id: v || null })}
              disabled={ocupado}
              vacio="Según la columna «Lote» del archivo"
              grupos={[{ opciones: lotes.map((l) => ({ valor: l.id, etiqueta: l.nombre })) }]}
              className={faltaLote ? CLASE_FALTA : undefined}
            />
          </Campo>
        </div>

        {importacion.hojas.length > 1 && (
          <Tabs value={String(activa)} onValueChange={(v) => setActiva(Number(v))}>
            <TabsList
              aria-label="Hojas del archivo"
              className="scroll-discreto max-w-full justify-start group-data-[orientation=horizontal]/tabs:h-10"
            >
              {importacion.hojas.map((h, i) => (
                <TabsTrigger
                  key={h.nombre}
                  value={String(i)}
                  aria-controls={undefined}
                  className={cn('flex-none px-3 text-muted-foreground data-[state=active]:bg-card', !h.incluir && 'line-through')}
                >
                  {h.faltantes.length > 0 && h.incluir && <AlertTriangle aria-label="Falta completar datos" />}
                  {h.nombre}
                </TabsTrigger>
              ))}
            </TabsList>
          </Tabs>
        )}

        {hoja && (
          <PanelHoja
            key={hoja.nombre}
            hoja={hoja}
            importacion={importacion}
            lugar={lugarDeLosDatos(importacion, lotes)}
            ocupado={ocupado}
            onRevisar={(cambios) => revisarHoja(hoja, cambios)}
          />
        )}
      </div>

      <footer className="flex flex-wrap items-center justify-between gap-3 border-t px-6 py-4">
        <div className="text-sm text-muted-foreground" aria-live="polite">
          <p className="font-semibold text-foreground">{plural(filasAGuardar, 'fila lista', 'filas listas')} para guardar</p>
          {filasConError > 0 && <p>{plural(filasConError, 'fila tiene', 'filas tienen')} errores y no se van a guardar.</p>}
          {conFaltantes.length > 0 && <p>Falta completar datos en {conFaltantes.map((h) => `«${h.nombre}»`).join(', ')}.</p>}
        </div>
        <div className="flex gap-2">
          <Button type="button" variant="ghost" onClick={onDescartar} disabled={ocupado}>
            Descartar
          </Button>
          <Button
            type="button"
            variant="action"
            onClick={onConfirmar}
            disabled={ocupado || filasAGuardar === 0 || conFaltantes.length > 0}
          >
            {ocupado ? <Loader2 className="animate-spin" aria-hidden="true" /> : <Check aria-hidden="true" />}
            {ocupado ? 'Procesando…' : `Guardar ${plural(filasAGuardar, 'fila', 'filas')}`}
          </Button>
        </div>
        {error && (
          <Aviso tono="error" className="w-full">
            {error}
          </Aviso>
        )}
      </footer>
    </>
  )
}

interface PropsHoja {
  hoja: HojaImportacion
  importacion: ImportacionResponse
  lugar: string
  ocupado: boolean
  onRevisar: (cambios: Partial<RevisionHoja>) => void
}

function PanelHoja({ hoja, importacion, lugar, ocupado, onRevisar }: PropsHoja) {
  const idTipo = useId()
  // Solo la planilla libre puede ir a cualquier tipo; la de laboratorio es siempre análisis de suelo.
  const libre = importacion.modo === 'libre'
  const campos = new Map(hoja.campos_disponibles.map((c) => [c.campo, c]))
  const fijos = [
    ...hoja.faltantes.filter((f) => f.campo !== 'lote'),
    ...Object.keys(hoja.valores_fijos)
      .filter((clave) => !hoja.faltantes.some((f) => f.campo === clave))
      .map((clave) => campos.get(clave))
      .filter((c): c is CampoImportacion => c !== undefined),
  ]

  return (
    <section className="flex flex-col gap-5" aria-label={`Hoja ${hoja.nombre}`}>
      <div className="text-sm">
        {hoja.titulo && <p className="font-semibold">{hoja.titulo}</p>}
        {hoja.descripcion && <p className="text-muted-foreground">{hoja.descripcion}</p>}
        <p>
          <strong>{ETIQUETAS_TIPO[hoja.tipo]}</strong>: {plural(hoja.filas_validas, 'fila lista', 'filas listas')} de{' '}
          {formatNumero(hoja.total_filas)}, {lugar}.
        </p>
      </div>

      <div className="flex flex-wrap items-end gap-x-6 gap-y-3">
        {libre && (
          <div className="w-64">
            <Campo id={idTipo} etiqueta="Dónde se guarda">
              <Selector
                id={idTipo}
                valor={hoja.tipo}
                onCambiar={(v) => onRevisar({ tipo: v as TipoImportacion, mapeo: undefined, valores_fijos: undefined })}
                disabled={ocupado}
                grupos={[{ opciones: importacion.tipos_disponibles.map((t) => ({ valor: t.tipo, etiqueta: t.etiqueta })) }]}
              />
            </Campo>
          </div>
        )}
        <label className="flex min-h-9 cursor-pointer items-center gap-2 text-sm font-medium">
          <Checkbox checked={hoja.incluir} onCheckedChange={(v) => onRevisar({ incluir: v === true })} disabled={ocupado} />
          Importar esta hoja
        </label>
      </div>

      {hoja.avisos.map((a) => (
        <Aviso key={a}>{a}</Aviso>
      ))}

      {fijos.length > 0 && (
        <div className="flex flex-col gap-3">
          <Subtitulo>Datos para todas las filas</Subtitulo>
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {fijos.map((campo) => (
              <CampoFijo
                key={campo.campo}
                campo={campo}
                valor={hoja.valores_fijos[campo.campo]}
                falta={hoja.faltantes.some((f) => f.campo === campo.campo)}
                ocupado={ocupado}
                onCambiar={(valor) => onRevisar({ valores_fijos: { ...hoja.valores_fijos, [campo.campo]: valor } })}
              />
            ))}
          </div>
        </div>
      )}

      {hoja.formato === 'largo' ? (
        <TablaColumnas hoja={hoja} ocupado={ocupado} onMapeo={(mapeo) => onRevisar({ mapeo })} />
      ) : (
        <p className="text-sm text-muted-foreground">
          Esta hoja tiene un mes por columna: se convierte en un registro por{' '}
          {hoja.formato === 'lluvia_diaria' ? 'día con lluvia' : 'mes'}.
        </p>
      )}

      <Muestra hoja={hoja} conLote={!importacion.field_id} />

      {hoja.errores.length > 0 && (
        <div className="flex flex-col gap-2 text-sm">
          <Subtitulo>{plural(hoja.errores_total, 'fila con error', 'filas con error')} (no se van a guardar)</Subtitulo>
          <ul className="list-disc pl-5">
            {hoja.errores.map((e) => (
              <li key={e.fila}>{e.mensaje}</li>
            ))}
          </ul>
          {hoja.errores_total > hoja.errores.length && (
            <p className="text-muted-foreground">
              Y {plural(hoja.errores_total - hoja.errores.length, 'fila más', 'filas más')}. Corrija el archivo y súbalo de
              nuevo si quiere guardarlas.
            </p>
          )}
        </div>
      )}
    </section>
  )
}

function CampoFijo({
  campo,
  valor,
  falta,
  ocupado,
  onCambiar,
}: {
  campo: CampoImportacion
  valor: unknown
  falta: boolean
  ocupado: boolean
  onCambiar: (valor: unknown) => void
}) {
  const id = useId()
  const actual = valor === undefined || valor === null ? '' : String(valor)
  const clase = falta ? CLASE_FALTA : undefined
  let control
  if ((campo.clase === 'categoria' && campo.opciones) || campo.clase === 'si_no') {
    const siNo = campo.clase === 'si_no'
    const opciones = siNo
      ? [
          { valor: 'true', etiqueta: 'Sí' },
          { valor: 'false', etiqueta: 'No' },
        ]
      : (campo.opciones ?? []).map((o) => ({ valor: String(o), etiqueta: etiquetaDeOpcion(campo.campo, o) }))
    control = (
      <Selector
        id={id}
        valor={actual}
        onCambiar={(v) => onCambiar(v === '' ? null : siNo ? v === 'true' : v)}
        disabled={ocupado}
        vacio="Sin especificar"
        grupos={[{ opciones }]}
        className={clase}
      />
    )
  } else {
    // Texto libre: se aplica al salir del campo, para no recalcular con cada letra.
    control = (
      <Input
        id={id}
        key={actual}
        type={campo.clase === 'fecha' ? 'date' : 'text'}
        inputMode={campo.clase === 'numero' ? 'numeric' : undefined}
        defaultValue={actual}
        onBlur={(e) => {
          if (e.target.value !== actual) onCambiar(e.target.value || null)
        }}
        onKeyDown={(e) => {
          if (e.key === 'Enter') e.currentTarget.blur()
        }}
        disabled={ocupado}
        className={clase}
      />
    )
  }
  return (
    <Campo id={id} etiqueta={`${campo.etiqueta}${falta ? ' (falta)' : ''}`} ayuda={campo.ayuda || undefined}>
      {control}
    </Campo>
  )
}

function TablaColumnas({
  hoja,
  ocupado,
  onMapeo,
}: {
  hoja: HojaImportacion
  ocupado: boolean
  onMapeo: (mapeo: Record<string, string | null>) => void
}) {
  const asignados = new Map(hoja.columnas.filter((c) => c.campo).map((c) => [c.campo, c.indice]))
  const cambiar = (indice: number, campo: string) => {
    onMapeo(
      Object.fromEntries(
        hoja.columnas.map((c) => [String(c.indice), c.indice === indice ? campo || null : c.campo])
      )
    )
  }
  const filasEjemplo = Array.from({ length: FILAS_DE_EJEMPLO }, (_, k) => k).filter((k) =>
    hoja.columnas.some((c) => c.ejemplos[k] !== undefined)
  )

  return (
    <div className="flex flex-col gap-2">
      <Subtitulo>Columnas del archivo y a qué dato van</Subtitulo>
      <div className="overflow-x-auto pb-1">
        <table className={TABLA}>
          <thead>
            <tr>
              {hoja.columnas.map((c) => {
                const dudosa = c.campo !== null && c.confianza !== null && c.confianza < 1
                return (
                  <th key={c.indice} className="px-2 pb-1 font-normal first:pl-0">
                    <Selector
                      aria-label={`Dato de la columna ${c.encabezado}`}
                      valor={c.campo ?? ''}
                      onCambiar={(v) => cambiar(c.indice, v)}
                      disabled={ocupado}
                      size="sm"
                      vacio="Guardar como dato extra"
                      grupos={[
                        {
                          opciones: hoja.campos_disponibles.map((campo) => {
                            const enOtra = asignados.has(campo.campo) && asignados.get(campo.campo) !== c.indice
                            return {
                              valor: campo.campo,
                              etiqueta: `${campo.etiqueta}${enOtra ? ' (ya está en otra columna)' : ''}`,
                              deshabilitada: enOtra,
                            }
                          }),
                        },
                      ]}
                      className={cn('w-44', dudosa && CLASE_FALTA)}
                    />
                  </th>
                )
              })}
            </tr>
            <tr>
              {hoja.columnas.map((c) => (
                <th key={c.indice} scope="col" className={TH}>
                  {c.encabezado}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {filasEjemplo.map((k) => (
              <tr key={k}>
                {hoja.columnas.map((c) => (
                  <td key={c.indice} className={TD}>
                    {c.ejemplos[k] ?? ''}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="text-xs text-muted-foreground">
        Las columnas resaltadas se asignaron por parecido: conviene revisarlas. Lo que va como dato extra se guarda igual,
        junto a cada registro.
      </p>
    </div>
  )
}

function Muestra({ hoja, conLote }: { hoja: HojaImportacion; conLote: boolean }) {
  if (hoja.muestra.length === 0) return null
  const campos = hoja.campos_disponibles.filter((c) => c.campo !== 'lote')
  const valor = (datos: Record<string, unknown>, campo: CampoImportacion): string => {
    if (campo.campo === 'profundidad') {
      const desde = datos.profundidad_desde_cm
      const hasta = datos.profundidad_hasta_cm
      if (hasta === null || hasta === undefined) return '—'
      return `${desde === null || desde === undefined ? '' : `${formatNumero(Number(desde))}-`}${formatNumero(Number(hasta))} cm`
    }
    return mostrarValor(campo, datos[campo.campo])
  }
  const visibles = campos.filter((c) =>
    hoja.muestra.some((f) =>
      c.campo === 'profundidad'
        ? f.datos.profundidad_hasta_cm !== null && f.datos.profundidad_hasta_cm !== undefined
        : f.datos[c.campo] !== null && f.datos[c.campo] !== undefined && f.datos[c.campo] !== ''
    )
  )
  const adicionales = (datos: Record<string, unknown>) => {
    const extra = (hoja.tipo === 'registros' ? datos.datos : datos.extra) as Record<string, unknown> | undefined
    return extra ? Object.entries(extra).map(([k, v]) => `${k}: ${String(v)}`).join(' · ') : ''
  }
  const hayAdicionales = hoja.muestra.some((f) => adicionales(f.datos) !== '')

  return (
    <div className="flex flex-col gap-2">
      <Subtitulo>
        Así se va a guardar{hoja.filas_validas > hoja.muestra.length ? ` (primeras ${hoja.muestra.length} filas)` : ''}
      </Subtitulo>
      <div className="overflow-x-auto pb-1">
        <table className={TABLA}>
          <thead>
            <tr>
              <th scope="col" className={TH}>Fila</th>
              {conLote && <th scope="col" className={TH}>Lote</th>}
              {visibles
                .filter((c) => !['profundidad_desde_cm', 'profundidad_hasta_cm'].includes(c.campo))
                .map((c) => (
                  <th key={c.campo} scope="col" className={TH}>{c.etiqueta}</th>
                ))}
              {hayAdicionales && <th scope="col" className={TH}>Datos extra</th>}
            </tr>
          </thead>
          <tbody>
            {hoja.muestra.map((f) => (
              <tr key={f.fila}>
                <td className={cn(TD, 'tabular-nums')}>{f.fila}</td>
                {conLote && <td className={TD}>{f.lote ?? '—'}</td>}
                {visibles
                  .filter((c) => !['profundidad_desde_cm', 'profundidad_hasta_cm'].includes(c.campo))
                  .map((c) => (
                    <td key={c.campo} className={cn(TD, c.clase === 'numero' && 'whitespace-nowrap tabular-nums')}>
                      {valor(f.datos, c)}
                    </td>
                  ))}
                {hayAdicionales && <td className={cn(TD, 'min-w-48 text-xs text-muted-foreground')}>{adicionales(f.datos)}</td>}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  )
}
