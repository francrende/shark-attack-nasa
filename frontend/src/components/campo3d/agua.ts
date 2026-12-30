import { THEME_COLORS } from '../../theme/mapColors'
import type { AguaCampo, RelieveCampo } from '../../types/api'
import { aRgb, crearLienzoCampo, interpolar } from './lienzo'

/** Desde este porcentaje de imágenes con agua se dice "varias veces". En Pergamino lo supera 1 de cada 10 celdas con agua. */
const VARIAS_VECES_PCT = 10
/** Una celda suelta con agua llega a 0,44 al suavizarla: con este corte no desaparece. */
const CORTE = 0.3
/** En la prueba de Pergamino, la quinta parte más baja reunió cerca del 70 % del agua del lote. */
const PARTE_BAJA = 0.2
const TERCIO_BAJO = 1 / 3
/** Con menos desnivel no se distingue un bajo; con más es una sierra, y el agua escurre en vez de juntarse. */
const DESNIVEL_PARTE_BAJA_M = [0.5, 15]

const VARIAS_VECES = [...aRgb(THEME_COLORS.waterRainDarker), 225]
const ALGUNA_VEZ = [...aRgb(THEME_COLORS.waterRain), 215]
const RAYADO = [...aRgb(THEME_COLORS.waterRainSoft), 210]

export interface MapaAgua {
  imagen: HTMLCanvasElement
  /** Casi toda el agua vista está en el tercio más bajo. */
  enLoMasBajo: boolean
  hayParteBaja: boolean
  hayVariasVeces: boolean
}

/** Agua que vio el satélite, pintada, y la parte más baja del campo, rayada. */
export function crearMapaAgua(poligono: [number, number][], agua: AguaCampo | null, relieve: RelieveCampo | null): MapaAgua {
  const lienzo = crearLienzoCampo(poligono)
  const { imagen, ancho, ctx } = lienzo
  const mascara = (desde: number) =>
    agua && interpolar(lienzo, { ...agua, valores: agua.frecuencia_pct.map((v) => (v >= desde ? 1 : 0)) })
  const alguna = mascara(1)
  const varias = mascara(VARIAS_VECES_PCT)

  const desnivel = relieve?.desnivel_m ?? 0
  const alturas = relieve && interpolar(lienzo, { ...relieve, valores: relieve.alturas_m })
  const hayParteBaja = alturas !== null && desnivel >= DESNIVEL_PARTE_BAJA_M[0] && desnivel <= DESNIVEL_PARTE_BAJA_M[1]
  const cortes = alturas ? cuantiles(alturas, imagen.data, [PARTE_BAJA, TERCIO_BAJO]) : [-Infinity, -Infinity]

  let conAgua = 0
  let conAguaAbajo = 0
  let hayVariasVeces = false
  for (let i = 0; i < ancho * lienzo.alto; i++) {
    const cobertura = imagen.data[i * 4 + 3] / 255
    let color: number[] | null = null
    if (cobertura > 0 && alguna && alguna[i] >= CORTE) {
      const esVarias = varias !== null && varias[i] >= CORTE
      color = esVarias ? VARIAS_VECES : ALGUNA_VEZ
      hayVariasVeces ||= esVarias
      conAgua += 1
      if (alturas && alturas[i] <= cortes[1]) conAguaAbajo += 1
    } else if (cobertura > 0 && hayParteBaja && alturas && alturas[i] <= cortes[0] && ((i % ancho) + Math.floor(i / ancho)) % 22 < 7) {
      color = RAYADO
    }
    imagen.data.set(color ? [color[0], color[1], color[2], color[3] * cobertura] : [0, 0, 0, 0], i * 4)
  }
  ctx.putImageData(imagen, 0, 0)
  return { imagen: lienzo.lienzo, enLoMasBajo: conAgua > 0 && conAguaAbajo / conAgua >= 0.6, hayParteBaja, hayVariasVeces }
}

function cuantiles(valores: Float32Array, rgba: Uint8ClampedArray, partes: number[]): number[] {
  // Una muestra alcanza: ordenar el millón de píxeles frenaría la animación.
  const muestra: number[] = []
  for (let i = 0; i < valores.length; i += 13) if (rgba[i * 4 + 3] === 255) muestra.push(valores[i])
  muestra.sort((a, b) => a - b)
  return partes.map((p) => muestra[Math.floor(p * (muestra.length - 1))] ?? -Infinity)
}
