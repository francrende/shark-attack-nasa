import { useId, useState } from 'react'
import { AlertTriangle, Check, X } from 'lucide-react'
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

const DATO_EXTRA = ''
const FILAS_DE_EJEMPLO = 3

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
    <div className="importar-previa">
      <section className="gestion-seccion" aria-label="Lo que se entendió de la planilla">
        <h3>{importacion.archivo_nombre}</h3>
        <p className="gestion-texto">
          Revise cómo se interpretó cada hoja. Nada se guarda hasta que confirme, y después lo puede deshacer.
        </p>
        <div className={`gestion-campo importar-lote ${faltaLote ? 'importar-falta' : ''}`}>
          <label htmlFor={idLote}>¿De qué lote son los datos?</label>
          <select
            id={idLote}
            value={importacion.field_id ?? ''}
            onChange={(e) => onRevisar({ field_id: e.target.value || null })}
            disabled={ocupado}
          >
            <option value="">Según la columna «Lote» de la planilla</option>
            {lotes.map((l) => (
              <option key={l.id} value={l.id}>
                {l.nombre}
              </option>
            ))}
          </select>
          {faltaLote && (
            <span className="gestion-ayuda">La planilla no tiene una columna con el lote: elija uno.</span>
          )}
        </div>
      </section>

      {importacion.hojas.length > 1 && (
        <nav className="gestion-tabs" aria-label="Hojas de la planilla">
          {importacion.hojas.map((h, i) => (
            <button
              key={h.nombre}
              type="button"
              className={`gestion-tab-btn ${i === activa ? 'active' : ''} ${h.incluir ? '' : 'importar-tab-excluida'}`}
              aria-current={i === activa ? 'page' : undefined}
              onClick={() => setActiva(i)}
            >
              {h.faltantes.length > 0 && h.incluir ? (
                <AlertTriangle size={14} aria-label="Falta completar datos" />
              ) : null}
              <span>{h.nombre}</span>
            </button>
          ))}
        </nav>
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

      <section className="importar-pie" aria-label="Confirmar importación">
        <div>
          <p className="importar-pie-total">{plural(filasAGuardar, 'fila lista', 'filas listas')} para guardar</p>
          {filasConError > 0 && (
            <p className="gestion-ayuda">{plural(filasConError, 'fila tiene', 'filas tienen')} errores y no se van a guardar.</p>
          )}
          {conFaltantes.length > 0 && (
            <p className="gestion-ayuda">
              Falta completar datos en {conFaltantes.map((h) => `«${h.nombre}»`).join(', ')}.
            </p>
          )}
          {error && (
            <p className="gestion-error" role="alert">
              {error}
            </p>
          )}
        </div>
        <div className="gestion-form-acciones">
          <button type="button" className="gestion-btn-secundario" onClick={onDescartar} disabled={ocupado}>
            <X size={14} aria-hidden="true" />
            <span>Descartar</span>
          </button>
          <button
            type="button"
            className="gestion-btn-primario"
            onClick={onConfirmar}
            disabled={ocupado || filasAGuardar === 0 || conFaltantes.length > 0}
          >
            <Check size={14} aria-hidden="true" />
            <span>{ocupado ? 'Procesando…' : `Guardar ${plural(filasAGuardar, 'fila', 'filas')}`}</span>
          </button>
        </div>
      </section>
    </div>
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
    <section className="gestion-seccion importar-hoja" aria-label={`Hoja ${hoja.nombre}`}>
      {(hoja.titulo || hoja.descripcion) && (
        <div className="importar-interpretacion">
          {hoja.titulo && <strong>{hoja.titulo}</strong>}
          {hoja.descripcion && <p>{hoja.descripcion}</p>}
        </div>
      )}
      <p className="importar-resumen">
        <strong>{ETIQUETAS_TIPO[hoja.tipo]}</strong>: {plural(hoja.filas_validas, 'fila lista', 'filas listas')} de{' '}
        {formatNumero(hoja.total_filas)}, {lugar}.
      </p>

      <div className="importar-controles">
        {libre && (
          <div className="gestion-campo">
            <label htmlFor={idTipo}>Dónde se guarda</label>
            <select
              id={idTipo}
              value={hoja.tipo}
              onChange={(e) => onRevisar({ tipo: e.target.value as TipoImportacion, mapeo: undefined, valores_fijos: undefined })}
              disabled={ocupado}
            >
              {importacion.tipos_disponibles.map((t) => (
                <option key={t.tipo} value={t.tipo}>
                  {t.etiqueta}
                </option>
              ))}
            </select>
          </div>
        )}
        <label className="gestion-check">
          <input
            type="checkbox"
            checked={hoja.incluir}
            onChange={(e) => onRevisar({ incluir: e.target.checked })}
            disabled={ocupado}
          />
          Importar esta hoja
        </label>
      </div>

      {hoja.avisos.map((a) => (
        <p key={a} className="gestion-aviso">
          {a}
        </p>
      ))}

      {fijos.length > 0 && (
        <div className="importar-fijos">
          <p className="gestion-subtitulo">Datos para todas las filas</p>
          <div className="gestion-form-grid">
            {fijos.map((campo) => (
              <CampoFijo
                key={campo.campo}
                campo={campo}
                valor={hoja.valores_fijos[campo.campo]}
                falta={hoja.faltantes.some((f) => f.campo === campo.campo)}
                ocupado={ocupado}
                onCambiar={(valor) =>
                  onRevisar({ valores_fijos: { ...hoja.valores_fijos, [campo.campo]: valor } })
                }
              />
            ))}
          </div>
        </div>
      )}

      {hoja.formato === 'largo' ? (
        <TablaColumnas hoja={hoja} ocupado={ocupado} onMapeo={(mapeo) => onRevisar({ mapeo })} />
      ) : (
        <p className="gestion-nota">
          Esta hoja tiene un mes por columna: se convierte en un registro por{' '}
          {hoja.formato === 'lluvia_diaria' ? 'día con lluvia' : 'mes'}.
        </p>
      )}

      <Muestra hoja={hoja} conLote={!importacion.field_id} />

      {hoja.errores.length > 0 && (
        <div className="importar-errores">
          <p className="gestion-subtitulo">
            {plural(hoja.errores_total, 'fila con error', 'filas con error')} (no se van a guardar)
          </p>
          <ul className="gestion-lista">
            {hoja.errores.map((e) => (
              <li key={e.fila}>{e.mensaje}</li>
            ))}
          </ul>
          {hoja.errores_total > hoja.errores.length && (
            <p className="gestion-ayuda">
              Y {plural(hoja.errores_total - hoja.errores.length, 'fila más', 'filas más')}. Corrija la planilla y súbala
              de nuevo si quiere guardarlas.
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
  let control
  if (campo.clase === 'categoria' && campo.opciones) {
    control = (
      <select id={id} value={actual} onChange={(e) => onCambiar(e.target.value || null)} disabled={ocupado}>
        <option value="">Elegir…</option>
        {campo.opciones.map((o) => (
          <option key={o} value={o}>
            {etiquetaDeOpcion(campo.campo, o)}
          </option>
        ))}
      </select>
    )
  } else if (campo.clase === 'si_no') {
    control = (
      <select
        id={id}
        value={actual}
        onChange={(e) => onCambiar(e.target.value === '' ? null : e.target.value === 'true')}
        disabled={ocupado}
      >
        <option value="">Elegir…</option>
        <option value="true">Sí</option>
        <option value="false">No</option>
      </select>
    )
  } else {
    // Texto libre: se aplica al salir del campo, para no recalcular con cada letra.
    control = (
      <input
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
      />
    )
  }
  return (
    <div className={`gestion-campo ${falta ? 'importar-falta' : ''}`}>
      <label htmlFor={id}>
        {campo.etiqueta}
        {falta ? ' (falta)' : ''}
      </label>
      {control}
      {campo.ayuda && <span className="gestion-ayuda">{campo.ayuda}</span>}
    </div>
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
    <div className="importar-columnas">
      <p className="gestion-subtitulo">Columnas de la planilla y a qué dato van</p>
      <div className="gestion-tabla-wrap">
        <table className="gestion-tabla importar-tabla">
          <thead>
            <tr>
              {hoja.columnas.map((c) => {
                const dudosa = c.campo !== null && c.confianza !== null && c.confianza < 1
                return (
                  <th key={c.indice} className={dudosa ? 'importar-col-dudosa' : undefined}>
                    <label className="sr-only" htmlFor={`col-${hoja.nombre}-${c.indice}`}>
                      Dato de la columna {c.encabezado}
                    </label>
                    <select
                      id={`col-${hoja.nombre}-${c.indice}`}
                      value={c.campo ?? DATO_EXTRA}
                      onChange={(e) => cambiar(c.indice, e.target.value)}
                      disabled={ocupado}
                      title={dudosa ? 'Revise esta columna: el encabezado no coincide exactamente.' : undefined}
                    >
                      <option value={DATO_EXTRA}>Guardar como dato extra</option>
                      {hoja.campos_disponibles.map((campo) => {
                        const enOtra = asignados.has(campo.campo) && asignados.get(campo.campo) !== c.indice
                        return (
                          <option key={campo.campo} value={campo.campo} disabled={enOtra}>
                            {campo.etiqueta}
                            {enOtra ? ' (ya está en otra columna)' : ''}
                          </option>
                        )
                      })}
                    </select>
                  </th>
                )
              })}
            </tr>
            <tr>
              {hoja.columnas.map((c) => (
                <th key={c.indice} className="importar-encabezado-original">
                  {c.encabezado}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {filasEjemplo.map((k) => (
              <tr key={k}>
                {hoja.columnas.map((c) => (
                  <td key={c.indice}>{c.ejemplos[k] ?? ''}</td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="gestion-ayuda">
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
    <div className="importar-muestra">
      <p className="gestion-subtitulo">
        Así se va a guardar{hoja.filas_validas > hoja.muestra.length ? ` (primeras ${hoja.muestra.length} filas)` : ''}
      </p>
      <div className="gestion-tabla-wrap">
        <table className="gestion-tabla">
          <thead>
            <tr>
              <th>Fila</th>
              {conLote && <th>Lote</th>}
              {visibles
                .filter((c) => !['profundidad_desde_cm', 'profundidad_hasta_cm'].includes(c.campo))
                .map((c) => (
                  <th key={c.campo}>{c.etiqueta}</th>
                ))}
              {hayAdicionales && <th>Datos extra</th>}
            </tr>
          </thead>
          <tbody>
            {hoja.muestra.map((f) => (
              <tr key={f.fila}>
                <td className="numero">{f.fila}</td>
                {conLote && <td>{f.lote ?? '—'}</td>}
                {visibles
                  .filter((c) => !['profundidad_desde_cm', 'profundidad_hasta_cm'].includes(c.campo))
                  .map((c) => (
                    <td key={c.campo} className={c.clase === 'numero' ? 'numero' : undefined}>
                      {valor(f.datos, c)}
                    </td>
                  ))}
                {hayAdicionales && <td className="importar-extra">{adicionales(f.datos)}</td>}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  )
}
