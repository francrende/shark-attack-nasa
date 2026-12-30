import type { Coordenadas } from '../../types/api'

/** Este y sur en metros desde el centro del campo: los ejes X y Z de la escena. */
export type PuntoLocal = [x: number, z: number]

const RADIO_TIERRA_M = 6378137
const LADO_TESELA = 256
const RAD = Math.PI / 180

const mercatorX = (lon: number) => RADIO_TIERRA_M * lon * RAD
const mercatorY = (lat: number) => RADIO_TIERRA_M * Math.log(Math.tan(Math.PI / 4 + (lat * RAD) / 2))

/**
 * Proyección del mapa (Mercator) corregida a metros reales en el centro del campo. Usar la misma que
 * Leaflet es lo que hace que el 3D visto desde arriba calce con el mapa.
 */
export function crearProyeccion(centro: Coordenadas) {
  const escala = Math.cos(centro.lat * RAD)
  const x0 = mercatorX(centro.lon)
  const y0 = mercatorY(centro.lat)
  return {
    aLocal: (lat: number, lon: number): PuntoLocal => [
      (mercatorX(lon) - x0) * escala,
      (y0 - mercatorY(lat)) * escala,
    ],
    aGeo: (x: number, z: number): [lat: number, lon: number] => [
      (2 * Math.atan(Math.exp((y0 - z / escala) / RADIO_TIERRA_M)) - Math.PI / 2) / RAD,
      (x / escala + x0) / RADIO_TIERRA_M / RAD,
    ],
    /** Metros de terreno por píxel del mapa con ese zoom. */
    metrosPorPixel: (zoom: number) => (escala * 2 * Math.PI * RADIO_TIERRA_M) / (LADO_TESELA * 2 ** zoom),
  }
}

export type Proyeccion = ReturnType<typeof crearProyeccion>

/** Posición en píxeles del mundo entero con ese zoom, como numera las teselas el mapa. */
export function aPixelMundo(lat: number, lon: number, zoom: number): [x: number, y: number] {
  const lado = LADO_TESELA * 2 ** zoom
  const mitad = Math.PI * RADIO_TIERRA_M
  return [((mercatorX(lon) + mitad) / (2 * mitad)) * lado, ((mitad - mercatorY(lat)) / (2 * mitad)) * lado]
}

export function limitesDe(poligono: [number, number][]) {
  const lats = poligono.map((p) => p[0])
  const lons = poligono.map((p) => p[1])
  return { sur: Math.min(...lats), norte: Math.max(...lats), oeste: Math.min(...lons), este: Math.max(...lons) }
}
