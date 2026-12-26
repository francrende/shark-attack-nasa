import { useCallback, useEffect, useState } from 'react'
import type { EstadoDatos } from '@/components/AvisoEstadoDatos'
import { SimulacionError, fetchHistorial } from '../services/apiClient'
import type { HistorialResponse, UserField } from '../types/api'

function avisoDe(err: unknown): EstadoDatos {
  if (err instanceof SimulacionError && err.tipo === 'servicio_externo') {
    return { tipo: 'servicio_externo', fuente: err.fuente }
  }
  if (err instanceof SimulacionError && err.tipo === 'invalido') return { tipo: 'invalido', mensaje: err.message }
  return { tipo: 'sin_conexion' }
}

/** Historia satelital y de la zona del lote. Se pide al montar la pestaña que la usa. */
export function useHistorial(token: string, lote: UserField) {
  const { id, lat, lon } = lote
  const [historial, setHistorial] = useState<HistorialResponse | null>(null)
  const [aviso, setAviso] = useState<EstadoDatos | null>(null)
  const [intento, setIntento] = useState(0)

  useEffect(() => {
    const controller = new AbortController()
    fetchHistorial({ lat, lon }, { fieldId: id, token, signal: controller.signal })
      .then((res) => {
        if (!controller.signal.aborted) setHistorial(res)
      })
      .catch((err: unknown) => {
        if (!controller.signal.aborted) setAviso(avisoDe(err))
      })
    return () => controller.abort()
  }, [id, lat, lon, token, intento])

  const reintentar = useCallback(() => {
    setAviso(null)
    setIntento((n) => n + 1)
  }, [])

  return { historial, aviso, cargando: !historial && !aviso, reintentar }
}
