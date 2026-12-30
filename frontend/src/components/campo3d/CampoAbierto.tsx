import { useCallback, useEffect, useRef, useState, type KeyboardEvent, type ReactNode, type RefObject } from 'react'
import type { Map as MapaLeaflet } from 'leaflet'
import { ArrowLeft, Box, ChevronDown, Droplets, Layers, Map as IconoMapa } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { cn } from '@/lib/utils'
import { fetchAguaCampo, fetchRelieve } from '../../services/fieldsClient'
import type { AguaCampo, AguaCampoResponse, RelieveCampo, RelieveResponse, UserField } from '../../types/api'
import { formatNumero } from '../../utils/formatters'
import { Aviso } from '../Aviso'
import { Desplegable } from '../Desplegable'
import type { MapaAgua } from './agua'
import type { MapaAlturas } from './alturas'
import type { EscenaCampo } from './escena'
import { limitesDe } from './proyeccion'

/** Hasta dónde se acerca el mapa: con más zoom, en zonas rurales falta imagen. */
const ZOOM_MAXIMO = 17
/** Con más aumento el terreno se deforma y deja de parecerse al campo. */
const EXAGERACION_MAXIMA = 3
/** Con menos desnivel, dos fuentes de relieve distintas suelen no coincidir (prueba de Pergamino). */
const DESNIVEL_CONFIABLE_M = 3
const PASO_GIRO = 0.12
const FUNDIDO_MS = 300
const ANCHO_PANEL_AL_COSTADO = 640
const ALTO_BOTON_VOLVER = 64

interface VistaMapa {
  centro: [number, number]
  zoom: number
}

interface Props {
  mapa: MapaLeaflet
  campo: UserField
  token: string | null
  color: string
  /** El usuario ya volvió: se hace el camino inverso y al final se llama a `onCerrado`. */
  cerrando: boolean
  /** Dónde estaba el mapa antes de entrar. */
  vistaPrevia: RefObject<VistaMapa | null>
  onVolver: () => void
  onCerrado: () => void
}

function esRelieveCompleto(r: RelieveResponse): r is RelieveCampo {
  return r.estado === 'disponible' && r.limites !== null && r.filas !== null && r.columnas !== null
}

function esAguaCompleta(a: AguaCampoResponse): a is AguaCampo {
  return a.estado === 'disponible' && a.limites !== null && a.filas !== null && a.columnas !== null
}

function resumenAgua(agua: AguaCampo, enLoMasBajo: boolean): string {
  const periodo = `Entre ${agua.desde_anio} y ${agua.hasta_anio}, el satélite`
  if (agua.superficie_pct === 0) return `${periodo} no registró agua en este campo.`
  const parte = agua.superficie_pct < 1 ? 'menos del 1 %' : `el ${Math.round(agua.superficie_pct)} %`
  return `${periodo} vio agua en ${parte} del campo${enLoMasBajo ? ', sobre todo en la parte más baja' : ''}.`
}

const VISTAS = [
  { arriba: false, etiqueta: 'En 3D', Icono: Box },
  { arriba: true, etiqueta: 'Desde arriba', Icono: IconoMapa },
] as const

/** Aumento inicial: el máximo en la llanura, menos donde el desnivel ya se nota solo. */
function exageracionSugerida(poligono: [number, number][], desnivel: number): number {
  const { sur, norte } = limitesDe(poligono)
  const largo = (norte - sur) * 111_320
  const ideal = (largo * 0.12) / Math.max(desnivel, 0.1)
  return Math.min(EXAGERACION_MAXIMA, Math.max(1, Math.round(ideal * 2) / 2))
}

/** Vista de un campo: el mapa se acerca, se convierte en el terreno en 3D y, al volver, lo contrario. */
export function CampoAbierto({ mapa, campo, token, color, cerrando, vistaPrevia, onVolver, onCerrado }: Props) {
  const contenedor = useRef<HTMLDivElement>(null)
  const escena = useRef<EscenaCampo | null>(null)
  const botonVolver = useRef<HTMLButtonElement>(null)
  const [poligono] = useState(() => campo.polygon ?? [])
  const [sinAnimacion] = useState(() => window.matchMedia('(prefers-reduced-motion: reduce)').matches)
  const [encuadrado, setEncuadrado] = useState(false)
  const [escenaLista, setEscenaLista] = useState(false)
  const [visible, setVisible] = useState(false)
  /** Al volver, el 3D ya coincide con el mapa y se lo puede mostrar detrás. */
  const [alineado, setAlineado] = useState(false)
  const [sin3D, setSin3D] = useState(false)
  const [relieve, setRelieve] = useState<RelieveResponse | null>(null)
  const [falloRelieve, setFalloRelieve] = useState(false)
  const [intento, setIntento] = useState(0)
  const [exageracion, setExageracion] = useState(1)
  const [desdeArriba, setDesdeArriba] = useState(false)
  const [conAlturas, setConAlturas] = useState(false)
  const [agua, setAgua] = useState<AguaCampoResponse | null>(null)
  const [falloAgua, setFalloAgua] = useState(false)
  const [conAgua, setConAgua] = useState(true)
  const [mapaAgua, setMapaAgua] = useState<MapaAgua | null>(null)
  const [conDetalle, setConDetalle] = useState(() => window.innerWidth >= ANCHO_PANEL_AL_COSTADO)
  const [mapaAlturas, setMapaAlturas] = useState<MapaAlturas | null>(null)
  const panel = useRef<HTMLElement>(null)
  const marcaBajo = useRef<HTMLDivElement>(null)
  const marcaAlto = useRef<HTMLDivElement>(null)

  const encuadre = useCallback(() => {
    const { lat, lng } = mapa.getCenter()
    return { centro: { lat, lon: lng }, zoom: mapa.getZoom() }
  }, [mapa])

  // 1. El mapa se acerca al campo.
  useEffect(() => {
    if (!vistaPrevia.current) {
      const { lat, lng } = mapa.getCenter()
      vistaPrevia.current = { centro: [lat, lng], zoom: mapa.getZoom() }
    }
    const { sur, norte, oeste, este } = limitesDe(poligono)
    const alLlegar = () => setEncuadrado(true)
    const opciones = { padding: [56, 72] as [number, number], maxZoom: ZOOM_MAXIMO }
    const limites: [[number, number], [number, number]] = [
      [sur, oeste],
      [norte, este],
    ]
    mapa.stop()
    mapa.once('moveend', alLlegar)
    if (sinAnimacion) mapa.fitBounds(limites, { ...opciones, animate: false })
    else mapa.flyToBounds(limites, { ...opciones, duration: 0.8 })
    botonVolver.current?.focus({ preventScroll: true })
    return () => {
      mapa.off('moveend', alLlegar)
    }
  }, [mapa, poligono, sinAnimacion, vistaPrevia])

  // 2. Mientras tanto se prepara la escena. El 3D se descarga recién acá: no pesa en la carga del mapa.
  useEffect(() => {
    let cancelado = false
    let creada: EscenaCampo | null = null
    const preparar = async () => {
      const [{ EscenaCampo }, { crearTexturaCampo }] = await Promise.all([import('./escena'), import('./textura')])
      const imagen = await crearTexturaCampo(poligono)
      if (cancelado || !contenedor.current) return
      creada = new EscenaCampo(contenedor.current, poligono, imagen, {
        color,
        sinAnimacion,
        alPerder3D: () => {
          setVisible(false)
          setSin3D(true)
        },
      })
      escena.current = creada
      setEscenaLista(true)
    }
    preparar().catch((error: unknown) => {
      console.error(error)
      if (!cancelado) setSin3D(true)
    })
    return () => {
      cancelado = true
      creada?.destruir()
      escena.current = null
      setEscenaLista(false)
    }
  }, [poligono, color, sinAnimacion])

  // 3. El relieve se pide aparte: si tarda, el campo ya se ve plano y se levanta al llegar.
  useEffect(() => {
    if (!token) return
    const control = new AbortController()
    fetchRelieve(token, campo.id, control.signal)
      .then((datos) => {
        setRelieve(datos)
        setFalloRelieve(!esRelieveCompleto(datos))
        if (esRelieveCompleto(datos)) setExageracion(exageracionSugerida(poligono, datos.desnivel_m ?? 0))
      })
      .catch(() => {
        if (!control.signal.aborted) setFalloRelieve(true)
      })
    fetchAguaCampo(token, campo.id, control.signal)
      .then((datos) => {
        setAgua(datos)
        setFalloAgua(!esAguaCompleta(datos))
      })
      .catch(() => {
        if (!control.signal.aborted) setFalloAgua(true)
      })
    return () => control.abort()
  }, [token, campo.id, poligono, intento])

  // 4. Con el mapa quieto y la escena lista, el 3D aparece calcado encima y se inclina.
  useEffect(() => {
    if (!encuadrado || !escenaLista || cerrando || sin3D) return
    const actual = escena.current
    if (!actual) return
    void actual.entrar(encuadre())
    setVisible(true)
  }, [encuadrado, escenaLista, cerrando, sin3D, encuadre])

  const terreno = relieve && esRelieveCompleto(relieve) ? relieve : null
  useEffect(() => {
    if (!visible || cerrando || !terreno) return
    escena.current?.ponerRelieve(terreno, exageracionSugerida(poligono, terreno.desnivel_m ?? 0))
    escena.current?.elevar()
    let cancelado = false
    void import('./alturas').then(({ crearMapaAlturas }) => {
      if (cancelado || !escena.current || !marcaBajo.current || !marcaAlto.current) return
      const mapaNuevo = crearMapaAlturas(poligono, terreno)
      escena.current.ponerMapaAlturas(mapaNuevo, { masBajo: marcaBajo.current, masAlto: marcaAlto.current })
      setMapaAlturas(mapaNuevo)
    })
    return () => {
      cancelado = true
    }
  }, [visible, cerrando, terreno, poligono])

  const aguaVista = agua && esAguaCompleta(agua) ? agua : null
  useEffect(() => {
    if (!visible || cerrando || (!aguaVista && !terreno)) return
    let cancelado = false
    void import('./agua').then(({ crearMapaAgua }) => {
      if (cancelado || !escena.current) return
      const mapaNuevo = crearMapaAgua(poligono, aguaVista, terreno)
      escena.current.ponerCapa('agua', mapaNuevo.imagen)
      setMapaAgua(mapaNuevo)
    })
    return () => {
      cancelado = true
    }
  }, [visible, cerrando, aguaVista, terreno, poligono])

  useEffect(() => {
    if (mapaAgua && !cerrando) escena.current?.mostrarCapa('agua', conAgua)
  }, [mapaAgua, conAgua, cerrando])

  // El terreno se corre para que el panel no lo tape: al costado en pantallas anchas, abajo en celular.
  const hayPanel = visible && !cerrando && (terreno !== null || aguaVista !== null)
  useEffect(() => {
    const elemento = panel.current
    const vista = contenedor.current
    if (!hayPanel || !elemento || !vista) return
    const medir = () => {
      const alCostado = vista.clientWidth >= ANCHO_PANEL_AL_COSTADO
      escena.current?.ponerMargenes({
        izquierda: alCostado ? elemento.offsetLeft + elemento.offsetWidth : 0,
        arriba: alCostado ? 0 : ALTO_BOTON_VOLVER,
        abajo: alCostado ? 0 : vista.clientHeight - elemento.offsetTop,
      })
    }
    const observador = new ResizeObserver(medir)
    observador.observe(elemento)
    observador.observe(vista)
    return () => observador.disconnect()
  }, [hayPanel])

  const cambiarAlturas = (mostrar: boolean) => {
    setConAlturas(mostrar)
    escena.current?.mostrarCapa('alturas', mostrar)
  }

  const cambiarVista = (arriba: boolean) => {
    if (arriba === desdeArriba) return
    setDesdeArriba(arriba)
    escena.current?.verDesdeArriba(arriba)
    // Desde arriba la forma no se ve sin los colores; en 3D queda como estaba.
    if (arriba) cambiarAlturas(true)
  }

  // 5. Al volver: el terreno se aplana sobre el mapa y el mapa se aleja a donde estaba.
  useEffect(() => {
    if (!cerrando) return
    let cancelado = false
    const cerrar = async () => {
      if (visible && escena.current) {
        await escena.current.salir(encuadre())
        if (cancelado) return
        setAlineado(true)
        if (!sinAnimacion) await new Promise((seguir) => window.setTimeout(seguir, FUNDIDO_MS))
      }
      if (cancelado) return
      const previa = vistaPrevia.current
      vistaPrevia.current = null
      mapa.stop()
      if (previa) {
        if (sinAnimacion) mapa.setView(previa.centro, previa.zoom, { animate: false })
        else mapa.flyTo(previa.centro, previa.zoom, { duration: 0.8 })
      }
      onCerrado()
    }
    void cerrar()
    return () => {
      cancelado = true
    }
    // Solo depende de la orden de cerrar: cambiar `visible` a mitad de camino no debe reiniciar la salida.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cerrando])

  useEffect(() => {
    const alTeclear = (e: globalThis.KeyboardEvent) => {
      // Con un diálogo o una lista abierta, Escape cierra eso y no la vista.
      if (e.key !== 'Escape' || e.defaultPrevented || document.querySelector('[role="dialog"], [role="listbox"]')) return
      onVolver()
    }
    window.addEventListener('keydown', alTeclear)
    return () => window.removeEventListener('keydown', alTeclear)
  }, [onVolver])

  const reintentar = () => {
    setFalloRelieve(false)
    setFalloAgua(false)
    setIntento((n) => n + 1)
  }

  const moverConTeclado = (e: KeyboardEvent) => {
    const actual = escena.current
    if (!actual) return
    const acciones: Record<string, () => void> = {
      ArrowLeft: () => actual.girar(-PASO_GIRO, 0),
      ArrowRight: () => actual.girar(PASO_GIRO, 0),
      ArrowUp: () => actual.girar(0, -PASO_GIRO),
      ArrowDown: () => actual.girar(0, PASO_GIRO),
      '+': () => actual.acercar(0.9),
      '-': () => actual.acercar(1.1),
    }
    const accion = acciones[e.key]
    if (!accion) return
    e.preventDefault()
    accion()
  }

  const enVista = visible && !cerrando
  return (
    <div className="absolute inset-0 z-[460] overflow-hidden" role="region" aria-label={`Vista del campo ${campo.nombre}`}>
      {/* El mapa se apaga detrás del terreno. Al volver reaparece recién cuando el 3D ya coincide con él:
          antes se verían dos contornos girados. */}
      <div
        className={cn(
          'absolute inset-0 bg-background transition-opacity duration-300 motion-reduce:transition-none',
          visible && !alineado ? 'opacity-100' : 'opacity-0'
        )}
      />
      <div
        ref={contenedor}
        role="application"
        aria-label="Terreno del campo en 3D. Use las flechas para girar y los signos más y menos para acercar."
        tabIndex={enVista ? 0 : -1}
        onKeyDown={moverConTeclado}
        className={cn(
          'absolute inset-0 cursor-grab outline-none active:cursor-grabbing focus-visible:ring-[3px] focus-visible:ring-ring/50 focus-visible:ring-inset',
          !visible && 'invisible'
        )}
      />

      {/* Carteles sobre el terreno: la escena los ubica en cada cuadro. */}
      <div
        className={cn('pointer-events-none absolute inset-0 transition-opacity', enVista && conAlturas ? 'opacity-100' : 'opacity-0')}
        aria-hidden="true"
      >
        {([[marcaBajo, 'Más bajo'], [marcaAlto, 'Más alto']] as const).map(([ref, texto]) => (
          <div key={texto} ref={ref} className="absolute top-0 left-0">
            <span className="absolute size-2.5 -translate-1/2 rounded-full border-2 border-foreground bg-popover" />
            <span className="absolute bottom-2 -translate-x-1/2 rounded-sm bg-popover px-1.5 py-0.5 text-xs font-semibold whitespace-nowrap shadow-sm">
              {texto}
            </span>
          </div>
        ))}
      </div>

      <div className="pointer-events-none absolute inset-x-3 top-3 flex flex-col items-start gap-2 *:pointer-events-auto sm:inset-x-4 sm:top-4">
        {!cerrando && (
          <Button ref={botonVolver} type="button" variant="outline" className="h-10 bg-popover shadow-md" onClick={onVolver}>
            <ArrowLeft aria-hidden="true" />
            Volver al mapa
          </Button>
        )}
        {!cerrando && sin3D && (
          <Aviso className="max-w-sm shadow-md">Este dispositivo no puede mostrar el terreno en 3D. El campo se ve en el mapa.</Aviso>
        )}
        {enVista && falloRelieve && (
          <Aviso
            className="max-w-sm shadow-md"
            onReintentar={reintentar}
          >
            No fue posible obtener la forma del terreno. El campo se muestra plano.
          </Aviso>
        )}
      </div>

      {hayPanel && (
        <section
          ref={panel}
          aria-label="Relieve del campo"
          className="absolute bottom-24 left-3 flex w-72 max-w-[calc(100%-1.5rem)] flex-col gap-2 rounded-lg bg-popover p-3 text-sm shadow-md sm:left-4 lg:bottom-4"
        >
          {terreno && (
            <div role="group" aria-label="Vista" className="flex gap-1 rounded-md bg-muted p-1">
              {VISTAS.map(({ arriba, etiqueta, Icono }) => (
                <button
                  key={etiqueta}
                  type="button"
                  aria-pressed={desdeArriba === arriba}
                  onClick={() => cambiarVista(arriba)}
                  className={cn(
                    'flex h-8 flex-1 cursor-pointer items-center justify-center gap-1.5 rounded-sm px-2 font-medium text-muted-foreground transition-colors outline-none hover:text-foreground focus-visible:ring-[3px] focus-visible:ring-ring/50 pointer-coarse:h-11',
                    desdeArriba === arriba && 'bg-card font-semibold text-primary-dark shadow-sm'
                  )}
                >
                  <Icono size={16} aria-hidden="true" />
                  {etiqueta}
                </button>
              ))}
            </div>
          )}
          <div role="group" aria-label="Datos sobre la foto" className="flex gap-2">
            <BotonCapa activa={conAgua} disabled={!mapaAgua} onClick={() => setConAgua(!conAgua)}>
              <Droplets aria-hidden="true" />
              Agua
            </BotonCapa>
            <BotonCapa activa={conAlturas} disabled={!mapaAlturas} onClick={() => cambiarAlturas(!conAlturas)}>
              <Layers aria-hidden="true" />
              Alturas
            </BotonCapa>
          </div>

          {aguaVista && <p>{resumenAgua(aguaVista, mapaAgua?.enLoMasBajo ?? false)}</p>}
          {falloAgua && (
            <p className="text-muted-foreground">
              No fue posible consultar el registro de agua.{' '}
              <button type="button" onClick={reintentar} className="cursor-pointer font-medium text-foreground underline">
                Reintentar
              </button>
            </p>
          )}
          {conAgua && mapaAgua && (
            <ul className="flex flex-col gap-1 text-xs">
              {mapaAgua.hayVariasVeces && <Referencia clase="bg-water-rain-darker">Se vio agua varias veces</Referencia>}
              {aguaVista && aguaVista.superficie_pct > 0 && <Referencia clase="bg-water-rain">Se vio agua alguna vez</Referencia>}
              {mapaAgua.hayParteBaja && (
                <Referencia clase="bg-[repeating-linear-gradient(135deg,var(--color-water-rain-soft)_0_3px,var(--color-earth-brown)_3px_6px)]">
                  Parte más baja: si se junta agua, sería acá
                </Referencia>
              )}
            </ul>
          )}

          {conAlturas && mapaAlturas && (
            <div>
              <div
                className="h-3 rounded-sm border"
                style={{ background: `linear-gradient(to right, ${mapaAlturas.colores.join(', ')})` }}
                aria-hidden="true"
              />
              <p className="flex justify-between text-xs">
                <span>Más bajo</span>
                <span>Más alto</span>
              </p>
              {mapaAlturas.pasoCurvas !== null && (
                <p className="text-xs text-muted-foreground">Entre una línea y otra: {formatNumero(mapaAlturas.pasoCurvas)} m de altura.</p>
              )}
            </div>
          )}

          <button
            type="button"
            aria-expanded={conDetalle}
            onClick={() => setConDetalle(!conDetalle)}
            className="flex cursor-pointer items-center justify-between rounded-sm text-left font-medium outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50 pointer-coarse:h-9"
          >
            {terreno ? (
              <span>
                Desnivel del campo: <strong className="font-semibold tabular-nums">{formatNumero(terreno.desnivel_m ?? 0)} m</strong>
              </span>
            ) : (
              'Cómo leer estos datos'
            )}
            <ChevronDown size={16} className={cn('transition-transform', conDetalle && 'rotate-180')} aria-hidden="true" />
            <span className="sr-only">Ver detalle</span>
          </button>
          <Desplegable abierto={conDetalle}>
            <div className="flex flex-col gap-1.5 text-xs text-muted-foreground">
              {terreno && !desdeArriba && (
                <label className="flex flex-col text-sm">
                  <span className="tabular-nums">
                    {exageracion === 1 ? 'Relieve en tamaño real' : `Relieve aumentado ${formatNumero(exageracion)} veces`}
                  </span>
                  <input
                    type="range"
                    min={1}
                    max={EXAGERACION_MAXIMA}
                    step={0.5}
                    value={exageracion}
                    aria-label="Aumento del relieve"
                    aria-valuetext={`${formatNumero(exageracion)} veces`}
                    onChange={(e) => {
                      const valor = Number(e.target.value)
                      setExageracion(valor)
                      escena.current?.ponerExageracion(valor)
                    }}
                    className="h-6 w-full cursor-pointer accent-primary outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50 pointer-coarse:h-11"
                  />
                </label>
              )}
              {aguaVista && <p>El satélite no ve charcos chicos o breves, ni el agua bajo el cultivo. Consulte al dueño o a un vecino.</p>}
              {terreno && (terreno.desnivel_m ?? 0) < DESNIVEL_CONFIABLE_M && <p>Con tan poco desnivel, la forma del terreno es orientativa.</p>}
              {terreno?.advertencias.map((texto) => (
                <p key={texto}>{texto}</p>
              ))}
            </div>
          </Desplegable>
        </section>
      )}
    </div>
  )
}

function BotonCapa({ activa, disabled, onClick, children }: { activa: boolean; disabled: boolean; onClick: () => void; children: ReactNode }) {
  return (
    <Button
      type="button"
      variant="outline"
      size="sm"
      aria-pressed={activa}
      disabled={disabled}
      onClick={onClick}
      className={cn('flex-1 pointer-coarse:h-11', activa && 'border-primary bg-primary-soft text-primary-dark hover:bg-primary-soft')}
    >
      {children}
    </Button>
  )
}

function Referencia({ clase, children }: { clase: string; children: ReactNode }) {
  return (
    <li className="flex items-center gap-2">
      <span className={cn('size-3.5 shrink-0 rounded-sm border', clase)} aria-hidden="true" />
      {children}
    </li>
  )
}
