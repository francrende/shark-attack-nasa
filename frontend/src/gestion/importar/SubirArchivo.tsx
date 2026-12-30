import { useId, useState } from 'react'
import { FileUp, Loader2 } from 'lucide-react'
import { useDropzone } from 'react-dropzone'
import { Aviso } from '@/components/Aviso'
import { Selector } from '@/components/Selector'
import { Button } from '@/components/ui/button'
import { cn } from '@/lib/utils'
import type { UserField } from '../../types/api'

const MAX_BYTES = 5 * 1024 * 1024
const FORMATOS = {
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet': ['.xlsx'],
  'text/csv': ['.csv'],
  'application/pdf': ['.pdf'],
}
const EXTENSIONES = Object.values(FORMATOS).flat()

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
    return 'Solo se pueden importar planillas de Excel (.xlsx), archivos .csv o PDF.'
  }
  if (archivo.size > MAX_BYTES) return 'El archivo supera los 5 MB. Divídalo en archivos más chicos.'
  if (archivo.size === 0) return 'El archivo está vacío.'
  return null
}

export function SubirArchivo({
  lotes,
  fieldIdInicial,
  ocupado,
  aviso = null,
  textoOcupado = 'Leyendo el archivo…',
  onSubir,
}: Props) {
  const [fieldId, setFieldId] = useState<string>(fieldIdInicial ?? '')
  const [problema, setProblema] = useState<string | null>(null)
  const idLote = useId()

  const { getRootProps, getInputProps, isDragActive, open } = useDropzone({
    accept: FORMATOS,
    multiple: false,
    disabled: ocupado,
    noClick: true,
    noKeyboard: true,
    // Los rechazados pasan por la misma revisión, que explica el motivo en lenguaje de productor.
    onDrop: (aceptados, rechazados) => {
      const archivo = aceptados[0] ?? rechazados[0]?.file
      if (!archivo) return
      const motivo = problemaDelArchivo(archivo)
      setProblema(motivo)
      if (!motivo) onSubir(archivo, fieldId || null)
    },
  })

  return (
    <div className="flex flex-col gap-4">
      <div className="flex max-w-md flex-col gap-1.5">
        <label htmlFor={idLote} className="text-sm font-medium">
          ¿De qué lote son los datos?
        </label>
        <Selector
          id={idLote}
          valor={fieldId}
          onCambiar={setFieldId}
          disabled={ocupado}
          vacio="De varios lotes (hay una columna «Lote»)"
          grupos={[{ opciones: lotes.map((l) => ({ valor: l.id, etiqueta: l.nombre })) }]}
        />
      </div>

      <div
        {...getRootProps()}
        className={cn(
          'flex flex-col items-center gap-3 rounded-md border-2 border-dashed border-border-strong bg-background px-4 py-8 text-center transition-colors',
          isDragActive && 'border-primary bg-primary-soft'
        )}
      >
        <input {...getInputProps()} aria-label="Archivo para importar" />
        <FileUp size={28} className="text-earth-brown-dark" aria-hidden="true" />
        <p className="text-sm">
          {isDragActive ? 'Suelte el archivo para leerlo.' : 'Arrastre el archivo hasta acá o elíjalo desde su dispositivo.'}
        </p>
        <Button type="button" variant="action" onClick={open} disabled={ocupado}>
          {ocupado && <Loader2 className="animate-spin" aria-hidden="true" />}
          {ocupado ? textoOcupado : 'Elegir archivo'}
        </Button>
        <p className="max-w-lg text-xs text-muted-foreground">
          Excel (.xlsx), .csv o PDF, hasta 5 MB. El PDF tiene que tener texto: uno escaneado no se puede leer. Antes de
          guardar va a ver cómo se interpretó.
        </p>
      </div>
      {aviso && <p className="text-sm text-muted-foreground">{aviso}</p>}
      {problema && <Aviso tono="error">{problema}</Aviso>}
    </div>
  )
}
