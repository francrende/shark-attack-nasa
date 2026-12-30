import {
  BufferAttribute,
  BufferGeometry,
  CanvasTexture,
  DoubleSide,
  type InterleavedBufferAttribute,
  Mesh,
  MeshBasicMaterial,
  PerspectiveCamera,
  PlaneGeometry,
  Scene,
  Spherical,
  SRGBColorSpace,
  Vector3,
  WebGLRenderer,
} from 'three'
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js'
import { Line2 } from 'three/examples/jsm/lines/Line2.js'
import { LineGeometry } from 'three/examples/jsm/lines/LineGeometry.js'
import { LineMaterial } from 'three/examples/jsm/lines/LineMaterial.js'
import { THEME_COLORS } from '../../theme/mapColors'
import type { Coordenadas, RelieveCampo } from '../../types/api'
import type { MapaAlturas } from './alturas'
import { crearProyeccion, limitesDe, type PuntoLocal } from './proyeccion'

/** Lo que muestra el mapa en este momento: de ahí sale la cámara y ahí vuelve. */
export interface Encuadre {
  centro: Coordenadas
  zoom: number
}

export type Capa = 'alturas' | 'agua'

/** Píxeles que tapan los controles en cada lado de la vista. */
export interface Margenes {
  izquierda: number
  arriba: number
  abajo: number
}

const CAMPO_VISUAL = 35
const SEGMENTOS = 110
/** Con inclinación exactamente vertical, la cámara no sabe dónde queda el norte. */
const DESDE_ARRIBA = 0.0001
const INCLINACION_FINAL = 0.95
const INCLINACION_MAXIMA = 1.4
const GIRO_FINAL = -0.35
const DURACION_ENTRADA_MS = 1100
const DURACION_SALIDA_MS = 800
const DURACION_RELIEVE_MS = 900
const GROSOR_BASE = 0.035
const DURACION_COLOR_MS = 350
/** La sombra se marca más que la forma, como en los mapas: en la llanura la real no se vería. */
const SOMBRA_MAXIMA = 20

const suave = (t: number) => (t < 0.5 ? 4 * t ** 3 : 1 - (-2 * t + 2) ** 3 / 2)
const mezclar = (a: number, b: number, t: number) => a + (b - a) * t

interface Animacion {
  inicio: number
  duracion: number
  paso: (t: number) => void
  fin: () => void
}

/** Terreno de un campo en 3D. Dibuja solo cuando algo cambia, para no gastar batería. */
export class EscenaCampo {
  private readonly renderer: WebGLRenderer
  private readonly escena = new Scene()
  private readonly camara = new PerspectiveCamera(CAMPO_VISUAL, 1, 1, 100000)
  private readonly controles: OrbitControls
  private readonly proyeccion
  private readonly terreno: Mesh<PlaneGeometry, MeshBasicMaterial>
  /** Datos pintados encima de la foto. Comparten la forma del terreno. */
  private readonly capas: Record<Capa, Mesh<PlaneGeometry, MeshBasicMaterial>>
  private readonly pared: Mesh<BufferGeometry, MeshBasicMaterial>
  private readonly borde: Line2
  private readonly contorno: PuntoLocal[]
  private readonly radio: number
  private readonly observador: ResizeObserver
  private readonly animaciones = new Map<string, Animacion>()
  private readonly geoTerreno: [lat: number, lon: number][]
  private readonly geoContorno: [lat: number, lon: number][]
  private readonly contenedor: HTMLElement
  private readonly sinAnimacion: boolean

  private alturasTerreno: Float32Array
  private alturasContorno: Float32Array
  private relieve: RelieveCampo | null = null
  private alturaMinima = 0
  private exageracion = 1
  private fuerzaSombra = 1
  private marcas: { elemento: HTMLElement; posicion: Vector3; altura: number }[] = []
  private elevado = 0
  private margenes: Margenes = { izquierda: 0, arriba: 0, abajo: 0 }
  /** 0 = centrado en toda la vista, como el mapa; 1 = centrado en el espacio libre. */
  private corrimiento = 0
  private cuadro = 0
  private destruida = false

  constructor(
    contenedor: HTMLElement,
    poligono: [number, number][],
    imagen: HTMLCanvasElement,
    opciones: { color: string; sinAnimacion: boolean; alPerder3D: () => void }
  ) {
    this.contenedor = contenedor
    this.sinAnimacion = opciones.sinAnimacion
    this.renderer = new WebGLRenderer({ antialias: true, alpha: true })
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2))
    const lienzo = this.renderer.domElement
    lienzo.className = 'block size-full touch-none'
    lienzo.addEventListener('webglcontextlost', opciones.alPerder3D)
    contenedor.append(lienzo)

    const { sur, norte, oeste, este } = limitesDe(poligono)
    this.proyeccion = crearProyeccion({ lat: (sur + norte) / 2, lon: (oeste + este) / 2 })
    const [x0, z0] = this.proyeccion.aLocal(norte, oeste)
    const [x1, z1] = this.proyeccion.aLocal(sur, este)
    this.radio = Math.hypot(x1 - x0, z1 - z0) / 2

    const textura = new CanvasTexture(imagen)
    textura.colorSpace = SRGBColorSpace
    textura.anisotropy = this.renderer.capabilities.getMaxAnisotropy()

    const geometria = new PlaneGeometry(x1 - x0, z1 - z0, SEGMENTOS, SEGMENTOS)
    geometria.rotateX(-Math.PI / 2)
    geometria.translate((x0 + x1) / 2, 0, (z0 + z1) / 2)
    const posiciones = geometria.attributes.position
    geometria.setAttribute('color', new BufferAttribute(new Float32Array(posiciones.count * 3).fill(1), 3))
    this.geoTerreno = Array.from({ length: posiciones.count }, (_, i) =>
      this.proyeccion.aGeo(posiciones.getX(i), posiciones.getZ(i))
    )
    this.alturasTerreno = new Float32Array(posiciones.count)
    // Sin luces: con el terreno plano los colores son idénticos a los del mapa. La sombra va por vértice.
    this.terreno = new Mesh(
      geometria,
      new MeshBasicMaterial({ map: textura, alphaTest: 0.5, vertexColors: true, side: DoubleSide })
    )

    const crearCapa = (orden: number) => {
      const capa = new Mesh(
        geometria,
        new MeshBasicMaterial({
          transparent: true,
          opacity: 0,
          vertexColors: true,
          depthWrite: false,
          polygonOffset: true,
          polygonOffsetFactor: -orden,
          polygonOffsetUnits: -orden,
        })
      )
      capa.renderOrder = orden
      capa.visible = false
      return capa
    }
    this.capas = { alturas: crearCapa(1), agua: crearCapa(2) }

    this.contorno = this.densificar(poligono.map(([lat, lon]) => this.proyeccion.aLocal(lat, lon)))
    this.geoContorno = this.contorno.map(([x, z]) => this.proyeccion.aGeo(x, z))
    this.alturasContorno = new Float32Array(this.contorno.length)
    this.pared = this.crearPared()
    this.borde = new Line2(new LineGeometry(), new LineMaterial({ color: opciones.color, linewidth: 3.5 }))
    this.borde.geometry.setPositions([...this.contorno, this.contorno[0]].flatMap(([x, z]) => [x, 0, z]))
    // Sus vértices se mueven: los límites calculados con el terreno plano dejarían de valer.
    for (const malla of [this.terreno, ...Object.values(this.capas), this.pared, this.borde]) malla.frustumCulled = false
    this.escena.add(this.terreno, ...Object.values(this.capas), this.pared, this.borde)

    this.controles = new OrbitControls(this.camara, lienzo)
    this.controles.enabled = false
    this.controles.maxPolarAngle = INCLINACION_MAXIMA
    this.controles.minDistance = this.radio * 0.6
    this.controles.maxDistance = this.radio * 8
    this.controles.addEventListener('change', this.pedirCuadro)

    this.actualizarTerreno()
    this.observador = new ResizeObserver(() => this.ajustarTamano())
    this.observador.observe(contenedor)
    this.ajustarTamano()
  }

  /** Arranca igual que el mapa, visto desde arriba, y se inclina. */
  entrar(encuadre: Encuadre): Promise<void> {
    const desde = this.vistaDelMapa(encuadre)
    this.ponerCamara(desde.objetivo, desde.orbita)
    this.dibujar()
    const hasta = this.vistaFinal()
    return this.animar('camara', DURACION_ENTRADA_MS, (t) => this.interpolar(desde, hasta, t)).then(() => {
      if (!this.destruida) this.controles.enabled = true
    })
  }

  /** Aplana el terreno y vuelve a coincidir con el mapa. */
  salir(encuadre: Encuadre): Promise<void> {
    this.controles.enabled = false
    const desde = {
      objetivo: this.controles.target.clone(),
      orbita: new Spherical().setFromVector3(this.camara.position.clone().sub(this.controles.target)),
    }
    const hasta = this.vistaDelMapa(encuadre)
    const elevado = this.elevado
    this.animaciones.delete('relieve')
    this.mostrarCapa('alturas', false)
    this.mostrarCapa('agua', false)
    this.animaciones.delete('margenes')
    const corrimiento = this.corrimiento
    return this.animar('camara', DURACION_SALIDA_MS, (t) => {
      this.elevado = elevado * (1 - t)
      this.corrimiento = corrimiento * (1 - t)
      this.actualizarTerreno()
      this.interpolar(desde, hasta, t)
    })
  }

  ponerRelieve(relieve: RelieveCampo, exageracion: number) {
    this.relieve = relieve
    this.exageracion = exageracion
    this.alturasTerreno = Float32Array.from(this.geoTerreno, ([lat, lon]) => alturaEn(relieve, lat, lon))
    this.alturasContorno = Float32Array.from(this.geoContorno, ([lat, lon]) => alturaEn(relieve, lat, lon))
    const pos = this.terreno.geometry.attributes.position
    this.fuerzaSombra = Math.min(SOMBRA_MAXIMA, Math.max(1, (this.radio * 0.2) / Math.max(relieve.desnivel_m ?? 0, 0.1)))
    this.alturaMinima = this.alturasContorno.reduce((a, b) => Math.min(a, b), Infinity)
    this.alturasTerreno.forEach((altura, i) => {
      if (altura < this.alturaMinima && estaDentro(this.contorno, pos.getX(i), pos.getZ(i))) this.alturaMinima = altura
    })
  }

  /** El terreno crece desde plano hasta su forma. */
  elevar() {
    if (!this.relieve) return
    const desde = this.elevado
    void this.animar('relieve', DURACION_RELIEVE_MS, (t) => {
      this.elevado = mezclar(desde, 1, t)
      this.actualizarTerreno()
    })
  }

  /** `elementos` son los carteles del punto más bajo y el más alto: siguen al terreno al moverlo. */
  ponerMapaAlturas(mapa: MapaAlturas, elementos: { masBajo: HTMLElement; masAlto: HTMLElement }) {
    this.ponerCapa('alturas', mapa.imagen)
    this.marcas = (['masBajo', 'masAlto'] as const).map((cual) => {
      const [lat, lon] = mapa[cual]
      const [x, z] = this.proyeccion.aLocal(lat, lon)
      return { elemento: elementos[cual], posicion: new Vector3(x, 0, z), altura: this.relieve ? alturaEn(this.relieve, lat, lon) : 0 }
    })
    this.pedirCuadro()
  }

  ponerCapa(cual: Capa, imagen: HTMLCanvasElement) {
    const { material } = this.capas[cual]
    material.map?.dispose()
    material.map = new CanvasTexture(imagen)
    material.map.colorSpace = SRGBColorSpace
    material.map.anisotropy = this.renderer.capabilities.getMaxAnisotropy()
    material.needsUpdate = true
    this.pedirCuadro()
  }

  mostrarCapa(cual: Capa, mostrar: boolean) {
    const { material } = this.capas[cual]
    if (!material.map) return
    const desde = material.opacity
    void this.animar(cual, DURACION_COLOR_MS, (t) => {
      material.opacity = mezclar(desde, mostrar ? 1 : 0, t)
      this.capas[cual].visible = material.opacity > 0
    })
  }

  /** Centra el terreno en el espacio que dejan libre los controles. */
  ponerMargenes(nuevos: Margenes) {
    const desde = {
      izquierda: this.margenes.izquierda * this.corrimiento,
      arriba: this.margenes.arriba * this.corrimiento,
      abajo: this.margenes.abajo * this.corrimiento,
    }
    void this.animar('margenes', DURACION_COLOR_MS, (t) => {
      this.corrimiento = 1
      this.margenes = {
        izquierda: mezclar(desde.izquierda, nuevos.izquierda, t),
        arriba: mezclar(desde.arriba, nuevos.arriba, t),
        abajo: mezclar(desde.abajo, nuevos.abajo, t),
      }
    })
  }

  /** Desde arriba el norte queda arriba, como en un mapa, y no se puede girar. */
  verDesdeArriba(arriba: boolean) {
    this.controles.enabled = false
    const desde = {
      objetivo: this.controles.target.clone(),
      orbita: new Spherical().setFromVector3(this.camara.position.clone().sub(this.controles.target)),
    }
    const hasta = this.vistaFinal()
    if (arriba) hasta.orbita.set(hasta.orbita.radius, DESDE_ARRIBA, 0)
    void this.animar('camara', DURACION_SALIDA_MS, (t) => this.interpolar(desde, hasta, t)).then(() => {
      if (this.destruida) return
      this.controles.enableRotate = !arriba
      this.controles.enabled = true
    })
  }

  ponerExageracion(valor: number) {
    this.exageracion = valor
    this.actualizarTerreno()
    this.pedirCuadro()
  }

  /** Giro e inclinación con el teclado, en radianes. */
  girar(giro: number, inclinacion: number) {
    if (!this.controles.enableRotate) return
    this.moverOrbita((o) => {
      o.theta += giro
      o.phi = Math.min(INCLINACION_MAXIMA, Math.max(DESDE_ARRIBA, o.phi + inclinacion))
    })
  }

  acercar(factor: number) {
    this.moverOrbita((o) => {
      o.radius = Math.min(this.controles.maxDistance, Math.max(this.controles.minDistance, o.radius * factor))
    })
  }

  destruir() {
    this.destruida = true
    cancelAnimationFrame(this.cuadro)
    this.animaciones.clear()
    this.observador.disconnect()
    this.controles.dispose()
    this.terreno.geometry.dispose()
    this.terreno.material.map?.dispose()
    this.terreno.material.dispose()
    for (const { material } of Object.values(this.capas)) {
      material.map?.dispose()
      material.dispose()
    }
    this.pared.geometry.dispose()
    this.pared.material.dispose()
    this.borde.geometry.dispose()
    this.borde.material.dispose()
    this.renderer.dispose()
    this.renderer.domElement.remove()
  }

  private moverOrbita(cambiar: (orbita: Spherical) => void) {
    if (!this.controles.enabled) return
    const orbita = new Spherical().setFromVector3(this.camara.position.clone().sub(this.controles.target))
    cambiar(orbita)
    this.ponerCamara(this.controles.target.clone(), orbita)
    this.pedirCuadro()
  }

  private vistaDelMapa({ centro, zoom }: Encuadre) {
    const [x, z] = this.proyeccion.aLocal(centro.lat, centro.lon)
    const altoM = this.contenedor.clientHeight * this.proyeccion.metrosPorPixel(zoom)
    const distancia = altoM / 2 / Math.tan((CAMPO_VISUAL * Math.PI) / 360)
    return { objetivo: new Vector3(x, 0, z), orbita: new Spherical(distancia, DESDE_ARRIBA, 0) }
  }

  private vistaFinal() {
    const vertical = (CAMPO_VISUAL * Math.PI) / 360
    const horizontal = Math.atan(Math.tan(vertical) * this.camara.aspect)
    const distancia = (this.radio / Math.tan(Math.min(vertical, horizontal)))
    return { objetivo: new Vector3(0, 0, 0), orbita: new Spherical(distancia, INCLINACION_FINAL, GIRO_FINAL) }
  }

  private interpolar(
    desde: { objetivo: Vector3; orbita: Spherical },
    hasta: { objetivo: Vector3; orbita: Spherical },
    t: number
  ) {
    // Por el camino corto, aunque el usuario haya dado más de media vuelta.
    let giro = hasta.orbita.theta - desde.orbita.theta
    giro = Math.atan2(Math.sin(giro), Math.cos(giro))
    this.ponerCamara(
      desde.objetivo.clone().lerp(hasta.objetivo, t),
      new Spherical(
        mezclar(desde.orbita.radius, hasta.orbita.radius, t),
        mezclar(desde.orbita.phi, hasta.orbita.phi, t),
        desde.orbita.theta + giro * t
      )
    )
  }

  private ponerCamara(objetivo: Vector3, orbita: Spherical) {
    this.controles.target.copy(objetivo)
    this.camara.position.setFromSpherical(orbita).add(objetivo)
    this.camara.lookAt(objetivo)
    this.camara.near = Math.max(1, orbita.radius / 100)
    this.camara.far = orbita.radius + this.radio * 20
    this.camara.updateProjectionMatrix()
  }

  private animar(nombre: string, duracion: number, paso: (t: number) => void): Promise<void> {
    if (this.sinAnimacion) {
      paso(1)
      this.dibujar()
      return Promise.resolve()
    }
    return new Promise((fin) => {
      this.animaciones.set(nombre, { inicio: performance.now(), duracion, paso, fin })
      this.pedirCuadro()
    })
  }

  private readonly pedirCuadro = () => {
    if (this.cuadro || this.destruida) return
    this.cuadro = requestAnimationFrame((ahora) => {
      this.cuadro = 0
      for (const [nombre, a] of [...this.animaciones]) {
        const t = Math.min(1, Math.max(0, (ahora - a.inicio) / a.duracion))
        a.paso(suave(t))
        if (t >= 1) {
          this.animaciones.delete(nombre)
          a.fin()
        }
      }
      this.dibujar()
      if (this.animaciones.size > 0) this.pedirCuadro()
    })
  }

  private dibujar() {
    if (this.destruida) return
    this.aplicarMargenes()
    this.renderer.render(this.escena, this.camara)
    const { clientWidth: ancho, clientHeight: alto } = this.contenedor
    for (const { elemento, posicion, altura } of this.marcas) {
      const p = posicion.clone().setY(this.y(altura)).project(this.camara)
      elemento.style.transform = `translate(${((p.x + 1) / 2) * ancho}px, ${((1 - p.y) / 2) * alto}px)`
    }
  }

  private aplicarMargenes() {
    const { clientWidth: ancho, clientHeight: alto } = this.contenedor
    if (!ancho || !alto) return
    const [izquierda, arriba, abajo] = [this.margenes.izquierda, this.margenes.arriba, this.margenes.abajo].map((m) => m * this.corrimiento)
    // El terreno ocupa siempre la misma fracción del lado más corto que quede libre.
    this.camara.zoom = Math.max(0.3, Math.min(ancho - izquierda, alto - arriba - abajo) / Math.min(ancho, alto))
    this.camara.setViewOffset(ancho, alto, -izquierda / 2, (abajo - arriba) / 2, ancho, alto)
  }

  private ajustarTamano() {
    const { clientWidth: ancho, clientHeight: alto } = this.contenedor
    if (!ancho || !alto) return
    this.renderer.setSize(ancho, alto, false)
    this.camara.aspect = ancho / alto
    this.camara.updateProjectionMatrix()
    this.borde.material.resolution.set(ancho, alto)
    // En el acto: esperar al próximo cuadro dejaría un parpadeo al abrir o cerrar el panel.
    this.dibujar()
  }

  private y(altura: number) {
    return (altura - this.alturaMinima) * this.exageracion * this.elevado
  }

  private actualizarTerreno() {
    const geometria = this.terreno.geometry
    const pos = geometria.attributes.position
    const color = geometria.attributes.color
    for (let i = 0; i < pos.count; i++) pos.setY(i, this.relieve ? this.y(this.alturasTerreno[i]) : 0)
    pos.needsUpdate = true
    const lado = SEGMENTOS + 1
    const pasoX = pos.getX(1) - pos.getX(0)
    const pasoZ = pos.getZ(lado) - pos.getZ(0)
    const z = this.alturasTerreno
    for (let i = 0; i < pos.count; i++) {
      const c = i % lado
      const f = Math.floor(i / lado)
      const [o, e] = [c > 0 ? i - 1 : i, c < SEGMENTOS ? i + 1 : i]
      const [n, s] = [f > 0 ? i - lado : i, f < SEGMENTOS ? i + lado : i]
      const subeAlEste = (z[e] - z[o]) / ((e - o) * pasoX)
      const subeAlSur = (z[s] - z[n]) / (((s - n) / lado) * pasoZ)
      // Luz desde el noroeste, como en los mapas. En plano vale 1 y no cambia el color de la foto.
      const luz = 1 + (subeAlEste + subeAlSur) * this.fuerzaSombra * this.elevado * 0.9
      const sombra = Math.min(1.25, Math.max(0.35, luz))
      color.setXYZ(i, sombra, sombra, sombra)
    }
    color.needsUpdate = true

    const base = -this.radio * GROSOR_BASE * this.elevado
    const pared = this.pared.geometry.attributes.position
    // Cada tramo guarda [x, y, z] de su inicio y de su fin. Se corrige en el lugar: rehacer la línea en
    // cada cuadro acumularía memoria.
    const tramos = (this.borde.geometry.attributes.instanceStart as InterleavedBufferAttribute).data
    const n = this.contorno.length
    this.contorno.forEach((_, i) => {
      const y = this.relieve ? this.y(this.alturasContorno[i]) : 0
      pared.setY(i * 2, y)
      pared.setY(i * 2 + 1, base)
      tramos.array[i * 6 + 1] = y + this.radio * 0.002
      tramos.array[((i + n - 1) % n) * 6 + 4] = y + this.radio * 0.002
    })
    tramos.needsUpdate = true
    pared.needsUpdate = true
    this.pared.visible = this.elevado > 0
  }

  /** Puntos intermedios en cada lado, para que el borde siga la forma del terreno. */
  private densificar(puntos: PuntoLocal[]): PuntoLocal[] {
    const paso = this.radio / 40
    return puntos.flatMap(([x, z], i) => {
      const [xs, zs] = puntos[(i + 1) % puntos.length]
      const partes = Math.max(1, Math.ceil(Math.hypot(xs - x, zs - z) / paso))
      return Array.from({ length: partes }, (_, k): PuntoLocal => [
        mezclar(x, xs, k / partes),
        mezclar(z, zs, k / partes),
      ])
    })
  }

  private crearPared() {
    const n = this.contorno.length
    const posiciones = new Float32Array(n * 6)
    const indices: number[] = []
    this.contorno.forEach(([x, z], i) => {
      posiciones.set([x, 0, z, x, 0, z], i * 6)
      const s = (i + 1) % n
      indices.push(i * 2, i * 2 + 1, s * 2, s * 2, i * 2 + 1, s * 2 + 1)
    })
    const geometria = new BufferGeometry()
    geometria.setAttribute('position', new BufferAttribute(posiciones, 3))
    geometria.setIndex(indices)
    return new Mesh(geometria, new MeshBasicMaterial({ color: THEME_COLORS.earthBrownDark, side: DoubleSide }))
  }
}

function estaDentro(contorno: PuntoLocal[], x: number, z: number): boolean {
  let dentro = false
  for (let i = 0, j = contorno.length - 1; i < contorno.length; j = i++) {
    const [xi, zi] = contorno[i]
    const [xj, zj] = contorno[j]
    if (zi > z !== zj > z && x < ((xj - xi) * (z - zi)) / (zj - zi) + xi) dentro = !dentro
  }
  return dentro
}

/** Altura interpolada entre las cuatro celdas más cercanas. */
function alturaEn({ limites, filas, columnas, alturas_m }: RelieveCampo, lat: number, lon: number): number {
  const [sur, oeste, norte, este] = limites
  const f = Math.min(filas - 1, Math.max(0, ((norte - lat) / (norte - sur)) * filas - 0.5))
  const c = Math.min(columnas - 1, Math.max(0, ((lon - oeste) / (este - oeste)) * columnas - 0.5))
  const f0 = Math.min(filas - 2, Math.floor(f))
  const c0 = Math.min(columnas - 2, Math.floor(c))
  const z = (i: number, j: number) => alturas_m[i * columnas + j]
  return mezclar(
    mezclar(z(f0, c0), z(f0, c0 + 1), c - c0),
    mezclar(z(f0 + 1, c0), z(f0 + 1, c0 + 1), c - c0),
    f - f0
  )
}
