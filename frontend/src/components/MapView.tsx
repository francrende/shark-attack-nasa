import { useEffect, useMemo, useRef, useState } from 'react'
import L from 'leaflet'
import {
  CircleMarker,
  MapContainer,
  Marker,
  Polygon,
  Polyline,
  TileLayer,
  Tooltip,
  useMap,
  useMapEvents,
} from 'react-leaflet'
import 'leaflet/dist/leaflet.css'
import { getFieldColorByIndex, THEME_COLORS } from '../theme/mapColors'
import type {
  Coordenadas,
  UserField,
} from '../types/api'
import {
  calculateCentroid,
  getProvinceLatLngPolygons,
  getProvincesBounds,
  isPointInProvinces,
  URL_IMAGEN_SATELITAL,
} from '../utils/geo'
import { CampoAbierto } from './campo3d/CampoAbierto'

const OUTSIDE_PROVINCE_MESSAGE =
  'El punto está fuera de las provincias seleccionadas en la Región Pampeana.'

type LatLngBoundsTuple = [[number, number], [number, number]]

const VERTEX_HANDLE_ICON = L.divIcon({
  className: 'poly-vertex-handle',
  iconSize: [14, 14],
  iconAnchor: [7, 7],
})

const MIDPOINT_HANDLE_ICON = L.divIcon({
  className: 'poly-midpoint-handle',
  html: '+',
  iconSize: [16, 16],
  iconAnchor: [8, 8],
})

export interface SearchCameraTarget {
  label: string
  coords: Coordenadas
  zoom: number
  bounds?: [[number, number], [number, number]]
  polygons?: [number, number][][][]
  requestId: number
}

interface MapViewProps {
  selectedCoords: Coordenadas
  userFields: UserField[]
  selectedFieldId: string | null
  /** Campo cuya vista 3D está abierta, o null con el mapa a la vista. */
  campoAbierto: UserField | null
  token: string | null
  editingFieldId?: string | null
  isDrawingNewField: boolean
  customPolygon: [number, number][]
  selectedProvinces: string[]
  searchTarget?: SearchCameraTarget | null
  fieldFocusRequestId?: number
  onOutsideProvinceClick?: (message: string) => void
  /** Clic sobre un campo del mapa. Elegirlo en la lista no pasa por acá. */
  onAbrirCampo: (field: UserField) => void
  onCerrarCampo: () => void
  onUpdateCustomPolygon: (
    points: [number, number][],
    centroid?: Coordenadas
  ) => void
}

function getPolygonBounds(points: [number, number][]): LatLngBoundsTuple | null {
  if (points.length < 3) return null
  let south = Infinity
  let west = Infinity
  let north = -Infinity
  let east = -Infinity
  for (const [lat, lon] of points) {
    if (lat < south) south = lat
    if (lat > north) north = lat
    if (lon < west) west = lon
    if (lon > east) east = lon
  }
  return [
    [south, west],
    [north, east],
  ]
}

function prefersReducedMotion(): boolean {
  return (
    typeof window !== 'undefined' &&
    window.matchMedia('(prefers-reduced-motion: reduce)').matches
  )
}

function MapCameraController({
  targetCoords,
  zoom,
  fitBoundsTarget,
  boundsMaxZoom,
  searchRequestId,
  fieldFocusRequestId,
  pausada,
}: {
  targetCoords: Coordenadas
  zoom: number
  /** Si está definido (búsqueda por área, campo o vista de provincias), encuadra estos bounds en lugar de volar al punto. */
  fitBoundsTarget: LatLngBoundsTuple | null
  boundsMaxZoom?: number
  searchRequestId: number
  fieldFocusRequestId: number
  /** Con un campo abierto, la cámara la maneja su vista. */
  pausada: boolean
}) {
  const map = useMap()
  // En una ref: al cerrar el campo el mapa vuelve a donde estaba, no tiene que encuadrar de nuevo.
  const enPausa = useRef(pausada)
  useEffect(() => {
    enPausa.current = pausada
  }, [pausada])
  const [[south, west], [north, east]] = fitBoundsTarget ?? [
    [0, 0],
    [0, 0],
  ]
  const hasBounds = fitBoundsTarget !== null

  useEffect(() => {
    if (enPausa.current) return
    const animate = !prefersReducedMotion()
    map.stop()
    if (hasBounds) {
      const bounds: LatLngBoundsTuple = [
        [south, west],
        [north, east],
      ]
      const pad: [number, number] =
        searchRequestId > 0 ? [20, 20] : fieldFocusRequestId > 0 ? [48, 48] : [32, 32]
      if (animate) {
        map.flyToBounds(bounds, {
          padding: pad,
          maxZoom: boundsMaxZoom,
          duration: 1.1,
        })
      } else {
        map.fitBounds(bounds, {
          padding: pad,
          maxZoom: boundsMaxZoom,
          animate: false,
        })
      }
      return
    }
    if (animate) {
      map.flyTo([targetCoords.lat, targetCoords.lon], zoom, {
        duration: 1.1,
      })
    } else {
      map.setView([targetCoords.lat, targetCoords.lon], zoom, { animate: false })
    }
  }, [
    map,
    hasBounds,
    south,
    west,
    north,
    east,
    boundsMaxZoom,
    targetCoords.lat,
    targetCoords.lon,
    zoom,
    searchRequestId,
    fieldFocusRequestId,
  ])

  return null
}

/** Leaflet no se entera de que su contenedor cambió de tamaño (el panel lateral se abre y se cierra). */
function AjusteDeTamano() {
  const map = useMap()
  useEffect(() => {
    const observador = new ResizeObserver(() => map.invalidateSize({ animate: false }))
    observador.observe(map.getContainer())
    return () => observador.disconnect()
  }, [map])
  return null
}

function MapInteractionHandler({
  isDrawingNewField,
  onMapClick,
}: {
  isDrawingNewField: boolean
  onMapClick: (lat: number, lon: number) => void
}) {
  useMapEvents({
    click(e) {
      if (isDrawingNewField) {
        onMapClick(e.latlng.lat, e.latlng.lng)
      }
    },
  })
  return null
}

export function MapView({
  selectedCoords,
  userFields,
  selectedFieldId,
  campoAbierto,
  token,
  editingFieldId = null,
  isDrawingNewField,
  customPolygon,
  selectedProvinces,
  searchTarget = null,
  fieldFocusRequestId = 0,
  onOutsideProvinceClick,
  onAbrirCampo,
  onCerrarCampo,
  onUpdateCustomPolygon,
}: MapViewProps) {
  const [mapa, setMapa] = useState<L.Map | null>(null)
  const vistaPrevia = useRef<{ centro: [number, number]; zoom: number } | null>(null)
  // Sigue presente después de cerrar, hasta que termina la animación de salida.
  const [campoEnVista, setCampoEnVista] = useState<UserField | null>(campoAbierto)
  if (campoAbierto && campoAbierto.id !== campoEnVista?.id) setCampoEnVista(campoAbierto)
  const provinceBounds = useMemo(
    () => getProvincesBounds(selectedProvinces),
    [selectedProvinces]
  )
  const provincePolygons = useMemo(
    () => getProvinceLatLngPolygons(selectedProvinces),
    [selectedProvinces]
  )

  const selectedFieldBounds = useMemo(() => {
    if (!selectedFieldId) return null
    const field = userFields.find((f) => f.id === selectedFieldId)
    return field?.polygon ? getPolygonBounds(field.polygon) : null
  }, [userFields, selectedFieldId])

  const [cameraTarget, setCameraTarget] = useState<{
    coords: Coordenadas
    zoom: number
    bounds: LatLngBoundsTuple | null
  }>({
    coords: selectedCoords,
    zoom: 13,
    bounds: null,
  })

  useEffect(() => {
    if (!isDrawingNewField && selectedFieldId) {
      setCameraTarget({
        coords: selectedCoords,
        zoom: 14,
        bounds: selectedFieldBounds,
      })
    }
  }, [
    selectedFieldId,
    selectedCoords.lat,
    selectedCoords.lon,
    selectedFieldBounds,
    isDrawingNewField,
    fieldFocusRequestId,
  ])

  useEffect(() => {
    if (editingFieldId) {
      setCameraTarget({
        coords: selectedCoords,
        zoom: 14,
        bounds: selectedFieldBounds,
      })
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [editingFieldId])



  // FRONT-39: solo el lote seleccionado tiene historial real (se pide al backend al abrir la pestaña).

  const commitPolygonPoints = (nextPoints: [number, number][]) => {
    const centroid =
      nextPoints.length > 0 ? calculateCentroid(nextPoints) : undefined
    onUpdateCustomPolygon(nextPoints, centroid)
  }

  const handleInteractiveMapClick = (lat: number, lon: number) => {
    if (!isDrawingNewField) return
    if (!isPointInProvinces(lat, lon, selectedProvinces)) {
      onOutsideProvinceClick?.(OUTSIDE_PROVINCE_MESSAGE)
      return
    }
    const roundedLat = Math.round(lat * 10000) / 10000
    const roundedLon = Math.round(lon * 10000) / 10000
    commitPolygonPoints([...customPolygon, [roundedLat, roundedLon]])
  }

  const handleMoveVertex = (
    idx: number,
    lat: number,
    lon: number,
    notifyOutside = false
  ): boolean => {
    if (!isPointInProvinces(lat, lon, selectedProvinces)) {
      if (notifyOutside) {
        onOutsideProvinceClick?.(OUTSIDE_PROVINCE_MESSAGE)
      }
      return false
    }
    const roundedLat = Math.round(lat * 10000) / 10000
    const roundedLon = Math.round(lon * 10000) / 10000
    const nextPoints = customPolygon.map((pt, pointIdx): [number, number] =>
      pointIdx === idx ? [roundedLat, roundedLon] : pt
    )
    commitPolygonPoints(nextPoints)
    return true
  }

  const handleRemoveVertex = (idx: number) => {
    if (customPolygon.length <= 3) return
    commitPolygonPoints(customPolygon.filter((_, pointIdx) => pointIdx !== idx))
  }

  const handleInsertMidpoint = (
    afterIdx: number,
    lat: number,
    lon: number
  ) => {
    if (!isPointInProvinces(lat, lon, selectedProvinces)) {
      onOutsideProvinceClick?.(OUTSIDE_PROVINCE_MESSAGE)
      return
    }
    const nextPoints = [...customPolygon]
    nextPoints.splice(afterIdx + 1, 0, [lat, lon])
    commitPolygonPoints(nextPoints)
  }

  const activeTargetCoords = searchTarget
    ? searchTarget.coords
    : cameraTarget.coords
  const activeTargetZoom = searchTarget ? searchTarget.zoom : cameraTarget.zoom
  const activeFitBounds = searchTarget
    ? searchTarget.bounds ?? null
    : selectedFieldId === null
      ? provinceBounds
      : cameraTarget.bounds
  const activeBoundsMaxZoom = searchTarget?.bounds
    ? 15
    : cameraTarget.bounds
      ? 16
      : undefined

  return (
    <div className="relative size-full">
      <div className="size-full" inert={campoEnVista !== null}>
      {/* VISOR SATELITAL LEAFLET */}
      <MapContainer
        ref={setMapa}
        center={[selectedCoords.lat, selectedCoords.lon]}
        zoom={13}
        className="z-[1] size-full"
        zoomControl={false}
        attributionControl={false}
      >
        <MapCameraController
          targetCoords={activeTargetCoords}
          zoom={activeTargetZoom}
          fitBoundsTarget={activeFitBounds}
          boundsMaxZoom={activeBoundsMaxZoom}
          searchRequestId={searchTarget?.requestId ?? 0}
          fieldFocusRequestId={fieldFocusRequestId}
          pausada={campoEnVista !== null}
        />
        <AjusteDeTamano />
        <MapInteractionHandler
          isDrawingNewField={isDrawingNewField}
          onMapClick={handleInteractiveMapClick}
        />

        {/* 1. Capa Base ("Mapa satelital" Esri WorldImagery) */}
        <TileLayer
          url={URL_IMAGEN_SATELITAL}
          maxZoom={18}
          // La vista 3D reutiliza estas imágenes: pedidas igual, salen de la caché del navegador.
          crossOrigin="anonymous"
        />

        {/* 2. Etiquetas de Localidades y Caminos */}
        <TileLayer
          url="https://server.arcgisonline.com/ArcGIS/rest/services/Reference/World_Boundaries_and_Places/MapServer/tile/{z}/{y}/{x}"
          opacity={0.75}
          maxZoom={18}
        />

        {/* 3. Contornos de las provincias seleccionadas (no bloquean los clics del mapa) */}
        {provincePolygons.length > 0 && (
          <Polygon
            positions={provincePolygons}
            pathOptions={{
              color: THEME_COLORS.primary,
              weight: 2.5,
              fillColor: THEME_COLORS.primary,
              fillOpacity: 0.05,
              interactive: false,
            }}
          />
        )}

        {/* 4. Campos del Usuario desde la Base de Datos */}
        {userFields.map((field, idx) => {
          if (field.id === editingFieldId) return null
          const isSelected = !isDrawingNewField && field.id === selectedFieldId
          // Al dibujar, un clic sobre un lote vecino marca una esquina. Leaflet solo lee `interactive` al
          // crear la capa: por eso también cambia la key.
          const clave = `${field.id}-${isDrawingNewField ? 'fijo' : 'activo'}`
          const { hex: fieldColor } = getFieldColorByIndex(idx)

          // Con la vista abierta se ve la foto del campo sin color encima, igual que en el 3D.
          const enVista = field.id === campoEnVista?.id
          const fillOpacity = enVista ? 0 : campoEnVista ? 0.08 : isSelected ? 0.65 : 0.24

          const tooltipContent = (
            <Tooltip sticky direction="top">
              <div className="text-sm font-semibold text-primary">{field.nombre}</div>
              <div className="text-xs text-foreground tabular-nums">
                {field.hectareas !== null
                  ? `${Math.round(field.hectareas)} ha`
                  : 'Superficie sin cargar'}
                {field.departamento_nombre && ` · ${field.departamento_nombre}`}
              </div>
            </Tooltip>
          )

          if (field.polygon && field.polygon.length >= 3) {
            return (
              <Polygon
                key={clave}
                interactive={!isDrawingNewField}
                positions={field.polygon}
                pathOptions={{
                  color: fieldColor,
                  weight: isSelected ? 3.5 : 2,
                  fillColor: fieldColor,
                  fillOpacity,
                }}
                eventHandlers={{
                  click: () => onAbrirCampo(field),
                }}
              >
                {tooltipContent}
              </Polygon>
            )
          }

          return (
            <CircleMarker
              key={clave}
              interactive={!isDrawingNewField}
              center={[field.lat, field.lon]}
              radius={isSelected ? 10 : 7}
              pathOptions={{
                color: fieldColor,
                weight: isSelected ? 3 : 2,
                fillColor: fieldColor,
                fillOpacity: 0.75,
              }}
              eventHandlers={{
                click: () => onAbrirCampo(field),
              }}
            >
              {tooltipContent}
            </CircleMarker>
          )
        })}

        {/* 5. Polígono en Delimitación para Nuevo Campo */}
        {isDrawingNewField && customPolygon.length > 0 && (
          <>
            {customPolygon.length >= 3 ? (
              <Polygon
                positions={customPolygon}
                pathOptions={{
                  color: THEME_COLORS.heatSoil,
                  weight: 3,
                  dashArray: '6 6',
                  fillColor: THEME_COLORS.heatSoil,
                  fillOpacity: 0.28,
                }}
              />
            ) : (
              <Polyline
                positions={customPolygon}
                pathOptions={{
                  color: THEME_COLORS.heatSoil,
                  weight: 3,
                  dashArray: '6 6',
                }}
              />
            )}

            {customPolygon.map(([lat, lon], idx) => (
              <Marker
                key={`poly-vertex-${idx}`}
                position={[lat, lon]}
                icon={VERTEX_HANDLE_ICON}
                draggable
                eventHandlers={{
                  click: (e) => {
                    L.DomEvent.stopPropagation(e)
                  },
                  drag: (e) => {
                    const pos = e.target.getLatLng()
                    handleMoveVertex(idx, pos.lat, pos.lng)
                  },
                  dragend: (e) => {
                    const pos = e.target.getLatLng()
                    const moved = handleMoveVertex(idx, pos.lat, pos.lng, true)
                    if (!moved && customPolygon[idx]) {
                      e.target.setLatLng(customPolygon[idx])
                    }
                  },
                  contextmenu: (e) => {
                    L.DomEvent.stopPropagation(e)
                    handleRemoveVertex(idx)
                  },
                }}
              >
                <Tooltip direction="top">
                  {customPolygon.length > 3
                    ? `Esquina #${idx + 1} · Arrastrar o clic derecho para quitar`
                    : `Esquina #${idx + 1} · Arrastrar para ajustar`}
                </Tooltip>
              </Marker>
            ))}

            {customPolygon.length >= 3 &&
              customPolygon.map(([lat, lon], idx) => {
                const [nextLat, nextLon] =
                  customPolygon[(idx + 1) % customPolygon.length]
                const midLat = Math.round(((lat + nextLat) / 2) * 10000) / 10000
                const midLon = Math.round(((lon + nextLon) / 2) * 10000) / 10000
                return (
                  <Marker
                    key={`poly-mid-${idx}`}
                    position={[midLat, midLon]}
                    icon={MIDPOINT_HANDLE_ICON}
                    eventHandlers={{
                      click: (e) => {
                        L.DomEvent.stopPropagation(e)
                        handleInsertMidpoint(idx, midLat, midLon)
                      },
                    }}
                  >
                    <Tooltip direction="top">Agregar esquina</Tooltip>
                  </Marker>
                )
              })}
          </>
        )}

        {/* 6. Límites o marcador de ubicación buscada */}
        {searchTarget && !isDrawingNewField && searchTarget.polygons?.length ? (
          <Polygon
            positions={searchTarget.polygons}
            pathOptions={{
              color: THEME_COLORS.terracottaDark,
              weight: 2.5,
              dashArray: '6 5',
              fillColor: THEME_COLORS.terracotta,
              fillOpacity: 0.08,
              interactive: false,
            }}
          />
        ) : null}

        {searchTarget && !isDrawingNewField && (
          <CircleMarker
            center={[searchTarget.coords.lat, searchTarget.coords.lon]}
            radius={searchTarget.polygons?.length ? 5 : 7}
            interactive={false}
            pathOptions={{
              color: THEME_COLORS.terracottaDark,
              weight: 2.5,
              fillColor: THEME_COLORS.bg,
              fillOpacity: 0.95,
            }}
          >
            <Tooltip permanent direction="top" offset={[0, -8]}>
              <span className="text-xs font-semibold text-foreground">{searchTarget.label}</span>
            </Tooltip>
          </CircleMarker>
        )}

      </MapContainer>
      </div>
      {mapa && campoEnVista && (
        <CampoAbierto
          key={campoEnVista.id}
          mapa={mapa}
          campo={campoEnVista}
          token={token}
          color={getFieldColorByIndex(userFields.findIndex((f) => f.id === campoEnVista.id)).hex}
          cerrando={campoAbierto === null}
          vistaPrevia={vistaPrevia}
          onVolver={onCerrarCampo}
          onCerrado={() => setCampoEnVista(null)}
        />
      )}
    </div>
  )
}
