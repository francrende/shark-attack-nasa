import { useState } from 'react'
import { FileSpreadsheet, MapPin } from 'lucide-react'
import type { UserField } from '../types/api'
import { formatNumero } from '../utils/formatters'
import { FichaLote } from './FichaLote'
import { ImportarPlanilla } from './importar/ImportarPlanilla'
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
  // Importar planilla: null = cerrado; si no, el lote desde el que se abrió (o null para varios lotes).
  const [importar, setImportar] = useState<{ fieldId: string | null } | null>(null)

  const seleccionar = (l: UserField) => {
    setImportar(null)
    onSeleccionarLote(l)
  }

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
                onClick={() => seleccionar(l)}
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
        {token && lotes.length > 0 && (
          <button
            type="button"
            className="gestion-btn-agregar gestion-importar-btn"
            onClick={() => setImportar({ fieldId: null })}
          >
            <FileSpreadsheet size={15} aria-hidden="true" />
            <span>Importar planilla</span>
          </button>
        )}
      </nav>

      <section className="gestion-contenido">
        {!token && (
          <p className="gestion-vacio">La sesión no está activa. Inicie sesión nuevamente para ver sus lotes.</p>
        )}
        {token && importar && (
          <ImportarPlanilla
            token={token}
            lotes={lotes}
            fieldId={importar.fieldId}
            onCerrar={() => setImportar(null)}
            onVerLote={seleccionar}
          />
        )}
        {token && !importar && !lote && lotes.length > 0 && (
          <div className="gestion-bienvenida">
            <h2 className="section-title">Gestión de lotes</h2>
            <p className="gestion-texto">
              Elija un lote para ver y cargar todos sus datos: campañas, labores, análisis de suelo, lluvias y gastos.
              Si ya los tiene en planillas, use «Importar planilla».
            </p>
          </div>
        )}
        {token && !importar && lote && (
          <FichaLote
            key={lote.id}
            token={token}
            lote={lote}
            onVerEnMapa={() => onVerEnMapa(lote)}
            onImportar={() => setImportar({ fieldId: lote.id })}
          />
        )}
      </section>
    </main>
  )
}
