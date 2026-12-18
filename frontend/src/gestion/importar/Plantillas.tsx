import { useState } from 'react'
import { Download } from 'lucide-react'
import type { TipoImportacion } from '../../types/api'
import { descargarPlantilla } from '../../services/gestionClient'
import { ETIQUETAS_TIPO, TIPOS_IMPORTACION } from './etiquetas'

interface Props {
  tipos?: TipoImportacion[]
}

/** Botones para bajar una plantilla .xlsx de cada tipo de dato. */
export function Plantillas({ tipos = TIPOS_IMPORTACION }: Props) {
  const [bajando, setBajando] = useState<TipoImportacion | null>(null)
  const [error, setError] = useState<string | null>(null)

  const bajar = async (tipo: TipoImportacion) => {
    setBajando(tipo)
    setError(null)
    try {
      const blob = await descargarPlantilla(tipo)
      const url = URL.createObjectURL(blob)
      const enlace = document.createElement('a')
      enlace.href = url
      enlace.download = `plantilla-${tipo.replace(/_/g, '-')}.xlsx`
      enlace.click()
      URL.revokeObjectURL(url)
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'No fue posible descargar la plantilla.')
    } finally {
      setBajando(null)
    }
  }

  return (
    <section className="gestion-seccion" aria-label="Plantillas">
      <h3>¿No tiene una planilla armada?</h3>
      <p className="gestion-texto">
        Descargue la plantilla, complétela y súbala. También puede subir el informe del laboratorio tal como lo recibió:
        el sistema reconoce los encabezados más comunes.
      </p>
      <div className="importar-plantillas">
        {tipos.map((tipo) => (
          <button
            key={tipo}
            type="button"
            className="gestion-btn-secundario"
            onClick={() => bajar(tipo)}
            disabled={bajando !== null}
          >
            <Download size={14} aria-hidden="true" />
            <span>{ETIQUETAS_TIPO[tipo]}</span>
          </button>
        ))}
      </div>
      {error && (
        <p className="gestion-error" role="alert">
          {error}
        </p>
      )}
    </section>
  )
}
