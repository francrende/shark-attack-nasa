import { formatMesAnio, formatMm } from '../utils/formatters'

interface Props {
  porMes: { mes: string; mm: number }[]
}

/**
 * Barras de lluvia registrada por mes. Una sola serie (agua = azul), sin leyenda; el valor
 * de cada mes aparece al pasar el mouse o enfocar la barra, y solo el máximo lleva etiqueta.
 * Los meses sin registros no se dibujan como 0: no es lo mismo no medir que no llover.
 */
export function LluviasPorMes({ porMes }: Props) {
  if (porMes.length === 0) return null
  const maximo = Math.max(...porMes.map((m) => m.mm), 1)
  const mesMaximo = porMes.reduce((a, b) => (b.mm > a.mm ? b : a)).mes

  return (
    <figure className="lluvias-mes" aria-label="Lluvia registrada por mes">
      <div className="lluvias-mes-plot">
        {porMes.map(({ mes, mm }) => {
          const texto = `${formatMesAnio(mes)}: ${formatMm(mm)}`
          return (
            <div key={mes} className="lluvias-mes-col">
              <div className="lluvias-mes-area">
                {mes === mesMaximo && <span className="lluvias-mes-etiqueta">{formatMm(mm)}</span>}
                <div
                  className="lluvias-mes-barra"
                  style={{ height: `${Math.max((mm / maximo) * 100, 2)}%` }}
                  tabIndex={0}
                  role="img"
                  aria-label={texto}
                >
                  <span className="lluvias-mes-tooltip" role="tooltip">
                    {texto}
                  </span>
                </div>
              </div>
              <span className="lluvias-mes-x">{formatMesAnio(mes).split(' ')[0]}</span>
            </div>
          )
        })}
      </div>
      <figcaption className="lluvias-mes-nota">
        Solo los meses con lluvias cargadas. El detalle está en la tabla de abajo.
      </figcaption>
    </figure>
  )
}
