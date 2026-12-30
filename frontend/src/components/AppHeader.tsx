import { ClipboardList, Map as MapIcon, User } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { cn } from '@/lib/utils'
import { BrandBlock } from './BrandBlock'

export type Vista = 'mapa' | 'gestion'

const VISTAS = [
  { id: 'mapa', label: 'Mapa', Icono: MapIcon },
  { id: 'gestion', label: 'Gestión', Icono: ClipboardList },
] as const

interface Props {
  vista: Vista
  esDemo: boolean
  onCambiarVista: (vista: Vista) => void
  onUsuario: () => void
}

/** Encabezado compartido: marca, vista principal y cuenta. */
export function AppHeader({ vista, esDemo, onCambiarVista, onUsuario }: Props) {
  const rotuloUsuario = esDemo ? 'Iniciar sesión o crear cuenta' : 'Cuenta de usuario e idioma'
  return (
    <header className="relative z-10 grid h-15 shrink-0 grid-cols-[1fr_auto_1fr] items-center gap-2 border-b bg-background px-4 sm:gap-3 sm:px-6">
      <div className="max-sm:[&_.brand-logo]:size-9 max-sm:[&_h1]:text-[1.75rem]">
        <BrandBlock />
      </div>
      <nav aria-label="Vista principal" className="flex gap-1 rounded-md bg-muted p-1">
        {VISTAS.map(({ id, label, Icono }) => (
          <button
            key={id}
            type="button"
            aria-current={vista === id ? 'page' : undefined}
            onClick={() => onCambiarVista(id)}
            className={cn(
              'flex h-8 cursor-pointer items-center gap-1.5 rounded-sm px-2.5 text-sm font-medium text-muted-foreground transition-colors outline-none hover:text-foreground focus-visible:ring-[3px] focus-visible:ring-ring/50 sm:px-4 pointer-coarse:h-11',
              vista === id && 'bg-card font-semibold text-primary-dark shadow-sm'
            )}
          >
            <Icono size={16} className="max-sm:hidden" aria-hidden="true" />
            {label}
          </button>
        ))}
      </nav>
      <Button
        type="button"
        variant="ghost"
        size="icon"
        className="justify-self-end rounded-full"
        onClick={onUsuario}
        aria-label={rotuloUsuario}
        title={rotuloUsuario}
      >
        <User aria-hidden="true" />
      </Button>
    </header>
  )
}
