/**
 * Campo propio o alquilado, y lo que paga el productor, por lote.
 *
 * Se guarda solo en el navegador. Si `localStorage` no está disponible, la elección dura lo que dure
 * la vista.
 */

const PREFIJO = 'ereia.alquiler.v1:'

export interface AlquilerLote {
  alquilado: boolean
  /** Quintales de soja por hectárea que cargó el productor; `null` = la referencia de la región. */
  quintales: number | null
}

const CAMPO_PROPIO: AlquilerLote = { alquilado: false, quintales: null }

export function leerAlquiler(lote: string): AlquilerLote {
  try {
    const valor = JSON.parse(window.localStorage.getItem(PREFIJO + lote) ?? 'null') as Partial<AlquilerLote> | null
    if (!valor) return CAMPO_PROPIO
    return {
      alquilado: valor.alquilado === true,
      quintales: typeof valor.quintales === 'number' ? valor.quintales : null,
    }
  } catch {
    return CAMPO_PROPIO
  }
}

export function guardarAlquiler(lote: string, alquiler: AlquilerLote): void {
  try {
    window.localStorage.setItem(PREFIJO + lote, JSON.stringify(alquiler))
  } catch {
    // Cuota llena o almacenamiento bloqueado: se sigue sin guardar.
  }
}
