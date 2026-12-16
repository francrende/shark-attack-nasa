import type { FichaLoteResponse } from '../types/api'
import { requestBackendJson } from './authClient'

/**
 * Cliente del módulo de gestión: ficha del lote y CRUD de labores y registros.
 * Las rutas de registro son las de backend/routers/registros.py y labores.py.
 */
export type RutaRegistro =
  | 'labores'
  | 'analisis-suelo'
  | 'humedad'
  | 'lluvias'
  | 'gastos'
  | 'registros'

/** Un registro tal como lo devuelve el backend (cada tipo tiene su forma en types/api.ts). */
export type RegistroGuardado = Record<string, unknown> & { id: string; fecha: string }

function autorizado(token: string): HeadersInit {
  return { Authorization: `Bearer ${token}` }
}

export async function fetchFichaLote(token: string, fieldId: string): Promise<FichaLoteResponse> {
  return requestBackendJson<FichaLoteResponse>(
    `/api/v1/fields/${fieldId}/ficha`,
    { method: 'GET', headers: autorizado(token) },
    'No fue posible cargar los datos del lote.'
  )
}

export async function listarRegistros(
  token: string,
  fieldId: string,
  ruta: RutaRegistro
): Promise<RegistroGuardado[]> {
  return requestBackendJson<RegistroGuardado[]>(
    `/api/v1/fields/${fieldId}/${ruta}`,
    { method: 'GET', headers: autorizado(token) },
    'No fue posible cargar los registros.'
  )
}

export async function crearRegistro(
  token: string,
  fieldId: string,
  ruta: RutaRegistro,
  datos: Record<string, unknown>
): Promise<RegistroGuardado> {
  return requestBackendJson<RegistroGuardado>(
    `/api/v1/fields/${fieldId}/${ruta}`,
    { method: 'POST', headers: autorizado(token), body: JSON.stringify(datos) },
    'No fue posible guardar el dato.'
  )
}

export async function editarRegistro(
  token: string,
  fieldId: string,
  ruta: RutaRegistro,
  registroId: string,
  datos: Record<string, unknown>
): Promise<RegistroGuardado> {
  return requestBackendJson<RegistroGuardado>(
    `/api/v1/fields/${fieldId}/${ruta}/${registroId}`,
    { method: 'PATCH', headers: autorizado(token), body: JSON.stringify(datos) },
    'No fue posible guardar los cambios.'
  )
}

export async function borrarRegistro(
  token: string,
  fieldId: string,
  ruta: RutaRegistro,
  registroId: string
): Promise<void> {
  await requestBackendJson<null>(
    `/api/v1/fields/${fieldId}/${ruta}/${registroId}`,
    { method: 'DELETE', headers: autorizado(token) },
    'No fue posible borrar el dato.'
  )
}
