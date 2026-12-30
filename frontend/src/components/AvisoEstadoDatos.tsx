import { estaDesactualizado } from '../services/ultimoResultado'
import { fechaHoraCorta, nombreFuente } from '../utils/lenguajeProductor'
import { Aviso } from './Aviso'

/** Estados de la tabla "Estados cuando el backend no responde" de FRONT-36. */
export type EstadoDatos =
  | { tipo: 'despertando'; consultadoEn?: string | null }
  | { tipo: 'servicio_externo'; fuente: string | null }
  | { tipo: 'invalido'; mensaje: string }
  | { tipo: 'sin_conexion'; consultadoEn?: string | null }
  | { tipo: 'demo' }

interface AvisoEstadoDatosProps {
  estado: EstadoDatos
  onReintentar?: () => void
}

function textoGuardado(consultadoEn: string): string {
  const base = `Se muestra el último resultado de este lote, del ${fechaHoraCorta(consultadoEn)}.`
  return estaDesactualizado(consultadoEn)
    ? `${base} Puede estar desactualizado: la humedad del suelo cambia de una semana a otra.`
    : base
}

function contenido(estado: EstadoDatos): { titulo: string; detalle?: string; tono: 'info' | 'atencion'; reintentar?: boolean } {
  switch (estado.tipo) {
    case 'despertando':
      return {
        tono: 'info',
        titulo: 'El servidor se está iniciando. Puede tardar hasta un minuto…',
        detalle: estado.consultadoEn ? textoGuardado(estado.consultadoEn) : undefined,
      }
    case 'servicio_externo':
      return {
        tono: 'atencion',
        titulo: `No fue posible consultar ${nombreFuente(estado.fuente)} en este momento.`,
        detalle: 'Intente de nuevo en unos minutos.',
        reintentar: true,
      }
    case 'invalido':
      return { tono: 'atencion', titulo: estado.mensaje }
    case 'sin_conexion':
      return {
        tono: 'atencion',
        titulo: estado.consultadoEn ? 'Sin conexión con el servidor.' : 'No fue posible conectarse con el servidor.',
        detalle: estado.consultadoEn
          ? textoGuardado(estado.consultadoEn)
          : 'Revise su conexión o intente de nuevo en unos minutos.',
        reintentar: true,
      }
    case 'demo':
      return { tono: 'info', titulo: 'Modo demostración: son datos de ejemplo, no corresponden a su lote.' }
  }
}

export function AvisoEstadoDatos({ estado, onReintentar }: AvisoEstadoDatosProps) {
  const { titulo, detalle, tono, reintentar } = contenido(estado)
  return (
    <Aviso tono={tono} onReintentar={reintentar ? onReintentar : undefined}>
      <p className="font-medium">{titulo}</p>
      {detalle && <p>{detalle}</p>}
    </Aviso>
  )
}
