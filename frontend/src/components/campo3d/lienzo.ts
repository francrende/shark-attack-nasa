import { limitesDe } from './proyeccion'

const LADO_MAXIMO = 1024

/** Valores por celda, de norte a sur y de oeste a este. `limites`: [sur, oeste, norte, este]. */
export interface Grilla {
  limites: [number, number, number, number]
  filas: number
  columnas: number
  valores: ArrayLike<number>
}

/** Lienzo del rectángulo del campo, con su contorno relleno: el alfa dice qué píxeles son del campo. */
export function crearLienzoCampo(poligono: [number, number][]) {
  const { sur, norte, oeste, este } = limitesDe(poligono)
  const altoGrados = norte - sur
  const anchoGrados = (este - oeste) * Math.cos((norte * Math.PI) / 180)
  const escala = LADO_MAXIMO / Math.max(altoGrados, anchoGrados)
  const ancho = Math.max(2, Math.round(anchoGrados * escala))
  const alto = Math.max(2, Math.round(altoGrados * escala))

  const lienzo = document.createElement('canvas')
  lienzo.width = ancho
  lienzo.height = alto
  const ctx = lienzo.getContext('2d')
  if (!ctx) throw new Error('El navegador no permite dibujar los datos del campo.')
  ctx.beginPath()
  for (const [lat, lon] of poligono) ctx.lineTo(((lon - oeste) / (este - oeste)) * ancho, ((norte - lat) / altoGrados) * alto)
  ctx.closePath()
  ctx.fill()

  return {
    lienzo,
    ctx,
    ancho,
    alto,
    imagen: ctx.getImageData(0, 0, ancho, alto),
    latDe: (y: number) => norte - ((y + 0.5) / alto) * altoGrados,
    lonDe: (x: number) => oeste + ((x + 0.5) / ancho) * (este - oeste),
  }
}

export type LienzoCampo = ReturnType<typeof crearLienzoCampo>

/** Celdas y pesos para interpolar suave: lineal deja los bordes quebrados. */
function pesos(cantidad: number, celdas: number, aCelda: (i: number) => number) {
  return Array.from({ length: cantidad }, (_, i) => {
    const c = Math.min(celdas - 1, Math.max(0, aCelda(i)))
    const base = Math.floor(c)
    const t = c - base
    return {
      indices: [-1, 0, 1, 2].map((d) => Math.min(celdas - 1, Math.max(0, base + d))),
      valores: [(1 - t) ** 3 / 6, (3 * t ** 3 - 6 * t ** 2 + 4) / 6, (-3 * t ** 3 + 3 * t ** 2 + 3 * t + 1) / 6, t ** 3 / 6],
    }
  })
}

/** Valor de la grilla en cada píxel del lienzo. */
export function interpolar({ ancho, alto, latDe, lonDe }: LienzoCampo, { limites, filas, columnas, valores }: Grilla): Float32Array {
  const [sur, oeste, norte, este] = limites
  const enX = pesos(ancho, columnas, (x) => ((lonDe(x) - oeste) / (este - oeste)) * columnas - 0.5)
  const enY = pesos(alto, filas, (y) => ((norte - latDe(y)) / (norte - sur)) * filas - 0.5)
  const z = new Float32Array(ancho * alto)
  for (let y = 0; y < alto; y++) {
    for (let x = 0; x < ancho; x++) {
      let suma = 0
      for (let f = 0; f < 4; f++) {
        const fila = enY[y].indices[f] * columnas
        for (let c = 0; c < 4; c++) suma += valores[fila + enX[x].indices[c]] * enY[y].valores[f] * enX[x].valores[c]
      }
      z[y * ancho + x] = suma
    }
  }
  return z
}

export const aRgb = (hex: string): number[] => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16))
