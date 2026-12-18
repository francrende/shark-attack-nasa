import type {
  FichaLoteResponse,
  ImportacionResponse,
  ImportacionResumen,
  ModoImportacion,
  RevisionImportacion,
  TipoImportacion,
} from '../types/api'
import { parseErrorMessage, requestBackendJson, urlBackend } from './authClient'

/**
 * Cliente del módulo de gestión: ficha del lote, CRUD de labores y registros, e importador de planillas.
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

// --- Importador de planillas ---------------------------------------------------

const SIN_CONEXION = 'No fue posible conectar con el servidor. Verifique que el backend esté en ejecución.'

/** Sube la planilla y devuelve la vista previa. Sin lote, se reparte por la columna de lote de la planilla. */
export async function subirPlanilla(
  token: string,
  archivo: File,
  fieldId: string | null,
  opciones: { modo: ModoImportacion; tipo?: TipoImportacion }
): Promise<ImportacionResponse> {
  const form = new FormData()
  form.append('archivo', archivo)
  if (fieldId) form.append('field_id', fieldId)
  form.append('modo', opciones.modo)
  if (opciones.tipo) form.append('tipo', opciones.tipo)
  let response: Response
  try {
    // Sin Content-Type: el navegador arma el multipart con su separador.
    response = await fetch(urlBackend('/api/v1/importaciones/vista-previa'), {
      method: 'POST',
      headers: autorizado(token),
      body: form,
    })
  } catch {
    throw new Error(SIN_CONEXION)
  }
  const data = await response.json().catch(() => null)
  if (!response.ok) throw new Error(parseErrorMessage(data, 'No fue posible leer la planilla.'))
  return data as ImportacionResponse
}

export async function revisarImportacion(
  token: string,
  importacionId: string,
  revision: RevisionImportacion
): Promise<ImportacionResponse> {
  return requestBackendJson<ImportacionResponse>(
    `/api/v1/importaciones/${importacionId}/revisar`,
    { method: 'POST', headers: autorizado(token), body: JSON.stringify(revision) },
    'No fue posible aplicar el cambio.'
  )
}

export async function confirmarImportacion(token: string, importacionId: string): Promise<ImportacionResponse> {
  return requestBackendJson<ImportacionResponse>(
    `/api/v1/importaciones/${importacionId}/confirmar`,
    { method: 'POST', headers: autorizado(token) },
    'No fue posible guardar la planilla.'
  )
}

/** Deshace una importación confirmada (borra lo que guardó) o descarta una vista previa. */
export async function deshacerImportacion(token: string, importacionId: string): Promise<ImportacionResumen> {
  return requestBackendJson<ImportacionResumen>(
    `/api/v1/importaciones/${importacionId}`,
    { method: 'DELETE', headers: autorizado(token) },
    'No fue posible deshacer la importación.'
  )
}

export async function listarImportaciones(token: string, fieldId?: string | null): Promise<ImportacionResumen[]> {
  const filtro = fieldId ? `?field_id=${encodeURIComponent(fieldId)}` : ''
  return requestBackendJson<ImportacionResumen[]>(
    `/api/v1/importaciones${filtro}`,
    { method: 'GET', headers: autorizado(token) },
    'No fue posible cargar las importaciones.'
  )
}

/** Descarga la plantilla .xlsx de un tipo de dato. */
export async function descargarPlantilla(tipo: TipoImportacion): Promise<Blob> {
  let response: Response
  try {
    response = await fetch(urlBackend(`/api/v1/importaciones/plantillas/${tipo}`))
  } catch {
    throw new Error(SIN_CONEXION)
  }
  if (!response.ok) throw new Error('No fue posible descargar la plantilla.')
  return response.blob()
}
