import { MapPin } from 'lucide-react'
import type { UserField } from '../types/api'
import { formatNumero } from '../utils/formatters'
import { FichaLote } from './FichaLote'
import './gestion.css'

interface Props {
  token: string | null
  lotes: UserField[]
  loteId: string | null
  cargandoLotes: boolean
  onSeleccionarLote: (lote: UserField) => void
  onVerEnMapa: (lote: UserField) => void
}

/** Módulo de gestión: lista de lotes y ficha del lote elegido. Se carga aparte del mapa. */
export function GestionView({ token, lotes, loteId, cargandoLotes, onSeleccionarLote, onVerEnMapa }: Props) {
  const lote = lotes.find((l) => l.id === loteId) ?? null

  return (
    <main className="gestion-layout">
      <nav className="gestion-lotes" aria-label="Lotes">
        <p className="gestion-lotes-titulo">Sus lotes</p>
        {cargandoLotes && lotes.length === 0 && (
          <div className="gestion-skeleton" aria-hidden="true">
            <span />
            <span />
          </div>
        )}
        {!cargandoLotes && lotes.length === 0 && (
          <p className="gestion-vacio">Todavía no tiene lotes. Dibuje el primero desde el mapa con "Nuevo campo".</p>
        )}
        <ul>
          {lotes.map((l) => (
            <li key={l.id}>
              <button
                type="button"
                className={`gestion-lote-btn ${l.id === loteId ? 'active' : ''}`}
                aria-current={l.id === loteId ? 'page' : undefined}
                onClick={() => onSeleccionarLote(l)}
              >
                <MapPin size={15} aria-hidden="true" />
                <span className="gestion-lote-nombre">{l.nombre}</span>
                <span className="gestion-lote-sub">
                  {l.hectareas ? `${formatNumero(l.hectareas)} ha` : 'Sin superficie'}
                  {l.departamento_nombre ? ` · ${l.departamento_nombre}` : ''}
                </span>
              </button>
            </li>
          ))}
        </ul>
      </nav>

      <section className="gestion-contenido">
        {!token && (
          <p className="gestion-vacio">La sesión no está activa. Inicie sesión nuevamente para ver sus lotes.</p>
        )}
        {token && !lote && lotes.length > 0 && (
          <div className="gestion-bienvenida">
            <h2 className="section-title">Gestión de lotes</h2>
            <p className="gestion-texto">
              Elija un lote para ver y cargar todos sus datos: campañas, labores, análisis de suelo, lluvias y gastos.
            </p>
          </div>
        )}
        {token && lote && (
          <FichaLote key={lote.id} token={token} lote={lote} onVerEnMapa={() => onVerEnMapa(lote)} />
        )}
      </section>
    </main>
  )
}
