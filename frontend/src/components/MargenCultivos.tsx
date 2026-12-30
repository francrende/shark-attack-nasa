import { useId, useState } from 'react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { cn } from '@/lib/utils'
import { guardarAlquiler, leerAlquiler, type AlquilerLote } from '../services/alquilerLote'
import type { Margen, TipoPrecio } from '../types/api'
import { formatMonto } from '../utils/formatters'
import {
  ALQUILER_MAXIMO_QQ,
  alquilerUsdHa,
  escenarios,
  type Escenarios,
  escribirQuintales,
  formatUsd,
  leerQuintales,
  margenSegun,
  textoFaltaPrecioCosecha,
  textoMargen,
  textoParteAlquiler,
  textoPrecio,
  textoProcedencia,
} from '../utils/margen'
import { Aviso } from './Aviso'
import { BotonDetalle } from './BotonDetalle'
import { Desplegable } from './Desplegable'
import { Seccion } from './Seccion'

export interface CultivoConMargen {
  cultivo: string
  nombre: string
  margen: Margen
}

interface Props {
  /** Cultivos que hoy se pueden sembrar, en el orden del ranking. */
  cultivos: CultivoConMargen[]
  precioParaComparar: TipoPrecio | null
  /** Identifica el lote para recordar su alquiler. Usar también como `key`. */
  lote: string
}

/** Cuánto puede dejar cada cultivo por hectárea, en campo propio o alquilado. */
export function MargenCultivos({ cultivos, precioParaComparar, lote }: Props) {
  const [alquiler, setAlquiler] = useState<AlquilerLote>(() => leerAlquiler(lote))
  const [texto, setTexto] = useState<string | null>(null)
  const [detalle, setDetalle] = useState(false)

  const tipo: TipoPrecio = precioParaComparar ?? 'hoy'
  const conMargen = cultivos.filter((c) => margenSegun(c.margen, tipo))
  const sinMargen = cultivos.filter((c) => !margenSegun(c.margen, tipo))
  const ejemplo = conMargen[0]?.margen
  const referencia = ejemplo?.alquiler_referencia_qq_soja_ha ?? null

  const guardado = alquiler.quintales ?? referencia
  const valorCampo = texto ?? (guardado === null ? '' : escribirQuintales(guardado))
  const quintales = texto === null ? guardado : leerQuintales(texto)
  const qqAplicado = alquiler.alquilado ? quintales : null
  const faltaAlquiler = alquiler.alquilado && quintales === null

  const cambiar = (nuevo: AlquilerLote) => {
    setAlquiler(nuevo)
    guardarAlquiler(lote, nuevo)
  }

  const filas = conMargen.map((c) => {
    const principal = margenSegun(c.margen, tipo)
    const secundario = tipo === 'a_cosecha' ? c.margen.hoy : null
    const calcular = (m: typeof principal | undefined) =>
      m && !faltaAlquiler ? escenarios(m, c.margen.alquiler_proporcion, qqAplicado) : null
    return { ...c, valores: calcular(principal), conPrecioDeHoy: calcular(secundario)?.esperado ?? null }
  })
  const escala = calcularEscala(filas.flatMap((f) => (f.valores ? [f.valores] : [])))

  const faltaCosecha = tipo === 'hoy' ? conMargen.filter((c) => !c.margen.a_cosecha).map((c) => c.nombre.toLowerCase()) : []
  const avisosComunes = [...new Set(conMargen.flatMap((c) => c.margen.advertencias))].map((aviso) => ({
    aviso,
    nombres: conMargen.filter((c) => c.margen.advertencias.includes(aviso)).map((c) => c.nombre),
  }))

  return (
    <Seccion
      titulo="Margen por cultivo"
      descripcion="Lo que puede quedar por hectárea después de vender y pagar los gastos directos."
    >
      {conMargen.length > 0 && (
        <TenenciaCampo
          alquilado={alquiler.alquilado}
          onCambiar={(alquilado) => cambiar({ ...alquiler, alquilado })}
        />
      )}

      {conMargen.length > 0 && alquiler.alquilado && (
        <CampoAlquiler
          valor={valorCampo}
          valido={quintales !== null}
          vacio={valorCampo.trim() === ''}
          propio={alquiler.quintales !== null || texto !== null}
          hayReferencia={referencia !== null}
          usdHa={
            quintales === null || !ejemplo
              ? null
              : alquilerUsdHa(quintales, margenSegun(ejemplo, tipo)?.precio_soja_usd_t)
          }
          onCambiar={(nuevo) => {
            setTexto(nuevo)
            const qq = leerQuintales(nuevo)
            if (qq !== null) cambiar({ ...alquiler, quintales: qq })
          }}
          onRestablecer={() => {
            setTexto(null)
            cambiar({ ...alquiler, quintales: null })
          }}
        />
      )}

      {faltaCosecha.length > 0 && <Aviso tono="info">{textoFaltaPrecioCosecha(faltaCosecha)}</Aviso>}

      <ul className="-my-1 divide-y" aria-live="polite">
        {filas.map((f) => (
          <li key={f.cultivo} className="flex flex-col gap-2 py-3 text-sm">
            <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-0.5">
              <strong className="text-base font-semibold">{f.nombre}</strong>
              {f.valores && (
                <span className="text-xs text-muted-foreground">
                  Esperado:{' '}
                  <strong className={cn('text-base text-foreground tabular-nums', f.valores.esperado < 0 && 'text-heat-soil-dark')}>
                    {textoMargen(f.valores.esperado)}
                  </strong>
                </span>
              )}
            </div>
            {f.valores ? (
              <>
                {f.valores.malo !== null && f.valores.bueno !== null && (
                  <RangoMargen valores={f.valores} escala={escala} />
                )}
                {f.conPrecioDeHoy !== null && (
                  <p className="text-xs text-muted-foreground tabular-nums">
                    Con el precio de hoy: {textoMargen(f.conPrecioDeHoy)}
                  </p>
                )}
                {alquiler.alquilado && f.margen.alquiler_proporcion < 1 && (
                  <p className="text-xs text-muted-foreground">
                    {textoParteAlquiler(f.cultivo, f.nombre, f.margen.alquiler_proporcion)}
                  </p>
                )}
              </>
            ) : (
              <p className="text-muted-foreground">
                {faltaAlquiler ? 'Complete el alquiler para ver el margen.' : 'Falta el precio de la soja para calcular el alquiler.'}
              </p>
            )}
          </li>
        ))}
        {sinMargen.map((c) => (
          <li key={c.cultivo} className="flex flex-col gap-0.5 py-3 text-sm">
            <strong className="text-base font-semibold">{c.nombre}</strong>
            <p className="text-muted-foreground">Sin datos suficientes. {c.margen.motivo_sin_dato}</p>
          </li>
        ))}
      </ul>

      {ejemplo && (
        <div className="flex flex-col gap-2 text-xs text-muted-foreground">
          <p>
            {textoProcedencia(ejemplo, tipo)} Es una estimación para la zona: no incluye impuestos ni gastos de estructura.
          </p>
          {escala.min < 0 && <p>La línea vertical marca el cero: a su izquierda hay pérdida.</p>}
          {avisosComunes.map(({ aviso, nombres }) => (
            <p key={aviso}>
              {nombres.join(', ')}: {aviso.charAt(0).toLowerCase() + aviso.slice(1)}
            </p>
          ))}
          <BotonDetalle abierto={detalle} onCambiar={() => setDetalle((v) => !v)}>
            {detalle ? 'Ocultar precios y gastos' : 'Ver precios y gastos'}
          </BotonDetalle>
          <Desplegable abierto={detalle}>
            <DetalleMargen cultivos={conMargen} />
          </Desplegable>
        </div>
      )}
    </Seccion>
  )
}

function TenenciaCampo({ alquilado, onCambiar }: { alquilado: boolean; onCambiar: (alquilado: boolean) => void }) {
  const nombre = useId()
  return (
    <fieldset className="grid grid-cols-2 gap-1 rounded-md bg-muted p-1">
      <legend className="sr-only">Tipo de campo</legend>
      {[
        { valor: false, etiqueta: 'Campo propio' },
        { valor: true, etiqueta: 'Campo alquilado' },
      ].map(({ valor, etiqueta }) => (
        <label
          key={etiqueta}
          className={cn(
            'flex h-9 cursor-pointer items-center justify-center rounded-sm px-2 text-sm font-medium transition-colors pointer-coarse:h-11',
            'has-focus-visible:ring-[3px] has-focus-visible:ring-ring/50',
            alquilado === valor ? 'bg-card text-foreground shadow-sm' : 'text-muted-foreground hover:text-foreground'
          )}
        >
          <input
            type="radio"
            name={nombre}
            className="sr-only"
            checked={alquilado === valor}
            onChange={() => onCambiar(valor)}
          />
          {etiqueta}
        </label>
      ))}
    </fieldset>
  )
}

function CampoAlquiler({
  valor,
  valido,
  vacio,
  propio,
  hayReferencia,
  usdHa,
  onCambiar,
  onRestablecer,
}: {
  valor: string
  valido: boolean
  vacio: boolean
  /** Lo cargó el productor (no es la referencia). */
  propio: boolean
  hayReferencia: boolean
  usdHa: number | null
  onCambiar: (valor: string) => void
  onRestablecer: () => void
}) {
  const id = useId()
  return (
    <div className="flex flex-col gap-1.5 text-sm">
      <label htmlFor={id} className="font-medium">
        Alquiler (quintales de soja por hectárea)
      </label>
      <div className="flex flex-wrap items-center gap-3">
        <Input
          id={id}
          inputMode="decimal"
          autoComplete="off"
          className="w-24 tabular-nums"
          value={valor}
          aria-invalid={!valido && !vacio}
          aria-describedby={`${id}-ayuda`}
          onChange={(e) => onCambiar(e.target.value)}
        />
        {usdHa !== null && (
          <span className="text-muted-foreground tabular-nums">
            {formatMonto(Math.round(usdHa), 'USD')}/ha por año
          </span>
        )}
      </div>
      <div id={`${id}-ayuda`} className="flex flex-wrap items-center gap-x-3 text-xs text-muted-foreground">
        {!valido && !vacio ? (
          <p className="text-destructive">Ingrese un número entre 0 y {ALQUILER_MAXIMO_QQ}.</p>
        ) : (
          <p>{propio ? 'Alquiler ingresado por usted.' : hayReferencia ? 'Alquiler de referencia de la región.' : 'No hay una referencia para la región.'}</p>
        )}
        {propio && hayReferencia && (
          <Button type="button" variant="link" size="sm" className="h-auto px-0 text-xs pointer-coarse:min-h-11" onClick={onRestablecer}>
            Volver a la referencia
          </Button>
        )}
      </div>
    </div>
  )
}

interface Escala {
  min: number
  max: number
}

/** La misma escala para todos los cultivos, con el cero siempre a la vista. */
function calcularEscala(valores: Escenarios[]): Escala {
  const todos = valores.flatMap((v) => [v.malo ?? v.esperado, v.bueno ?? v.esperado])
  return { min: Math.min(0, ...todos), max: Math.max(1, ...todos) }
}

function RangoMargen({ valores, escala }: { valores: Escenarios; escala: Escala }) {
  const malo = valores.malo as number
  const bueno = valores.bueno as number
  const pos = (v: number) => ((v - escala.min) / (escala.max - escala.min)) * 100
  return (
    <div className="flex flex-col gap-1.5">
      <div className="relative mx-2 h-2 rounded-full bg-muted" aria-hidden="true">
        <div
          className="absolute inset-y-0 rounded-full bg-primary-lighter"
          style={{ left: `${pos(malo)}%`, width: `${pos(bueno) - pos(malo)}%` }}
        />
        <div className="absolute -inset-y-1 w-0.5 -translate-x-1/2 bg-earth-brown-dark" style={{ left: `${pos(0)}%` }} title="Cero" />
        <div
          className="absolute top-1/2 size-3.5 -translate-x-1/2 -translate-y-1/2 rounded-full border-[3px] border-card bg-primary-dark shadow-sm"
          style={{ left: `${pos(valores.esperado)}%` }}
        />
      </div>
      <div className="flex justify-between gap-3 text-xs text-muted-foreground tabular-nums">
        <span>
          Año malo: <strong className="text-foreground">{formatUsd(malo)}</strong>
        </span>
        <span className="text-right">
          Año bueno: <strong className="text-foreground">{formatUsd(bueno)}</strong>
        </span>
      </div>
    </div>
  )
}

function DetalleMargen({ cultivos }: { cultivos: CultivoConMargen[] }) {
  return (
    <div className="flex flex-col gap-4 pt-1">
      {cultivos.map(({ cultivo, nombre, margen }) => {
        const filas: [string, string][] = []
        if (margen.a_cosecha) filas.push(['Precio a cosecha', textoPrecio(margen.a_cosecha.precio)])
        if (margen.hoy) filas.push(['Precio de hoy', textoPrecio(margen.hoy.precio)])
        if (margen.comercializacion_usd_t != null) {
          filas.push(['Cosecha, flete y venta', `${formatMonto(margen.comercializacion_usd_t, 'USD')}/t`])
        }
        if (margen.gastos_directos_usd_ha != null) {
          filas.push(['Labores e insumos', `${formatMonto(margen.gastos_directos_usd_ha, 'USD')}/ha`])
        }
        return (
          <table key={cultivo} className="w-full text-xs tabular-nums">
            <caption className="pb-1 text-left font-semibold text-foreground">{nombre}</caption>
            <tbody className="divide-y">
              {filas.map(([k, v]) => (
                <tr key={k}>
                  <th scope="row" className="py-1.5 pr-3 text-left font-normal text-muted-foreground">{k}</th>
                  <td className="py-1.5 text-right font-medium text-foreground">{v}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )
      })}
    </div>
  )
}
