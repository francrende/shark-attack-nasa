import { useState } from 'react'
import { ArrowLeft, CheckCircle2, FlaskConical, Sparkles, Undo2, Upload } from 'lucide-react'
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
  token: string
  lotes: UserField[]
  /** Lote desde el que se abrió; null = desde la vista general (varios lotes). */
  fieldId: string | null
  onCerrar: () => void
  onVerLote: (lote: UserField) => void
}

/** suelo: informe de laboratorio, con reglas. libre: cualquier planilla, interpretada por el sistema. */
type Opcion = 'suelo' | 'libre'

const AVISO_LIBRE =
  'Para entender la planilla se envía una muestra de hasta 20 filas a un servicio de inteligencia artificial ' +
  '(Anthropic). No se guarda nada hasta que usted confirme.'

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

export function ImportarPlanilla({ token, lotes, fieldId, onCerrar, onVerLote }: Props) {
  const [importacion, setImportacion] = useState<ImportacionResponse | null>(null)
  const [opcion, setOpcion] = useState<Opcion | null>(null)
  const [ocupado, setOcupado] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [versionHistorial, setVersionHistorial] = useState(0)
  const [confirmarDeshacer, setConfirmarDeshacer] = useState(false)
  const lote = fieldId ? lotes.find((l) => l.id === fieldId) : undefined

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
    }, 'No fue posible leer la planilla.')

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
      setImportacion(await confirmarImportacion(token, importacion.id))
      setVersionHistorial((v) => v + 1)
    }, 'No fue posible guardar la planilla.')
  }

  const volverAlInicio = () => {
    setImportacion(null)
    setError(null)
    setConfirmarDeshacer(false)
  }

  const descartarODeshacer = () => {
    if (!importacion) return
    void ejecutar(async () => {
      await deshacerImportacion(token, importacion.id)
      setVersionHistorial((v) => v + 1)
      volverAlInicio()
    }, 'No fue posible deshacer la importación.')
  }

  const destino = importacion ? loteDestino(importacion, lotes) : null

  return (
    <div className="ficha-lote importar">
      <header className="ficha-lote-encabezado">
        <div>
          <h2 className="section-title">Importar planilla</h2>
          <p className="ficha-lote-sub">
            {lote ? `Datos del lote ${lote.nombre}` : 'Análisis de suelo de laboratorio u otras planillas propias'}
          </p>
        </div>
        <button type="button" className="gestion-btn-secundario" onClick={onCerrar}>
          <ArrowLeft size={15} aria-hidden="true" />
          <span>{lote ? 'Volver al lote' : 'Volver'}</span>
        </button>
      </header>

      <div className="ficha-lote-cuerpo">
        {!importacion && (
          <>
            <section className="gestion-seccion" aria-label="Qué planilla quiere importar">
              <h3>¿Qué planilla quiere importar?</h3>
              <div className="importar-opciones" role="radiogroup">
                <button
                  type="button"
                  role="radio"
                  aria-checked={opcion === 'suelo'}
                  className={`importar-opcion ${opcion === 'suelo' ? 'elegida' : ''}`}
                  onClick={() => setOpcion('suelo')}
                  disabled={ocupado}
                >
                  <FlaskConical size={22} aria-hidden="true" />
                  <strong>Análisis de suelo de laboratorio</strong>
                  <span>El informe que le manda el laboratorio, con fósforo, materia orgánica, pH y otros nutrientes.</span>
                </button>
                <button
                  type="button"
                  role="radio"
                  aria-checked={opcion === 'libre'}
                  className={`importar-opcion ${opcion === 'libre' ? 'elegida' : ''}`}
                  onClick={() => setOpcion('libre')}
                  disabled={ocupado}
                >
                  <Sparkles size={22} aria-hidden="true" />
                  <strong>Otra planilla</strong>
                  <span>
                    Gastos, labores, lluvias, un cuaderno de campo o cualquier registro propio. El sistema la lee y propone
                    cómo guardarla.
                  </span>
                </button>
              </div>
            </section>
            {opcion && (
              <SubirArchivo
                key={opcion}
                lotes={lotes}
                fieldIdInicial={fieldId}
                ocupado={ocupado}
                aviso={opcion === 'libre' ? AVISO_LIBRE : null}
                textoOcupado={opcion === 'libre' ? 'Interpretando la planilla…' : 'Leyendo la planilla…'}
                onSubir={subir}
              />
            )}
            {error && (
              <div className="gestion-error-bloque" role="alert">
                <span>{error}</span>
              </div>
            )}
            {opcion === 'suelo' && <Plantillas tipos={['analisis_suelo']} />}
            <HistorialImportaciones token={token} lotes={lotes} fieldId={fieldId} version={versionHistorial} />
          </>
        )}

        {importacion?.estado === 'vista_previa' && (
          <VistaPrevia
            importacion={importacion}
            lotes={lotes}
            ocupado={ocupado}
            error={error}
            onRevisar={revisar}
            onConfirmar={confirmar}
            onDescartar={descartarODeshacer}
          />
        )}

        {importacion?.estado === 'confirmada' && (
          <section className="gestion-seccion importar-listo" aria-live="polite">
            <h3>
              <CheckCircle2 size={20} aria-hidden="true" />
              <span>Se guardaron {plural(importacion.filas_ok, 'dato', 'datos')}</span>
            </h3>
            <ul className="gestion-lista">
              {(Object.entries(importacion.insertados) as [TipoImportacion, number][]).map(([tipo, n]) => (
                <li key={tipo}>
                  {ETIQUETAS_TIPO[tipo]}: {plural(n, 'registro', 'registros')}
                </li>
              ))}
            </ul>
            {importacion.filas_error > 0 && (
              <p className="gestion-nota">
                {plural(importacion.filas_error, 'fila con error no se guardó', 'filas con error no se guardaron')}.
              </p>
            )}
            {importacion.avisos.map((a) => (
              <p key={a} className="gestion-aviso">
                {a}
              </p>
            ))}
            {error && (
              <p className="gestion-error" role="alert">
                {error}
              </p>
            )}
            <div className="gestion-form-acciones importar-acciones-listo">
              {!confirmarDeshacer ? (
                <button type="button" className="gestion-btn-secundario" onClick={() => setConfirmarDeshacer(true)}>
                  <Undo2 size={14} aria-hidden="true" />
                  <span>Deshacer esta importación</span>
                </button>
              ) : (
                <>
                  <span className="gestion-ayuda">Se borran todos los datos que se acaban de guardar.</span>
                  <button type="button" className="gestion-btn-peligro" onClick={descartarODeshacer} disabled={ocupado}>
                    Sí, deshacer
                  </button>
                  <button type="button" className="gestion-btn-secundario" onClick={() => setConfirmarDeshacer(false)}>
                    Cancelar
                  </button>
                </>
              )}
              <button type="button" className="gestion-btn-secundario" onClick={volverAlInicio}>
                <Upload size={14} aria-hidden="true" />
                <span>Importar otra planilla</span>
              </button>
              {destino && (
                <button type="button" className="gestion-btn-primario" onClick={() => onVerLote(destino)}>
                  Ver el lote {destino.nombre}
                </button>
              )}
            </div>
          </section>
        )}
      </div>
    </div>
  )
}
