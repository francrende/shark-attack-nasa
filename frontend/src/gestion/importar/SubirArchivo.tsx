import { useId, useRef, useState, type DragEvent } from 'react'
import { FileSpreadsheet, Upload } from 'lucide-react'
import type { UserField } from '../../types/api'

const MAX_BYTES = 5 * 1024 * 1024
const EXTENSIONES = ['.xlsx', '.csv']

interface Props {
  lotes: UserField[]
  fieldIdInicial: string | null
  ocupado: boolean
  /** Lo que el usuario tiene que saber antes de subir (por ejemplo, adónde se manda la muestra). */
  aviso?: string | null
  textoOcupado?: string
  onSubir: (archivo: File, fieldId: string | null) => void
}

/** Revisa el archivo antes de subirlo, para no esperar al servidor por algo que ya se sabe. */
function problemaDelArchivo(archivo: File): string | null {
  const nombre = archivo.name.toLowerCase()
  if (nombre.endsWith('.xls')) {
    return 'Es un Excel de una versión vieja (.xls). Ábralo y guárdelo como «Libro de Excel (.xlsx)».'
  }
  if (!EXTENSIONES.some((ext) => nombre.endsWith(ext))) {
    return 'Solo se pueden importar planillas de Excel (.xlsx) o archivos .csv.'
  }
  if (archivo.size > MAX_BYTES) return 'El archivo supera los 5 MB. Divídalo en planillas más chicas.'
  if (archivo.size === 0) return 'El archivo está vacío.'
  return null
}

export function SubirArchivo({
  lotes,
  fieldIdInicial,
  ocupado,
  aviso = null,
  textoOcupado = 'Leyendo la planilla…',
  onSubir,
}: Props) {
  const [fieldId, setFieldId] = useState<string>(fieldIdInicial ?? '')
  const [problema, setProblema] = useState<string | null>(null)
  const [arrastrando, setArrastrando] = useState(false)
  const input = useRef<HTMLInputElement>(null)
  const idLote = useId()
  const idArchivo = useId()

  const elegir = (archivo: File | undefined) => {
    if (!archivo) return
    const motivo = problemaDelArchivo(archivo)
    setProblema(motivo)
    if (!motivo) onSubir(archivo, fieldId || null)
  }

  const soltar = (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault()
    setArrastrando(false)
    if (!ocupado) elegir(e.dataTransfer.files[0])
  }

  return (
    <section className="gestion-seccion" aria-label="Subir planilla">
      <h3>Subir planilla</h3>
      <div className="gestion-campo importar-lote">
        <label htmlFor={idLote}>¿De qué lote son los datos?</label>
        <select id={idLote} value={fieldId} onChange={(e) => setFieldId(e.target.value)} disabled={ocupado}>
          <option value="">De varios lotes (la planilla tiene una columna «Lote»)</option>
          {lotes.map((l) => (
            <option key={l.id} value={l.id}>
              {l.nombre}
            </option>
          ))}
        </select>
      </div>

      <div
        className={`importar-zona ${arrastrando ? 'arrastrando' : ''}`}
        onDragOver={(e) => {
          e.preventDefault()
          setArrastrando(true)
        }}
        onDragLeave={() => setArrastrando(false)}
        onDrop={soltar}
      >
        <FileSpreadsheet size={28} aria-hidden="true" />
        <p className="gestion-texto">Arrastre la planilla hasta acá o elíjala desde su computadora.</p>
        <input
          ref={input}
          id={idArchivo}
          type="file"
          accept=".xlsx,.csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,text/csv"
          className="sr-only"
          onChange={(e) => {
            elegir(e.target.files?.[0])
            e.target.value = ''
          }}
          disabled={ocupado}
        />
        <button type="button" className="gestion-btn-agregar" onClick={() => input.current?.click()} disabled={ocupado}>
          <Upload size={15} aria-hidden="true" />
          <span>{ocupado ? textoOcupado : 'Elegir archivo'}</span>
        </button>
        <p className="gestion-ayuda">
          Excel (.xlsx) o .csv, hasta 5 MB. Puede tener varias hojas. Antes de guardar va a ver cómo se interpretó.
        </p>
      </div>
      {aviso && <p className="gestion-nota importar-aviso-envio">{aviso}</p>}
      {problema && (
        <p className="gestion-error" role="alert">
          {problema}
        </p>
      )}
    </section>
  )
}
