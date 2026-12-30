import { useState } from 'react'
import { Download } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import type { TipoImportacion } from '../../types/api'
import { descargarPlantilla } from '../../services/gestionClient'
import { ETIQUETAS_TIPO, TIPOS_IMPORTACION } from './etiquetas'

interface Props {
  tipos?: TipoImportacion[]
}

/** Botones para bajar una plantilla .xlsx de cada tipo de dato. */
export function Plantillas({ tipos = TIPOS_IMPORTACION }: Props) {
  const [bajando, setBajando] = useState<TipoImportacion | null>(null)

  const bajar = async (tipo: TipoImportacion) => {
    setBajando(tipo)
    try {
      const blob = await descargarPlantilla(tipo)
      const url = URL.createObjectURL(blob)
      const enlace = document.createElement('a')
      enlace.href = url
      enlace.download = `plantilla-${tipo.replace(/_/g, '-')}.xlsx`
      enlace.click()
      URL.revokeObjectURL(url)
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : 'No fue posible descargar la plantilla.')
    } finally {
      setBajando(null)
    }
  }

  return (
    <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-sm text-muted-foreground">
      <p className="min-w-60 flex-1">¿No tiene una planilla armada? Descargue la plantilla, complétela y súbala.</p>
      {tipos.map((tipo) => (
        <Button key={tipo} type="button" variant="outline" size="sm" onClick={() => bajar(tipo)} disabled={bajando !== null}>
          <Download aria-hidden="true" />
          Plantilla de {ETIQUETAS_TIPO[tipo].toLowerCase()}
        </Button>
      ))}
    </div>
  )
}
