import { useState, type ReactNode } from 'react'
import { ChevronLeft, ChevronRight, ChevronUp } from 'lucide-react'
import { motion } from 'motion/react'
import { Button } from '@/components/ui/button'
import { Drawer, DrawerContent, DrawerDescription, DrawerTitle } from '@/components/ui/drawer'
import { CONSULTA_ESCRITORIO, useMediaQuery } from '@/hooks/useMediaQuery'
import type { Coordenadas } from '../types/api'
import { formatNumero } from '../utils/formatters'

const formatoCoordenada = new Intl.NumberFormat('es-AR', { minimumFractionDigits: 3, maximumFractionDigits: 3 })

interface Props {
  titulo: string
  hectareas: number | null
  /** null mientras no hay un lote ni un polígono: no hay un punto que informar. */
  coordenadas: Coordenadas | null
  /** Con el polígono a medio marcar, en pantallas chicas el mapa queda libre. */
  dibujando: boolean
  children: ReactNode
}

/** Planificación y recomendaciones del lote en la vista Mapa; sus datos están en Gestión. Al costado y colapsable en escritorio; deslizable desde abajo en celular. */
export function PanelLote(props: Props) {
  const esEscritorio = useMediaQuery(CONSULTA_ESCRITORIO)
  return esEscritorio ? <PanelLateral {...props} /> : <PanelDeslizable {...props} />
}

function PanelLateral(props: Props) {
  const [abierto, setAbierto] = useState(true)
  return (
    <aside className="relative z-20 h-full shrink-0" aria-label="Panel del lote">
      <Button
        type="button"
        variant="outline"
        size="icon"
        onClick={() => setAbierto((v) => !v)}
        aria-expanded={abierto}
        aria-label={abierto ? 'Ocultar el panel del lote' : 'Mostrar el panel del lote'}
        title={abierto ? 'Ocultar el panel' : 'Mostrar el panel'}
        className="absolute top-1/2 right-full h-14 w-7 -translate-y-1/2 rounded-r-none border-r-0 shadow-sm"
      >
        {abierto ? <ChevronRight aria-hidden="true" /> : <ChevronLeft aria-hidden="true" />}
      </Button>
      <motion.div
        initial={false}
        animate={{ width: abierto ? 'clamp(440px, 38vw, 600px)' : '0px' }}
        transition={{ duration: 0.22, ease: 'easeOut' }}
        className="h-full overflow-hidden border-l bg-background"
        // Cerrado sigue montado, así al reabrir no se pierde lo que estaba desplegado.
        inert={!abierto}
      >
        <div className="h-full w-[clamp(440px,38vw,600px)]">
          <Contenido {...props} encabezado={<h2 className="truncate text-2xl leading-tight">{props.titulo}</h2>} />
        </div>
      </motion.div>
    </aside>
  )
}

function PanelDeslizable(props: Props) {
  const [abierto, setAbierto] = useState(false)
  return (
    <>
      {!props.dibujando && (
        <button
          type="button"
          onClick={() => setAbierto(true)}
          className="absolute inset-x-3 bottom-3 z-[500] flex cursor-pointer items-center justify-between gap-3 rounded-lg bg-popover px-4 py-3 text-left shadow-md outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50"
        >
          <span className="min-w-0">
            <span className="block truncate font-heading text-lg leading-tight font-bold text-primary">{props.titulo}</span>
            <span className="block text-sm text-muted-foreground">Ver planificación y recomendaciones</span>
          </span>
          <ChevronUp size={20} className="shrink-0 text-muted-foreground" aria-hidden="true" />
        </button>
      )}
      <Drawer open={abierto && !props.dibujando} onOpenChange={setAbierto}>
        <DrawerContent className="data-[vaul-drawer-direction=bottom]:max-h-[90dvh]">
          <DrawerDescription className="sr-only">Planificación y recomendaciones del lote</DrawerDescription>
          <Contenido {...props} encabezado={<DrawerTitle className="truncate font-heading text-2xl leading-tight text-primary">{props.titulo}</DrawerTitle>} />
        </DrawerContent>
      </Drawer>
    </>
  )
}

function Contenido({ hectareas, coordenadas, encabezado, children }: Props & { encabezado: ReactNode }) {
  const datos = [
    hectareas !== null ? `${formatNumero(hectareas)} ha` : null,
    coordenadas ? `${formatoCoordenada.format(coordenadas.lat)}; ${formatoCoordenada.format(coordenadas.lon)}` : null,
  ].filter(Boolean)
  return (
    <div className="flex h-full min-h-0 flex-col">
      <header className="shrink-0 border-b px-4 py-4 sm:px-6">
        {encabezado}
        {datos.length > 0 && <p className="truncate text-sm text-muted-foreground tabular-nums">{datos.join(' · ')}</p>}
      </header>
      <div className="flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto px-4 pt-4 pb-8 *:shrink-0 sm:px-6">{children}</div>
    </div>
  )
}
