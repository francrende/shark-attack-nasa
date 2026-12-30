import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react'
import { Map as MapIcon, Sprout } from 'lucide-react'
import { motion } from 'motion/react'
import { Aviso } from '@/components/Aviso'
import { EstadoVacio } from '@/components/EstadoVacio'
import { Seccion } from '@/components/Seccion'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Skeleton } from '@/components/ui/skeleton'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import type { FichaLoteResponse, TelemetriaNasa, TelemetriaNasaInfo, UserField } from '../types/api'
import { fetchFichaLote, type RutaRegistro } from '../services/gestionClient'
import { formatHumanDate, formatIdentificador, formatMonto, formatNumero, formatQq, formatSaldoKgHa } from '../utils/formatters'
import {
  ANALISIS_SUELO,
  CATEGORIAS_GASTO,
  GASTOS,
  HUMEDAD,
  LABORES,
  LLUVIAS,
  OTROS_REGISTROS,
  etiquetaOpcion,
} from './definiciones'
import { etiquetaCampana, nombreCultivo } from './campanas'
import { CampanasLote } from './CampanasLote'
import { Metrica, Metricas } from './Metrica'
import { PestanaAgua } from './PestanaAgua'
import { PestanaHistorica } from './PestanaHistorica'
import { PestanaResumen, type CodigoCarga } from './PestanaResumen'
import { TablaDatos, type ColumnaDatos } from './TablaDatos'
import { TablaRegistros } from './TablaRegistros'

const PESTANAS = [
  { id: 'resumen', label: 'Resumen' },
  { id: 'general', label: 'Info. general' },
  { id: 'historica', label: 'Info. histórica' },
  { id: 'campanas', label: 'Campañas y labores' },
  { id: 'suelo', label: 'Suelo' },
  { id: 'agua', label: 'Humedad y lluvias' },
  { id: 'gastos', label: 'Gastos' },
  { id: 'nutrientes', label: 'Nutrientes' },
  { id: 'otros', label: 'Otros registros' },
] as const
type PestanaId = (typeof PESTANAS)[number]['id']

/** Dónde se carga cada ítem de «Qué conviene cargar» y qué formulario se abre. La superficie sale del mapa. */
const DESTINOS: Record<Exclude<CodigoCarga, 'superficie'>, { pestana: PestanaId; abrir?: RutaRegistro | 'siembra' }> = {
  analisis_suelo: { pestana: 'suelo', abrir: 'analisis-suelo' },
  campanas: { pestana: 'campanas', abrir: 'siembra' },
  rindes: { pestana: 'campanas' },
  labores: { pestana: 'campanas', abrir: 'labores' },
  lluvias: { pestana: 'agua', abrir: 'lluvias' },
  gastos: { pestana: 'gastos', abrir: 'gastos' },
}

interface Props {
  token: string
  lote: UserField
  /** Cambia cuando hay datos nuevos de una importación. */
  version: number
  botonImportar: ReactNode
  infoGeneral: ReactNode
  telemetria: TelemetriaNasa | TelemetriaNasaInfo | null
  cargandoTelemetria: boolean
  onVerEnMapa: () => void
  onCampanasCambiaron: () => void
}

export function FichaLote({
  token,
  lote,
  version,
  botonImportar,
  infoGeneral,
  telemetria,
  cargandoTelemetria,
  onVerEnMapa,
  onCampanasCambiaron,
}: Props) {
  const [ficha, setFicha] = useState<FichaLoteResponse | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [pestana, setPestana] = useState<PestanaId>('resumen')
  const [abrir, setAbrir] = useState<RutaRegistro | 'siembra' | null>(null)
  const listaPestanas = useRef<HTMLDivElement>(null)

  const cargar = useCallback(() => {
    fetchFichaLote(token, lote.id)
      .then((f) => {
        setFicha(f)
        setError(null)
      })
      .catch((err: unknown) => {
        setError(err instanceof Error ? err.message : 'No fue posible cargar los datos del lote.')
      })
  }, [token, lote.id])

  useEffect(() => {
    cargar()
  }, [cargar, version])

  // En pantallas chicas la pestaña activa puede quedar fuera de la vista.
  useEffect(() => {
    listaPestanas.current
      ?.querySelector('[data-state=active]')
      ?.scrollIntoView({ block: 'nearest', inline: 'nearest' })
  }, [pestana])

  const irACargar = (codigo: CodigoCarga) => {
    if (codigo === 'superficie') {
      onVerEnMapa()
      return
    }
    const destino = DESTINOS[codigo]
    setAbrir(destino.abrir ?? null)
    setPestana(destino.pestana)
  }

  const campanas = ficha?.campanas ?? []
  const tabla = (definicion: typeof LABORES) => (
    <TablaRegistros
      // La versión vuelve a pedir la tabla después de importar.
      key={`${definicion.ruta}-${version}`}
      definicion={definicion}
      token={token}
      fieldId={lote.id}
      campanas={campanas}
      abrirFormulario={abrir === definicion.ruta}
      onCambio={cargar}
    />
  )

  return (
    <Tabs
      value={pestana}
      onValueChange={(id) => {
        setAbrir(null)
        setPestana(id as PestanaId)
      }}
      className="mx-auto max-w-6xl gap-0 px-4 pt-5 pb-10 sm:px-8"
    >
      <header className="flex flex-wrap items-center justify-between gap-x-6 gap-y-3">
        <div className="min-w-0">
          <h2 className="text-2xl leading-tight">{lote.nombre}</h2>
          <p className="text-sm text-muted-foreground tabular-nums">
            {lote.hectareas ? `${formatNumero(lote.hectareas)} ha` : 'Superficie sin cargar'}
            {lote.departamento_nombre ? ` · ${lote.departamento_nombre}` : ''}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button type="button" variant="ghost" onClick={onVerEnMapa}>
            <MapIcon aria-hidden="true" />
            Ver en el mapa
          </Button>
          {botonImportar}
        </div>
      </header>

      <div className="-mx-4 mt-4 border-b sm:mx-0">
        <TabsList
          ref={listaPestanas}
          variant="line"
          aria-label="Secciones del lote"
          className="scroll-discreto w-full justify-start gap-0 px-4 py-0 group-data-[orientation=horizontal]/tabs:h-12 sm:px-0"
        >
          {PESTANAS.map(({ id, label }) => (
            <TabsTrigger
              key={id}
              value={id}
              className="h-full flex-none rounded-none px-3 text-muted-foreground after:bg-primary data-[state=active]:font-semibold data-[state=active]:text-primary-dark group-data-[orientation=horizontal]/tabs:after:bottom-0"
            >
              {label}
            </TabsTrigger>
          ))}
        </TabsList>
      </div>

      {/* Si falla una recarga, se sigue viendo lo último que llegó. */}
      {error && (
        <Aviso tono="error" onReintentar={cargar} className="mt-5">
          {error}
        </Aviso>
      )}

      {!ficha && !error && (
        <div className="mt-5 grid gap-3 md:grid-cols-3" aria-busy="true" aria-label="Cargando los datos del lote">
          <Skeleton className="h-28" />
          <Skeleton className="h-28" />
          <Skeleton className="h-28" />
          <Skeleton className="h-72 md:col-span-3" />
        </div>
      )}

      {ficha && (
        <TabsContent value={pestana} className="mt-5">
          <motion.div
            key={pestana}
            initial={{ opacity: 0, y: 6 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.18 }}
            className="flex flex-col gap-5"
          >
            {pestana === 'resumen' && <PestanaResumen ficha={ficha} onCargar={irACargar} />}
            {pestana === 'general' && infoGeneral}
            {pestana === 'historica' && <PestanaHistorica token={token} lote={lote} />}
            {pestana === 'campanas' && (
              <>
                <CampanasLote
                  token={token}
                  fieldId={lote.id}
                  campanas={campanas}
                  abrirSiembra={abrir === 'siembra'}
                  onCambio={() => {
                    cargar()
                    onCampanasCambiaron()
                  }}
                />
                {tabla(LABORES)}
              </>
            )}
            {pestana === 'suelo' && (
              <>
                {tabla(ANALISIS_SUELO)}
                <SueloEstimado lote={lote} />
              </>
            )}
            {pestana === 'agua' && (
              <PestanaAgua
                token={token}
                lote={lote}
                telemetria={telemetria}
                cargandoTelemetria={cargandoTelemetria}
                lluvias={ficha.lluvias}
              >
                {tabla(LLUVIAS)}
                {tabla(HUMEDAD)}
              </PestanaAgua>
            )}
            {pestana === 'gastos' && (
              <>
                <TotalesGastos ficha={ficha} />
                {tabla(GASTOS)}
              </>
            )}
            {pestana === 'nutrientes' && <PestanaNutrientes ficha={ficha} onCargar={irACargar} />}
            {pestana === 'otros' && (
              <>
                {Object.keys(ficha.registros.por_tipo).length > 0 && (
                  <ul className="flex flex-wrap gap-1.5" aria-label="Registros por tipo">
                    {Object.entries(ficha.registros.por_tipo).map(([tipo, n]) => (
                      <li key={tipo}>
                        <Badge variant="suave" className="tabular-nums">
                          {tipo} · {n}
                        </Badge>
                      </li>
                    ))}
                  </ul>
                )}
                {tabla(OTROS_REGISTROS)}
              </>
            )}
          </motion.div>
        </TabsContent>
      )}
    </Tabs>
  )
}

function SueloEstimado({ lote }: { lote: UserField }) {
  const mo = lote.materia_organica_g_kg
  return (
    <Seccion titulo="Suelo estimado del lote">
      <Metricas>
        <Metrica etiqueta="Tipo de suelo" valor={lote.textura_predominante ? formatIdentificador(lote.textura_predominante) : '—'} />
        <Metrica etiqueta="Materia orgánica" valor={mo !== null && mo !== undefined ? `${formatNumero(mo / 10)} %` : '—'} />
        <Metrica etiqueta="Acidez del suelo (pH)" valor={lote.ph !== null && lote.ph !== undefined ? formatNumero(lote.ph) : '—'} />
      </Metricas>
      <p className="text-sm text-muted-foreground">
        Es una estimación a partir de mapas de suelo, no un análisis del lote. Los análisis de laboratorio son el dato
        más confiable.
      </p>
    </Seccion>
  )
}

type Total = FichaLoteResponse['gastos']['totales'][number]
const COLUMNAS_TOTALES: ColumnaDatos<Total>[] = [
  { id: 'categoria', titulo: 'Categoría', celda: (t) => etiquetaOpcion(CATEGORIAS_GASTO, t.categoria) },
  {
    id: 'total',
    titulo: 'Total del lote',
    numerica: true,
    celda: (t) => (t.total_lote !== null ? formatMonto(t.total_lote, t.moneda) : '—'),
  },
  { id: 'por_ha', titulo: 'Por hectárea', numerica: true, celda: (t) => (t.por_ha !== null ? formatMonto(t.por_ha, t.moneda) : '—') },
]

function TotalesGastos({ ficha }: { ficha: FichaLoteResponse }) {
  const totales = ficha.gastos.totales
  if (!totales.length) return null
  const nombreCampana = (id: string | null) => {
    const c = ficha.campanas.find((x) => x.id === id)
    return c ? etiquetaCampana(c) : 'Sin campaña asignada'
  }
  const grupos = [...new Set(totales.map((t) => t.campaign_id))]
  return (
    <Seccion titulo="Totales por campaña" descripcion="Pesos y dólares se muestran por separado, sin convertir.">
      {grupos.map((grupo) => (
        <div key={grupo ?? 'sin'}>
          <h4 className="font-sans text-sm font-semibold tracking-normal text-foreground">{nombreCampana(grupo)}</h4>
          <TablaDatos
            etiqueta={`Gastos de ${nombreCampana(grupo)}`}
            columnas={COLUMNAS_TOTALES}
            filas={totales.filter((t) => t.campaign_id === grupo)}
            idDe={(t) => `${t.moneda}-${t.categoria}`}
          />
        </div>
      ))}
      {ficha.advertencias.map((a) => (
        <Aviso key={a}>{a}</Aviso>
      ))}
    </Seccion>
  )
}

type Balance = FichaLoteResponse['balance_nutrientes']['campanas'][number]
const COLUMNAS_BALANCE: ColumnaDatos<Balance>[] = [
  {
    id: 'campana',
    titulo: 'Campaña',
    orden: (c) => c.fecha_inicio,
    celda: (c) => (
      <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
        {nombreCultivo(c.cultivo)} · {formatHumanDate(c.fecha_inicio)}
        {!c.fertilizacion_cargada && <Badge variant="suave">Sin fertilización cargada</Badge>}
      </span>
    ),
  },
  { id: 'rinde', titulo: 'Rinde', numerica: true, orden: (c) => c.rinde_kg_ha, celda: (c) => (c.rinde_kg_ha !== null ? formatQq(c.rinde_kg_ha) : '—') },
  { id: 'n', titulo: 'Nitrógeno', numerica: true, orden: (c) => c.n_balance, celda: (c) => formatSaldoKgHa(c.n_balance) },
  { id: 'p', titulo: 'Fósforo', numerica: true, orden: (c) => c.p_balance, celda: (c) => formatSaldoKgHa(c.p_balance) },
]

function PestanaNutrientes({ ficha, onCargar }: { ficha: FichaLoteResponse; onCargar: (codigo: CodigoCarga) => void }) {
  const b = ficha.balance_nutrientes
  const hayCampanas = b.campanas.length > 0
  return (
    <>
      <Seccion titulo="Balance de nitrógeno y fósforo">
        {hayCampanas ? (
          <>
            <p className="text-sm">{b.explicacion}</p>
            <Metricas>
              <Metrica etiqueta="Saldo de nitrógeno" valor={formatSaldoKgHa(b.acumulado.n_balance)} />
              <Metrica etiqueta="Saldo de fósforo" valor={formatSaldoKgHa(b.acumulado.p_balance)} />
              <Metrica
                etiqueta="Se llevaron las cosechas"
                valor={`${formatNumero(Math.round(b.acumulado.n_exportado))} kg/ha`}
                lectura="de nitrógeno"
              />
            </Metricas>
          </>
        ) : (
          <EstadoVacio
            Icono={Sprout}
            accion={
              <Button type="button" variant="secondary" size="sm" onClick={() => onCargar('rindes')}>
                Ir a campañas
              </Button>
            }
          >
            {b.explicacion}
          </EstadoVacio>
        )}
        {b.advertencias.map((a) => (
          <Aviso key={a}>{a}</Aviso>
        ))}
      </Seccion>

      {hayCampanas && (
        <Seccion titulo="Por campaña">
          <TablaDatos etiqueta="Balance por campaña" columnas={COLUMNAS_BALANCE} filas={b.campanas} idDe={(c) => c.campaign_id} />
        </Seccion>
      )}

      {(b.campanas_excluidas.length > 0 || b.fuentes.length > 0) && (
        <details className="text-sm">
          <summary className="cursor-pointer font-medium text-earth-brown-dark">Ver detalle</summary>
          <div className="mt-3 flex flex-col gap-4">
            {b.campanas_excluidas.length > 0 && (
              <div>
                <p className="font-medium">Campañas que no entran al cálculo</p>
                <ul className="list-disc pl-5">
                  {b.campanas_excluidas.map((e) => (
                    <li key={e.campaign_id}>
                      {nombreCultivo(e.cultivo)}: {e.motivo}
                    </li>
                  ))}
                </ul>
              </div>
            )}
            {b.fuentes.length > 0 && (
              <div>
                <p className="font-medium">Fuentes de los valores de referencia</p>
                <ul className="list-disc pl-5 text-xs text-muted-foreground">
                  {b.fuentes.map((f) => (
                    <li key={f}>{f}</li>
                  ))}
                </ul>
              </div>
            )}
          </div>
        </details>
      )}
    </>
  )
}
