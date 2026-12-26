import { useCallback, useState, type ReactNode } from 'react'
import { FileSpreadsheet, Map as MapIcon, MapPin, Search, Tractor } from 'lucide-react'
import { EstadoVacio } from '@/components/EstadoVacio'
import { Selector } from '@/components/Selector'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Skeleton } from '@/components/ui/skeleton'
import { TooltipProvider } from '@/components/ui/tooltip'
import { cn } from '@/lib/utils'
import type { TelemetriaNasa, TelemetriaNasaInfo, UserField } from '../types/api'
import { formatNumero } from '../utils/formatters'
import { FichaLote } from './FichaLote'
import { ImportarPlanilla } from './importar/ImportarPlanilla'

/** Desde esta cantidad de lotes la lista lleva buscador. */
const LOTES_PARA_BUSCAR = 6

interface Props {
  token: string | null
  lotes: UserField[]
  loteId: string | null
  cargandoLotes: boolean
  /** Clima y suelo del lote elegido: los pide la app, que también los usa para planificar. */
  infoGeneral: ReactNode
  telemetria: TelemetriaNasa | TelemetriaNasaInfo | null
  cargandoTelemetria: boolean
  onSeleccionarLote: (lote: UserField) => void
  /** Va al mapa; sin lote, para dibujar el primero. */
  onVerEnMapa: (lote: UserField | null) => void
  /** Avisa que cambiaron las campañas del lote, para que el mapa las vuelva a pedir. */
  onCampanasCambiaron: () => void
}

function sinTildes(texto: string): string {
  return texto.normalize('NFD').replace(/\p{Diacritic}/gu, '').toLowerCase()
}

/** Módulo de gestión: lista de lotes y ficha del lote elegido. Se carga aparte del mapa. */
export function GestionView({
  token,
  lotes,
  loteId,
  cargandoLotes,
  infoGeneral,
  telemetria,
  cargandoTelemetria,
  onSeleccionarLote,
  onVerEnMapa,
  onCampanasCambiaron,
}: Props) {
  const lote = lotes.find((l) => l.id === loteId) ?? null
  const [importar, setImportar] = useState(false)
  // Cambia cuando una importación guardó o deshizo datos: la ficha se vuelve a pedir.
  const [version, setVersion] = useState(0)
  const alImportar = useCallback(() => setVersion((v) => v + 1), [])

  const botonImportar = (
    <Button type="button" variant="action" onClick={() => setImportar(true)}>
      <FileSpreadsheet aria-hidden="true" />
      Importar planilla
    </Button>
  )

  return (
    <TooltipProvider>
      <main className="flex min-h-0 flex-1 bg-background">
        {(cargandoLotes || lotes.length > 0) && (
          <ListaLotes lotes={lotes} loteId={loteId} cargando={cargandoLotes} onSeleccionar={onSeleccionarLote} />
        )}

        <div className="min-w-0 flex-1 overflow-y-auto">
          {lotes.length > 1 && (
            <div className="px-4 pt-4 lg:hidden">
              <Selector
                aria-label="Lote"
                valor={loteId ?? ''}
                onCambiar={(id) => {
                  const elegido = lotes.find((l) => l.id === id)
                  if (elegido) onSeleccionarLote(elegido)
                }}
                placeholder="Seleccione un lote"
                grupos={[{ opciones: lotes.map((l) => ({ valor: l.id, etiqueta: l.nombre })) }]}
              />
            </div>
          )}
          {!token && !cargandoLotes && (
            <EstadoVacio Icono={Tractor} className="py-20">
              La sesión no está activa. Inicie sesión nuevamente para ver sus lotes.
            </EstadoVacio>
          )}
          {token && !cargandoLotes && lotes.length === 0 && (
            <EstadoVacio
              Icono={MapPin}
              className="py-20"
              accion={
                <Button type="button" variant="action" onClick={() => onVerEnMapa(null)}>
                  <MapIcon aria-hidden="true" />
                  Dibujar un lote en el mapa
                </Button>
              }
            >
              Todavía no tiene lotes. Dibuje el primero en el mapa para empezar a cargar sus datos.
            </EstadoVacio>
          )}
          {token && !lote && lotes.length > 0 && (
            <EstadoVacio Icono={Tractor} className="py-20" accion={botonImportar}>
              Elija un lote para ver y cargar sus campañas, labores, análisis de suelo, lluvias y gastos. Si ya los tiene
              en planillas, puede importarlas.
            </EstadoVacio>
          )}
          {token && lote && (
            <FichaLote
              key={lote.id}
              token={token}
              lote={lote}
              version={version}
              botonImportar={botonImportar}
              infoGeneral={infoGeneral}
              telemetria={telemetria}
              cargandoTelemetria={cargandoTelemetria}
              onVerEnMapa={() => onVerEnMapa(lote)}
              onCampanasCambiaron={onCampanasCambiaron}
            />
          )}
        </div>

        {token && (
          <ImportarPlanilla
            abierto={importar}
            onAbiertoChange={setImportar}
            token={token}
            lotes={lotes}
            fieldId={lote?.id ?? null}
            onImportado={alImportar}
            onVerLote={(l) => {
              setImportar(false)
              if (l.id !== loteId) onSeleccionarLote(l)
            }}
          />
        )}
      </main>
    </TooltipProvider>
  )
}

function ListaLotes({
  lotes,
  loteId,
  cargando,
  onSeleccionar,
}: {
  lotes: UserField[]
  loteId: string | null
  cargando: boolean
  onSeleccionar: (lote: UserField) => void
}) {
  const [busqueda, setBusqueda] = useState('')
  const buscado = sinTildes(busqueda.trim())
  const visibles = buscado
    ? lotes.filter((l) => sinTildes(`${l.nombre} ${l.departamento_nombre ?? ''}`).includes(buscado))
    : lotes

  return (
    <nav aria-label="Lotes" className="hidden w-72 shrink-0 flex-col gap-3 overflow-y-auto border-r px-3 py-5 lg:flex">
      <h2 className="px-3 font-sans text-sm font-semibold tracking-normal text-foreground">Sus lotes</h2>
      {lotes.length >= LOTES_PARA_BUSCAR && (
        <div className="relative px-1">
          <Search
            size={16}
            className="pointer-events-none absolute top-1/2 left-4 -translate-y-1/2 text-muted-foreground"
            aria-hidden="true"
          />
          <Input
            type="search"
            value={busqueda}
            onChange={(e) => setBusqueda(e.target.value)}
            placeholder="Buscar lote"
            aria-label="Buscar lote"
            className="pl-9"
          />
        </div>
      )}
      {cargando && lotes.length === 0 && (
        <div className="flex flex-col gap-2" aria-busy="true" aria-label="Cargando lotes">
          <Skeleton className="h-13" />
          <Skeleton className="h-13" />
          <Skeleton className="h-13" />
        </div>
      )}
      {buscado && visibles.length === 0 && (
        <p className="px-3 text-sm text-muted-foreground">Ningún lote coincide con «{busqueda.trim()}».</p>
      )}
      <ul className="flex flex-col gap-1">
        {visibles.map((l) => {
          const activo = l.id === loteId
          return (
            <li key={l.id}>
              <button
                type="button"
                aria-current={activo ? 'page' : undefined}
                onClick={() => onSeleccionar(l)}
                className={cn(
                  'grid w-full cursor-pointer grid-cols-[1fr_auto] items-baseline gap-x-3 rounded-sm px-3 py-2 text-left transition-colors outline-none hover:bg-accent focus-visible:ring-[3px] focus-visible:ring-ring/50',
                  activo && 'bg-primary-soft hover:bg-primary-soft'
                )}
              >
                <span className={cn('truncate text-sm font-medium', activo && 'font-semibold text-primary-dark')}>
                  {l.nombre}
                </span>
                <span className="text-right text-xs text-muted-foreground tabular-nums">
                  {l.hectareas ? `${formatNumero(l.hectareas)} ha` : 'Sin superficie'}
                </span>
                <span className="col-span-2 truncate text-xs text-muted-foreground">
                  {l.departamento_nombre ?? 'Sin ubicación'}
                </span>
              </button>
            </li>
          )
        })}
      </ul>
    </nav>
  )
}
