/** Cálculo y textos del margen por cultivo. La API manda el margen sin alquiler; acá se resta. */

import type { Margen, MargenConPrecio, PrecioGrano, TipoPrecio } from '../types/api'
import { formatMesAnio, formatMonto, formatShortHumanDate } from './formatters'

export const ALQUILER_MAXIMO_QQ = 40
const REDONDEO_USD = 5

export interface Escenarios {
  malo: number | null
  esperado: number
  bueno: number | null
}

/** Alquiler en USD/ha que paga un cultivo. `null` si falta el precio de la soja. */
export function alquilerUsdHa(qq: number, precioSoja: number | null | undefined, proporcion = 1): number | null {
  return precioSoja == null ? null : (qq / 10) * precioSoja * proporcion
}

/** Margen en cada escenario, menos el alquiler si corresponde (`qq` null = campo propio). */
export function escenarios(m: MargenConPrecio, proporcion: number, qq: number | null): Escenarios | null {
  const alquiler = qq === null ? 0 : alquilerUsdHa(qq, m.precio_soja_usd_t, proporcion)
  if (alquiler === null) return null
  const restar = (v: number | null | undefined) =>
    v == null ? null : Math.round((v - alquiler) / REDONDEO_USD) * REDONDEO_USD + 0
  return {
    malo: restar(m.anio_malo_usd_ha),
    esperado: restar(m.esperado_usd_ha) as number,
    bueno: restar(m.anio_bueno_usd_ha),
  }
}

export function margenSegun(margen: Margen, tipo: TipoPrecio): MargenConPrecio | null {
  return margen[tipo] ?? null
}

/** "16,5" o "16.5" → 16.5. `null` si está vacío, no es un número o sale de 0 a 40. */
export function leerQuintales(texto: string): number | null {
  const limpio = texto.trim().replace(',', '.')
  if (!/^\d+(\.\d+)?$/.test(limpio)) return null
  const qq = Number(limpio)
  return qq <= ALQUILER_MAXIMO_QQ ? qq : null
}

export function escribirQuintales(qq: number): string {
  return String(qq).replace('.', ',')
}

/** 570 → "US$ 570"; −40 → "−US$ 40". */
export function formatUsd(valor: number): string {
  return valor < 0 ? `−${formatMonto(-valor, 'USD')}` : formatMonto(valor, 'USD')
}

/** El signo se lee, no se adivina por el color. */
export function textoMargen(valor: number): string {
  return valor < 0 ? `pérdida de ${formatMonto(-valor, 'USD')}/ha` : `${formatMonto(valor, 'USD')}/ha`
}

/** "2026-09" → "septiembre de 2026". */
function mesEnPalabras(mesIso: string): string {
  const [anio, mes] = mesIso.split('-').map(Number)
  const nombre = new Intl.DateTimeFormat('es-AR', { month: 'long', timeZone: 'UTC' }).format(Date.UTC(anio, mes - 1, 1))
  return `${nombre} de ${anio}`
}

/** De dónde sale lo que se muestra: precio y costos, cada uno con su fecha. */
export function textoProcedencia(margen: Margen, tipo: TipoPrecio): string {
  const precio = margenSegun(margen, tipo)?.precio
  const partes: string[] = []
  if (precio) {
    partes.push(
      tipo === 'a_cosecha'
        ? `Precio a cosecha según el informe oficial de ${mesEnPalabras(precio.fecha.slice(0, 7))}.`
        : `Precio de hoy: operaciones hasta el ${formatShortHumanDate(precio.fecha)}`
    )
  }
  if (margen.costos_edicion) {
    partes.push(`Costos de ${mesEnPalabras(margen.costos_edicion)}, zona ${margen.costos_region}.`)
  }
  return partes.join(' ')
}

/** "US$ 206/t · entrega abr. 2027" o "US$ 180/t · Rosario Norte, 29 dic." */
export function textoPrecio(precio: PrecioGrano): string {
  const lugar = precio.entrega
    ? `entrega ${formatMesAnio(precio.entrega)}`
    : [precio.puerto, formatShortHumanDate(precio.fecha)].filter(Boolean).join(', ')
  return `${formatMonto(precio.usd_t, 'USD')}/t · ${lugar}`
}

/** "trigo", "trigo y cebada", "trigo, cebada y sorgo". */
export function enumerar(nombres: string[]): string {
  if (nombres.length < 2) return nombres.join('')
  return `${nombres.slice(0, -1).join(', ')} y ${nombres[nombres.length - 1]}`
}

export function textoFaltaPrecioCosecha(cultivos: string[]): string {
  return `Todavía no hay precio a cosecha para ${enumerar(cultivos)}. Todos se comparan con el precio de hoy.`
}

/** En un doble cultivo el alquiler del año se reparte: se aclara qué parte se cuenta. */
export function textoParteAlquiler(cultivo: string, nombre: string, proporcion: number): string | null {
  if (proporcion >= 1) return null
  const parte = `Incluye el ${Math.round(proporcion * 100)} % del alquiler anual.`
  return cultivo === 'soja_segunda'
    ? `${parte} El resto corresponde al cultivo de invierno.`
    : `${parte} Si no siembra soja de segunda, ${nombre.toLowerCase()} paga todo.`
}
