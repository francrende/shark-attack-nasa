import { CircleCheck, CircleDashed, CloudRain, FlaskConical, Sprout, type LucideIcon } from 'lucide-react'
import { Aviso } from '@/components/Aviso'
import { Seccion } from '@/components/Seccion'
import { Button } from '@/components/ui/button'
import { Card } from '@/components/ui/card'
import type { FichaLoteResponse, ItemCarga } from '../types/api'
import { formatHumanDate, formatMm, formatNumero, formatSaldoKgHa } from '../utils/formatters'
import { nombreCultivo } from './campanas'

export type CodigoCarga = ItemCarga['codigo']

interface Props {
  ficha: FichaLoteResponse
  /** Lleva a donde se carga ese dato, con el formulario abierto si lo hay. */
  onCargar: (codigo: CodigoCarga) => void
}

export function PestanaResumen({ ficha, onCargar }: Props) {
  const enCurso = ficha.campana_en_curso
  const analisis = ficha.suelo.ultimo_analisis
  const { lluvias, balance_nutrientes: balance, carga = [] } = ficha
  const pendientes = carga.filter((i) => !i.completo)
  const faltaRinde = pendientes.some((i) => i.codigo === 'rindes')

  return (
    <>
      <section aria-labelledby="ultimos-datos" className="flex flex-col gap-3">
        <div>
          <h3 id="ultimos-datos" className="text-lg text-primary-dark">
            Últimos datos
          </h3>
          <p className="text-sm text-muted-foreground">
            {enCurso ? (
              <>
                En curso: <strong className="text-foreground">{nombreCultivo(enCurso.cultivo)}</strong>, sembrado el{' '}
                {formatHumanDate(enCurso.fecha_inicio)}
                {enCurso.cultivar ? ` (${enCurso.cultivar})` : ''}.
              </>
            ) : (
              'No hay una campaña en curso en este lote.'
            )}
          </p>
        </div>
        <div className="grid gap-3 md:grid-cols-3">
          <Kpi
            Icono={CloudRain}
            etiqueta="Lluvia medida en el lote, últimos 30 días"
            valor={lluvias.mm_ultimos_30_dias !== null ? formatMm(lluvias.mm_ultimos_30_dias) : null}
            vacio={
              lluvias.fecha_ultimo_registro
                ? `Último registro: ${formatHumanDate(lluvias.fecha_ultimo_registro)}`
                : 'Sin registros'
            }
            accion={{ texto: 'Cargar lluvias', onClick: () => onCargar('lluvias') }}
          />
          <Kpi
            Icono={FlaskConical}
            etiqueta="Último análisis de suelo"
            valor={analisis ? formatHumanDate(analisis.fecha) : null}
            lectura={
              analisis && analisis.p_ppm !== null && analisis.p_ppm !== undefined
                ? `Fósforo ${formatNumero(analisis.p_ppm)} ppm`
                : undefined
            }
            vacio="Sin análisis"
            accion={{ texto: 'Cargar análisis', onClick: () => onCargar('analisis_suelo') }}
          />
          <Kpi
            Icono={Sprout}
            etiqueta="Saldo de nitrógeno"
            valor={balance.campanas.length ? formatSaldoKgHa(balance.acumulado.n_balance) : null}
            lectura="Últimas campañas cosechadas"
            vacio="Se calcula con el rinde de una cosecha"
            accion={
              faltaRinde
                ? { texto: 'Cargar rinde', onClick: () => onCargar('rindes') }
                : { texto: 'Ver campañas', onClick: () => onCargar('campanas') }
            }
          />
        </div>
      </section>

      <Seccion
        titulo="Qué conviene cargar"
        descripcion={(ficha.carga ? pendientes : ficha.datos_faltantes).length === 0 ? 'El lote tiene cargados todos los datos básicos.' : undefined}
        accion={
          ficha.carga && (
            <span className="text-sm text-muted-foreground tabular-nums">
              {carga.length - pendientes.length} de {carga.length} cargados
            </span>
          )
        }
      >
        {!ficha.carga && ficha.datos_faltantes.length > 0 && (
          <ul className="list-disc pl-5 text-sm">
            {ficha.datos_faltantes.map((d) => (
              <li key={d}>{d}</li>
            ))}
          </ul>
        )}
        <ul className="-my-2 divide-y divide-border empty:hidden">
          {[...pendientes, ...carga.filter((i) => i.completo)].map((item) => (
            <li key={item.codigo} className="flex items-center gap-3 py-3">
              {item.completo ? (
                <CircleCheck size={20} className="shrink-0 text-risk-low" aria-hidden="true" />
              ) : (
                <CircleDashed size={20} className="shrink-0 text-muted-foreground" aria-hidden="true" />
              )}
              <div className="min-w-0 flex-1 text-sm">
                <p className="font-medium">{item.titulo}</p>
                <p className="text-muted-foreground">{item.completo ? 'Cargado' : item.detalle}</p>
              </div>
              {!item.completo && (
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => onCargar(item.codigo)}
                  aria-label={`Cargar: ${item.titulo}`}
                >
                  Cargar
                </Button>
              )}
            </li>
          ))}
        </ul>
        {ficha.advertencias.map((a) => (
          <Aviso key={a}>{a}</Aviso>
        ))}
      </Seccion>
    </>
  )
}

function Kpi({
  Icono,
  etiqueta,
  valor,
  lectura,
  vacio,
  accion,
}: {
  Icono: LucideIcon
  etiqueta: string
  /** null = no hay dato: se muestra `vacio` y el botón para cargarlo. */
  valor: string | null
  lectura?: string
  vacio: string
  accion: { texto: string; onClick: () => void }
}) {
  return (
    <Card className="gap-2 p-4">
      <p className="flex items-center gap-2 text-sm text-muted-foreground">
        <Icono size={16} className="shrink-0 text-earth-brown" aria-hidden="true" />
        {etiqueta}
      </p>
      {valor !== null ? (
        <>
          <p className="text-2xl font-semibold tabular-nums">{valor}</p>
          {lectura && <p className="text-xs text-muted-foreground">{lectura}</p>}
        </>
      ) : (
        <>
          <p className="text-sm font-medium">{vacio}</p>
          <Button
            type="button"
            variant="link"
            size="sm"
            className="mt-auto justify-start self-start px-0 text-terracotta underline"
            onClick={accion.onClick}
          >
            {accion.texto}
          </Button>
        </>
      )}
    </Card>
  )
}
