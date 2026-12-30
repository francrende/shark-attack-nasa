import { THEME_COLORS } from '../../theme/mapColors'
import type { RelieveCampo } from '../../types/api'
import { limitesDe } from './proyeccion'

const LADO_MAXIMO = 1024
const OPACIDAD_COLOR = 0.82
/** Con menos diferencia que esta no se usa toda la escala: un campo plano tiene que verse parejo. */
const RANGO_MINIMO_M = 1.5
/** Menos que medio metro entre líneas sería más detalle del que tiene el dato. */
const PASOS_CURVAS_M = [0.5, 1, 2, 5, 10, 20, 50]
const CURVAS_BUSCADAS = 6

// De bajo a alto, como en los mapas de relieve. Sin azul: en la app significa agua, y un bajo no siempre se encharca.
const ESCALA = [THEME_COLORS.primaryDark, THEME_COLORS.primaryLighter, THEME_COLORS.bg, THEME_COLORS.goldYellow, THEME_COLORS.earthBrown]
const ESCALA_RGB = ESCALA.map((hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)))

export interface MapaAlturas {
  imagen: HTMLCanvasElement
  /** Metros entre una curva y la siguiente; null si el campo es tan plano que no hay ninguna. */
  pasoCurvas: number | null
  masBajo: [lat: number, lon: number]
  masAlto: [lat: number, lon: number]
  /** Colores de los extremos y el medio de este campo, para la leyenda. */
  colores: string[]
}

function colorEn(t: number): number[] {
  const p = Math.min(1, Math.max(0, t)) * (ESCALA_RGB.length - 1)
  const i = Math.min(ESCALA_RGB.length - 2, Math.floor(p))
  return ESCALA_RGB[i].map((c, k) => c + (ESCALA_RGB[i + 1][k] - c) * (p - i))
}

/** Celdas y pesos para interpolar suave entre alturas: lineal deja las curvas quebradas. */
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

/** Colores por altura y curvas de nivel, recortados al contorno del campo. */
export function crearMapaAlturas(poligono: [number, number][], relieve: RelieveCampo): MapaAlturas {
  const campo = limitesDe(poligono)
  const [sur, oeste, norte, este] = relieve.limites
  const { filas, columnas, alturas_m } = relieve
  const altoGrados = campo.norte - campo.sur
  const anchoGrados = (campo.este - campo.oeste) * Math.cos((campo.norte * Math.PI) / 180)
  const escala = LADO_MAXIMO / Math.max(altoGrados, anchoGrados)
  const ancho = Math.max(2, Math.round(anchoGrados * escala))
  const alto = Math.max(2, Math.round(altoGrados * escala))
  const latDe = (y: number) => campo.norte - ((y + 0.5) / alto) * altoGrados
  const lonDe = (x: number) => campo.oeste + ((x + 0.5) / ancho) * (campo.este - campo.oeste)

  const lienzo = document.createElement('canvas')
  lienzo.width = ancho
  lienzo.height = alto
  const ctx = lienzo.getContext('2d')
  if (!ctx) throw new Error('El navegador no permite dibujar el mapa de alturas.')

  // El contorno se dibuja primero solo para saber qué píxeles son del campo.
  ctx.beginPath()
  for (const [lat, lon] of poligono) {
    ctx.lineTo(((lon - campo.oeste) / (campo.este - campo.oeste)) * ancho, ((campo.norte - lat) / altoGrados) * alto)
  }
  ctx.closePath()
  ctx.fill()
  const imagen = ctx.getImageData(0, 0, ancho, alto)

  const enX = pesos(ancho, columnas, (x) => ((lonDe(x) - oeste) / (este - oeste)) * columnas - 0.5)
  const enY = pesos(alto, filas, (y) => ((norte - latDe(y)) / (norte - sur)) * filas - 0.5)
  const z = new Float32Array(ancho * alto)
  let iMin = -1
  let iMax = -1
  for (let y = 0; y < alto; y++) {
    for (let x = 0; x < ancho; x++) {
      let suma = 0
      for (let f = 0; f < 4; f++) {
        const fila = enY[y].indices[f] * columnas
        for (let c = 0; c < 4; c++) suma += alturas_m[fila + enX[x].indices[c]] * enY[y].valores[f] * enX[x].valores[c]
      }
      const i = y * ancho + x
      z[i] = suma
      if (imagen.data[i * 4 + 3] < 255) continue
      if (iMin < 0 || suma < z[iMin]) iMin = i
      if (iMax < 0 || suma > z[iMax]) iMax = i
    }
  }

  const minimo = z[Math.max(0, iMin)]
  const maximo = z[Math.max(0, iMax)]
  const desnivel = maximo - minimo
  const rango = Math.max(desnivel, RANGO_MINIMO_M)
  const medio = (minimo + maximo) / 2
  const tono = (altura: number) => 0.5 + (altura - medio) / rango
  const paso = PASOS_CURVAS_M.find((p) => desnivel / p <= CURVAS_BUSCADAS + 1) ?? PASOS_CURVAS_M[PASOS_CURVAS_M.length - 1]
  const banda = (i: number) => Math.floor((z[i] - minimo) / paso)

  const linea = [1, 3, 5].map((i) => parseInt(THEME_COLORS.text.slice(i, i + 2), 16))
  for (let y = 0; y < alto; y++) {
    for (let x = 0; x < ancho; x++) {
      const i = y * ancho + x
      const cobertura = imagen.data[i * 4 + 3]
      if (cobertura === 0) continue
      const b = banda(i)
      const esCurva =
        (x > 0 && banda(i - 1) !== b) ||
        (x < ancho - 1 && banda(i + 1) !== b) ||
        (y > 0 && banda(i - ancho) !== b) ||
        (y < alto - 1 && banda(i + ancho) !== b)
      const color = esCurva ? linea : colorEn(tono(z[i]))
      imagen.data.set([color[0], color[1], color[2], cobertura * (esCurva ? 0.7 : OPACIDAD_COLOR)], i * 4)
    }
  }
  ctx.putImageData(imagen, 0, 0)

  const punto = (i: number): [number, number] => [latDe(Math.floor(i / ancho)), lonDe(i % ancho)]
  return {
    imagen: lienzo,
    pasoCurvas: desnivel >= paso ? paso : null,
    masBajo: punto(Math.max(0, iMin)),
    masAlto: punto(Math.max(0, iMax)),
    colores: [0, 0.25, 0.5, 0.75, 1].map((t) => `rgb(${colorEn(tono(minimo + desnivel * t)).map(Math.round).join(' ')})`),
  }
}
