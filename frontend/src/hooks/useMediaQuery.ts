import { useCallback, useSyncExternalStore } from 'react'

/** Desde este ancho el panel del mapa va al costado; por debajo, en un panel deslizable. */
export const CONSULTA_ESCRITORIO = '(min-width: 1024px)'

export function useMediaQuery(consulta: string): boolean {
  const suscribir = useCallback(
    (avisar: () => void) => {
      const lista = window.matchMedia(consulta)
      lista.addEventListener('change', avisar)
      return () => lista.removeEventListener('change', avisar)
    },
    [consulta]
  )
  return useSyncExternalStore(suscribir, () => window.matchMedia(consulta).matches)
}
