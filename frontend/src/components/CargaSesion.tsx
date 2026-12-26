import { Loader2 } from 'lucide-react'
import { AppHeader, type Vista } from './AppHeader'
import { Skeleton } from '@/components/ui/skeleton'

const sinAccion = () => {}

/** Mientras se verifica la sesión guardada: la forma de la app desenfocada y un ícono de carga encima. */
export function CargaSesion({ vista }: { vista: Vista }) {
  return (
    <div className="relative h-dvh overflow-hidden bg-background" aria-busy="true">
      <div className="flex h-full flex-col" inert>
        <AppHeader vista={vista} esDemo={false} onCambiarVista={sinAccion} onUsuario={sinAccion} />
        {vista === 'mapa' ? (
          <div className="flex min-h-0 flex-1">
            <div className="flex-1 bg-primary-lighter/50" />
            <div className="hidden w-[38vw] flex-col gap-4 border-l p-6 lg:flex">
              <Skeleton className="h-8 w-1/2" />
              <Skeleton className="h-52 w-full" />
              <Skeleton className="h-72 w-full" />
            </div>
          </div>
        ) : (
          <div className="flex flex-col gap-4 p-6 lg:pl-80">
            <Skeleton className="h-8 w-60" />
            <Skeleton className="h-32 w-full" />
            <Skeleton className="h-72 w-full" />
          </div>
        )}
      </div>
      <div role="status" className="absolute inset-0 z-50 flex items-center justify-center bg-background/40 backdrop-blur-md">
        <Loader2 size={40} className="animate-spin text-primary" aria-hidden="true" />
        <span className="sr-only">Verificando sesión</span>
      </div>
    </div>
  )
}
