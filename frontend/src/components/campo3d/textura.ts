import { URL_IMAGEN_SATELITAL } from '../../utils/geo'
import { THEME_COLORS } from '../../theme/mapColors'
import { aPixelMundo, limitesDe } from './proyeccion'

const LADO_TESELA = 256
const LADO_MAXIMO = 2048
/** En zonas rurales no siempre hay imagen con más detalle que este. */
const ZOOM_MAXIMO = 17
const ESPERA_TESELA_MS = 8000

function cargarTesela(url: string): Promise<HTMLImageElement> {
  return new Promise((resolver, rechazar) => {
    const img = new Image()
    const limite = window.setTimeout(() => rechazar(new Error('La imagen tardó demasiado.')), ESPERA_TESELA_MS)
    // Sin esto el navegador no deja usar la imagen dentro del 3D.
    img.crossOrigin = 'anonymous'
    img.onload = () => {
      window.clearTimeout(limite)
      resolver(img)
    }
    img.onerror = () => {
      window.clearTimeout(limite)
      rechazar(new Error('No se pudo cargar la imagen.'))
    }
    img.src = url
  })
}

/**
 * Imagen satelital del campo recortada a su contorno; afuera queda transparente. Las partes que no
 * llegan quedan del color de la tierra: nunca impide abrir la vista.
 */
export async function crearTexturaCampo(poligono: [number, number][]): Promise<HTMLCanvasElement> {
  const { sur, norte, oeste, este } = limitesDe(poligono)
  const esquinas = (zoom: number) => [aPixelMundo(norte, oeste, zoom), aPixelMundo(sur, este, zoom)]

  let zoom = ZOOM_MAXIMO
  let [[x0, y0], [x1, y1]] = esquinas(zoom)
  while (zoom > 1 && Math.max(x1 - x0, y1 - y0) > LADO_MAXIMO) {
    zoom -= 1
    ;[[x0, y0], [x1, y1]] = esquinas(zoom)
  }

  // Los campos chicos se dibujan ampliados para que el borde del recorte no quede escalonado.
  const factor = Math.min(4, LADO_MAXIMO / Math.max(x1 - x0, y1 - y0))
  const lienzo = document.createElement('canvas')
  lienzo.width = Math.max(2, Math.round((x1 - x0) * factor))
  lienzo.height = Math.max(2, Math.round((y1 - y0) * factor))
  const ctx = lienzo.getContext('2d')
  if (!ctx) throw new Error('El navegador no permite dibujar la imagen del campo.')

  ctx.beginPath()
  poligono.forEach(([lat, lon], i) => {
    const [x, y] = aPixelMundo(lat, lon, zoom)
    if (i === 0) ctx.moveTo((x - x0) * factor, (y - y0) * factor)
    else ctx.lineTo((x - x0) * factor, (y - y0) * factor)
  })
  ctx.closePath()
  ctx.clip()
  ctx.fillStyle = THEME_COLORS.earthBrown
  ctx.fillRect(0, 0, lienzo.width, lienzo.height)

  const teselas: Promise<void>[] = []
  for (let tx = Math.floor(x0 / LADO_TESELA); tx <= Math.floor(x1 / LADO_TESELA); tx++) {
    for (let ty = Math.floor(y0 / LADO_TESELA); ty <= Math.floor(y1 / LADO_TESELA); ty++) {
      const url = URL_IMAGEN_SATELITAL.replace('{z}', `${zoom}`).replace('{y}', `${ty}`).replace('{x}', `${tx}`)
      teselas.push(
        cargarTesela(url).then((img) => {
          const lado = LADO_TESELA * factor
          // Medio píxel de más tapa la línea que queda entre dos teselas al ampliar.
          ctx.drawImage(img, (tx * LADO_TESELA - x0) * factor, (ty * LADO_TESELA - y0) * factor, lado + 0.5, lado + 0.5)
        })
      )
    }
  }
  await Promise.allSettled(teselas)
  return lienzo
}
