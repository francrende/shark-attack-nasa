import { useCallback, useEffect, useState, type ReactNode } from 'react'
import {
  ClipboardList,
  Coins,
  Droplets,
  FileSpreadsheet,
  FlaskConical,
  LayoutList,
  Map as MapIcon,
  NotebookPen,
  RotateCw,
  Sprout,
  Wheat,
} from 'lucide-react'
import type { FichaLoteResponse, FieldCampaign, UserField } from '../types/api'
import { fetchFichaLote } from '../services/gestionClient'
import { updateCampaign } from '../services/fieldsClient'
import {
  formatHumanDate,
  formatMm,
  formatMonto,
  formatNumero,
  formatQq,
  formatSaldoKgHa,
} from '../utils/formatters'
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
import { LluviasPorMes } from './LluviasPorMes'
import { TablaRegistros } from './TablaRegistros'

type PestanaId = 'resumen' | 'campanas' | 'suelo' | 'agua' | 'gastos' | 'nutrientes' | 'otros'

const PESTANAS: ReadonlyArray<{ id: PestanaId; label: string; Icono: typeof Sprout }> = [
  { id: 'resumen', label: 'Resumen', Icono: LayoutList },
  { id: 'campanas', label: 'Campañas y labores', Icono: Wheat },
  { id: 'suelo', label: 'Suelo', Icono: FlaskConical },
  { id: 'agua', label: 'Humedad y lluvias', Icono: Droplets },
  { id: 'gastos', label: 'Gastos', Icono: Coins },
  { id: 'nutrientes', label: 'Nutrientes', Icono: Sprout },
  { id: 'otros', label: 'Otros registros', Icono: NotebookPen },
]

interface Props {
  token: string
  lote: UserField
  onVerEnMapa: () => void
  onImportar: () => void
}

function Metrica({ etiqueta, valor, lectura }: { etiqueta: string; valor: string; lectura?: string }) {
  return (
    <div className="gestion-metrica">
      <span className="gestion-metrica-etiqueta">{etiqueta}</span>
      <span className="gestion-metrica-valor">{valor}</span>
      {lectura && <span className="gestion-metrica-lectura">{lectura}</span>}
    </div>
  )
}

function Tarjeta({ titulo, children }: { titulo: string; children: ReactNode }) {
  return (
    <section className="gestion-tarjeta" aria-label={titulo}>
      <h3>{titulo}</h3>
      {children}
    </section>
  )
}

export function FichaLote({ token, lote, onVerEnMapa, onImportar }: Props) {
  const [ficha, setFicha] = useState<FichaLoteResponse | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [pestana, setPestana] = useState<PestanaId>('resumen')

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
  }, [cargar])

  const campanas = ficha?.campanas ?? []
  const propsTabla = { token, fieldId: lote.id, campanas, onCambio: cargar }

  return (
    <div className="ficha-lote">
      <header className="ficha-lote-encabezado">
        <div>
          <h2 className="section-title">{lote.nombre}</h2>
          <p className="ficha-lote-sub">
            {lote.hectareas ? `${formatNumero(lote.hectareas)} ha` : 'Superficie sin cargar'}
            {lote.departamento_nombre ? ` · ${lote.departamento_nombre}` : ''}
          </p>
        </div>
        <div className="ficha-lote-acciones">
          <button type="button" className="gestion-btn-secundario" onClick={onImportar}>
            <FileSpreadsheet size={15} aria-hidden="true" />
            <span>Importar planilla</span>
          </button>
          <button type="button" className="gestion-btn-secundario" onClick={onVerEnMapa}>
            <MapIcon size={15} aria-hidden="true" />
            <span>Ver en el mapa</span>
          </button>
        </div>
      </header>

      <nav className="gestion-tabs" aria-label="Secciones del lote">
        {PESTANAS.map(({ id, label, Icono }) => (
          <button
            key={id}
            type="button"
            className={`gestion-tab-btn ${pestana === id ? 'active' : ''}`}
            aria-current={pestana === id ? 'page' : undefined}
            onClick={() => setPestana(id)}
          >
            <Icono size={14} aria-hidden="true" />
            <span>{label}</span>
          </button>
        ))}
      </nav>

      <div className="ficha-lote-cuerpo">
        {error && (
          <div className="gestion-error-bloque" role="alert">
            <span>{error}</span>
            <button type="button" className="gestion-btn-secundario" onClick={cargar}>
              <RotateCw size={14} aria-hidden="true" />
              <span>Reintentar</span>
            </button>
          </div>
        )}

        {!ficha && !error && (
          <div className="gestion-skeleton gestion-skeleton-alto" aria-hidden="true">
            <span />
            <span />
            <span />
          </div>
        )}

        {ficha && pestana === 'resumen' && <PestanaResumen ficha={ficha} />}
        {ficha && pestana === 'campanas' && (
          <>
            <ListaCampanas token={token} fieldId={lote.id} campanas={campanas} onCambio={cargar} />
            <TablaRegistros definicion={LABORES} {...propsTabla} />
          </>
        )}
        {ficha && pestana === 'suelo' && (
          <>
            <SueloEstimado lote={lote} />
            <TablaRegistros definicion={ANALISIS_SUELO} {...propsTabla} />
          </>
        )}
        {ficha && pestana === 'agua' && (
          <>
            <Tarjeta titulo="Lluvia registrada">
              <div className="gestion-metricas">
                <Metrica
                  etiqueta="Últimos 30 días"
                  valor={ficha.lluvias.mm_ultimos_30_dias !== null ? formatMm(ficha.lluvias.mm_ultimos_30_dias) : 'Sin registros'}
                />
                <Metrica
                  etiqueta="Campaña en curso"
                  valor={ficha.lluvias.mm_campana_en_curso !== null ? formatMm(ficha.lluvias.mm_campana_en_curso) : 'Sin registros'}
                />
                <Metrica
                  etiqueta="Último registro"
                  valor={ficha.lluvias.fecha_ultimo_registro ? formatHumanDate(ficha.lluvias.fecha_ultimo_registro) : '—'}
                />
              </div>
              <LluviasPorMes porMes={ficha.lluvias.por_mes} />
            </Tarjeta>
            <TablaRegistros definicion={LLUVIAS} {...propsTabla} />
            <TablaRegistros definicion={HUMEDAD} {...propsTabla} />
          </>
        )}
        {ficha && pestana === 'gastos' && (
          <>
            <TotalesGastos ficha={ficha} />
            <TablaRegistros definicion={GASTOS} {...propsTabla} />
          </>
        )}
        {ficha && pestana === 'nutrientes' && <PestanaNutrientes ficha={ficha} />}
        {ficha && pestana === 'otros' && (
          <>
            {Object.keys(ficha.registros.por_tipo).length > 0 && (
              <ul className="gestion-chips" aria-label="Registros por tipo">
                {Object.entries(ficha.registros.por_tipo).map(([tipo, n]) => (
                  <li key={tipo}>
                    {tipo} · {n}
                  </li>
                ))}
              </ul>
            )}
            <TablaRegistros definicion={OTROS_REGISTROS} {...propsTabla} />
          </>
        )}
      </div>
    </div>
  )
}

function PestanaResumen({ ficha }: { ficha: FichaLoteResponse }) {
  const enCurso = ficha.campana_en_curso
  const analisis = ficha.suelo.ultimo_analisis
  return (
    <>
      <Tarjeta titulo="Campaña en curso">
        {enCurso ? (
          <p className="gestion-texto">
            <strong>{nombreCultivo(enCurso.cultivo)}</strong>, sembrado el {formatHumanDate(enCurso.fecha_inicio)}
            {enCurso.cultivar ? ` (${enCurso.cultivar})` : ''}.
          </p>
        ) : (
          <p className="gestion-texto">No hay una campaña en curso en este lote.</p>
        )}
      </Tarjeta>
      <Tarjeta titulo="Últimos datos">
        <div className="gestion-metricas">
          <Metrica
            etiqueta="Lluvia de los últimos 30 días"
            valor={ficha.lluvias.mm_ultimos_30_dias !== null ? formatMm(ficha.lluvias.mm_ultimos_30_dias) : 'Sin registros'}
          />
          <Metrica
            etiqueta="Último análisis de suelo"
            valor={analisis ? formatHumanDate(analisis.fecha) : 'Sin análisis'}
            lectura={
              analisis && analisis.p_ppm !== null && analisis.p_ppm !== undefined
                ? `Fósforo ${formatNumero(analisis.p_ppm)} ppm`
                : undefined
            }
          />
          <Metrica
            etiqueta="Saldo de nitrógeno"
            valor={ficha.balance_nutrientes.campanas.length ? formatSaldoKgHa(ficha.balance_nutrientes.acumulado.n_balance) : 'Sin calcular'}
            lectura={ficha.balance_nutrientes.campanas.length ? 'Últimas campañas cosechadas' : undefined}
          />
        </div>
      </Tarjeta>
      <Tarjeta titulo="Qué conviene cargar">
        {ficha.datos_faltantes.length ? (
          <ul className="gestion-lista">
            {ficha.datos_faltantes.map((f) => (
              <li key={f}>{f}</li>
            ))}
          </ul>
        ) : (
          <p className="gestion-texto">El lote tiene cargados todos los datos básicos.</p>
        )}
        {ficha.advertencias.map((a) => (
          <p key={a} className="gestion-aviso">
            {a}
          </p>
        ))}
      </Tarjeta>
    </>
  )
}

function ListaCampanas({
  token,
  fieldId,
  campanas,
  onCambio,
}: {
  token: string
  fieldId: string
  campanas: FieldCampaign[]
  onCambio: () => void
}) {
  const [editando, setEditando] = useState<string | null>(null)
  const [cultivar, setCultivar] = useState('')
  const [error, setError] = useState<string | null>(null)

  const guardar = async (campana: FieldCampaign) => {
    try {
      await updateCampaign(token, fieldId, campana.id, { cultivar: cultivar.trim() || null })
      setEditando(null)
      setError(null)
      onCambio()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No fue posible guardar el cultivar.')
    }
  }

  return (
    <section className="gestion-seccion" aria-label="Campañas">
      <div className="gestion-seccion-encabezado">
        <h3>Campañas</h3>
      </div>
      {campanas.length === 0 ? (
        <p className="gestion-vacio">
          No hay campañas cargadas. Registre la siembra desde la pestaña Planificación de campaña del mapa.
        </p>
      ) : (
        <ul className="gestion-campanas">
          {campanas.map((c) => (
            <li key={c.id} className="gestion-campana">
              <div className="gestion-campana-titulo">
                <ClipboardList size={15} aria-hidden="true" />
                <strong>{etiquetaCampana(c)}</strong>
              </div>
              <p className="gestion-campana-detalle">
                {c.fecha_fin ? `Cosecha ${formatHumanDate(c.fecha_fin)}` : 'En curso'}
                {c.rinde_kg_ha !== null ? ` · ${formatQq(c.rinde_kg_ha)}` : c.fecha_fin ? ' · Sin rinde cargado' : ''}
              </p>
              {editando === c.id ? (
                <div className="gestion-cultivar-edicion">
                  <label htmlFor={`cultivar-${c.id}`}>Cultivar o híbrido</label>
                  <input id={`cultivar-${c.id}`} value={cultivar} onChange={(e) => setCultivar(e.target.value)} />
                  <button type="button" className="gestion-btn-primario" onClick={() => guardar(c)}>
                    Guardar
                  </button>
                  <button type="button" className="gestion-btn-secundario" onClick={() => setEditando(null)}>
                    Cancelar
                  </button>
                </div>
              ) : (
                <button
                  type="button"
                  className="gestion-btn-enlace"
                  onClick={() => {
                    setCultivar(c.cultivar ?? '')
                    setEditando(c.id)
                  }}
                >
                  {c.cultivar ? `Cultivar: ${c.cultivar} · Editar` : 'Cargar cultivar o híbrido'}
                </button>
              )}
            </li>
          ))}
        </ul>
      )}
      {error && (
        <p className="gestion-error" role="alert">
          {error}
        </p>
      )}
    </section>
  )
}

function SueloEstimado({ lote }: { lote: UserField }) {
  const mo = lote.materia_organica_g_kg
  return (
    <Tarjeta titulo="Suelo estimado del lote">
      <div className="gestion-metricas">
        <Metrica etiqueta="Tipo de suelo" valor={lote.textura_predominante ?? '—'} />
        <Metrica etiqueta="Materia orgánica" valor={mo !== null && mo !== undefined ? `${formatNumero(mo / 10)} %` : '—'} />
        <Metrica etiqueta="Acidez del suelo (pH)" valor={lote.ph !== null && lote.ph !== undefined ? formatNumero(lote.ph) : '—'} />
      </div>
      <p className="gestion-nota">
        Es una estimación a partir de mapas de suelo, no un análisis del lote. Los análisis de laboratorio que cargue
        abajo son el dato más confiable.
      </p>
    </Tarjeta>
  )
}

function TotalesGastos({ ficha }: { ficha: FichaLoteResponse }) {
  const totales = ficha.gastos.totales
  if (!totales.length) return null
  const nombreCampana = (id: string | null) => {
    const c = ficha.campanas.find((x) => x.id === id)
    return c ? etiquetaCampana(c) : 'Sin campaña asignada'
  }
  const grupos = [...new Set(totales.map((t) => t.campaign_id))]
  return (
    <Tarjeta titulo="Totales por campaña">
      {grupos.map((grupo) => (
        <div key={grupo ?? 'sin'} className="gestion-tabla-wrap">
          <p className="gestion-subtitulo">{nombreCampana(grupo)}</p>
          <table className="gestion-tabla">
            <thead>
              <tr>
                <th scope="col">Categoría</th>
                <th scope="col">Total del lote</th>
                <th scope="col">Por hectárea</th>
              </tr>
            </thead>
            <tbody>
              {totales
                .filter((t) => t.campaign_id === grupo)
                .map((t) => (
                  <tr key={`${t.moneda}-${t.categoria}`}>
                    <td>{etiquetaOpcion(CATEGORIAS_GASTO, t.categoria)}</td>
                    <td className="numero">{t.total_lote !== null ? formatMonto(t.total_lote, t.moneda) : '—'}</td>
                    <td className="numero">{t.por_ha !== null ? formatMonto(t.por_ha, t.moneda) : '—'}</td>
                  </tr>
                ))}
            </tbody>
          </table>
        </div>
      ))}
      <p className="gestion-nota">Pesos y dólares se muestran por separado, sin convertir.</p>
      {ficha.advertencias.map((a) => (
        <p key={a} className="gestion-aviso">
          {a}
        </p>
      ))}
    </Tarjeta>
  )
}

function PestanaNutrientes({ ficha }: { ficha: FichaLoteResponse }) {
  const b = ficha.balance_nutrientes
  return (
    <>
      <Tarjeta titulo="Balance de nitrógeno y fósforo">
        <p className="gestion-texto" aria-live="polite">
          {b.explicacion}
        </p>
        {b.campanas.length > 0 && (
          <div className="gestion-metricas">
            <Metrica etiqueta="Saldo de nitrógeno" valor={formatSaldoKgHa(b.acumulado.n_balance)} />
            <Metrica etiqueta="Saldo de fósforo" valor={formatSaldoKgHa(b.acumulado.p_balance)} />
            <Metrica
              etiqueta="Se llevaron las cosechas"
              valor={`${formatNumero(Math.round(b.acumulado.n_exportado))} kg/ha`}
              lectura="de nitrógeno"
            />
          </div>
        )}
        {b.advertencias.map((a) => (
          <p key={a} className="gestion-aviso">
            {a}
          </p>
        ))}
      </Tarjeta>

      {b.campanas.length > 0 && (
        <Tarjeta titulo="Por campaña">
          <div className="gestion-tabla-wrap">
            <table className="gestion-tabla">
              <thead>
                <tr>
                  <th scope="col">Campaña</th>
                  <th scope="col">Rinde</th>
                  <th scope="col">Nitrógeno</th>
                  <th scope="col">Fósforo</th>
                </tr>
              </thead>
              <tbody>
                {b.campanas.map((c) => (
                  <tr key={c.campaign_id}>
                    <td>
                      {nombreCultivo(c.cultivo)} · {formatHumanDate(c.fecha_inicio)}
                      {!c.fertilizacion_cargada && <span className="gestion-etiqueta-suave">Sin fertilización cargada</span>}
                    </td>
                    <td className="numero">{c.rinde_kg_ha !== null ? formatQq(c.rinde_kg_ha) : '—'}</td>
                    <td className="numero">{formatSaldoKgHa(c.n_balance)}</td>
                    <td className="numero">{formatSaldoKgHa(c.p_balance)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Tarjeta>
      )}

      {(b.campanas_excluidas.length > 0 || b.fuentes.length > 0) && (
        <details className="gestion-detalle">
          <summary>Ver detalle</summary>
          {b.campanas_excluidas.length > 0 && (
            <>
              <p className="gestion-subtitulo">Campañas que no entran al cálculo</p>
              <ul className="gestion-lista">
                {b.campanas_excluidas.map((e) => (
                  <li key={e.campaign_id}>
                    {nombreCultivo(e.cultivo)}: {e.motivo}
                  </li>
                ))}
              </ul>
            </>
          )}
          {b.fuentes.length > 0 && (
            <>
              <p className="gestion-subtitulo">Fuentes de los valores de referencia</p>
              <ul className="gestion-lista gestion-fuentes">
                {b.fuentes.map((f) => (
                  <li key={f}>{f}</li>
                ))}
              </ul>
            </>
          )}
        </details>
      )}
    </>
  )
}
