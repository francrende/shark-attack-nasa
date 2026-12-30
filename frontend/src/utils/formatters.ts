const MESES_CORTOS = [
  'ene.',
  'feb.',
  'mar.',
  'abr.',
  'may.',
  'jun.',
  'jul.',
  'ago.',
  'sep.',
  'oct.',
  'nov.',
  'dic.',
]

/**
 * Convierte una fecha ISO ('2026-11-08') a formato humano ('8 nov. 2026').
 * Nunca expone formato ISO en la interfaz (frontend/AGENTS.md, Formatos).
 */
export function formatHumanDate(isoDateStr: string): string {
  const parts = isoDateStr.split('-')
  if (parts.length !== 3) return isoDateStr

  const year = Number(parts[0])
  const monthIdx = Number(parts[1]) - 1
  const day = Number(parts[2])

  if (
    Number.isNaN(year) ||
    Number.isNaN(monthIdx) ||
    Number.isNaN(day) ||
    monthIdx < 0 ||
    monthIdx > 11
  ) {
    return isoDateStr
  }

  return `${day} ${MESES_CORTOS[monthIdx]} ${year}`
}

/**
 * Convierte una fecha ISO ('2024-11-08') a formato corto para el mapa ('8 nov.').
 */
export function formatShortHumanDate(isoDateStr: string): string {
  const parts = isoDateStr.split('-')
  if (parts.length !== 3) return isoDateStr

  const monthIdx = Number(parts[1]) - 1
  const day = Number(parts[2])

  if (
    Number.isNaN(monthIdx) ||
    Number.isNaN(day) ||
    monthIdx < 0 ||
    monthIdx > 11
  ) {
    return isoDateStr
  }

  return `${day} ${MESES_CORTOS[monthIdx]}`
}

/**
 * Formatea una anomalía porcentual como entero con signo ('−24%' o '+7%').
 */
export function formatSignedAnomalyPct(value: number): string {
  const rounded = Math.round(value)
  if (rounded > 0) return `+${rounded}%`
  if (rounded < 0) return `−${Math.abs(rounded)}%`
  return '0% (Normal)'
}

/**
 * Traduce advertencias técnicas provenientes de /telemetry, /simulate o campos
 * persistidos a lenguaje agronómico claro en español formal, sin exponer siglas
 * técnicas ni nombres internos de proveedores (ISRIC, SoilGrids, SRTM, NASA POWER).
 */
export function humanizeAgronomicWarning(rawWarning: string): string {
  const trimmed = rawWarning.trim()
  if (!trimmed) return ''

  // Patrón de grilla/referencia distante de suelo (conserva distancia en km)
  const distantSoilMatch = trimmed.match(
    /(?:perfil\s+de\s+suelo|datos?\s+de\s+suelo)(?:\s+de\s+(?:isric|soilgrids))?\s+tomado(?:s)?\s+de\s+un\s+punto\s+de\s+referencia\s+a\s+([\d.,]+)\s*km/i
  )
  if (distantSoilMatch) {
    return `Perfil de suelo tomado de un punto de referencia a ${distantSoilMatch[1]} km. La textura y la materia orgánica son aproximadas.`
  }

  // Patrón de suelo desplazado ~500 m por falta de lectura exacta en el punto
  if (/~?\s*500\s*m/i.test(trimmed) && /(suelo|soilgrids|isric)/i.test(trimmed)) {
    return 'Perfil de suelo tomado de un punto cercano (~500 m), ya que no hubo lectura exacta dentro del lote.'
  }

  // Patrón de pendiente o relieve SRTM no disponible o de modelo
  if (/pendiente\s+tomada\s+del\s+modelo\s+srtm/i.test(trimmed)) {
    return 'Pendiente calculada a partir del modelo satelital de relieve del terreno.'
  }
  if (/topograf[ií]a\s+srtm\s+no\s+disponible/i.test(trimmed)) {
    return 'No se obtuvo el relieve exacto del terreno para esta ubicación; se muestra una estimación aproximada.'
  }

  // Limpieza general de siglas técnicas y nombres de proveedores
  let sanitized = trimmed
    .replace(/\(\s*(?:ISRIC|SoilGrids|SRTM|NASA\s*POWER)[^)]*\)/gi, '')
    .replace(/\bISRIC\s+SoilGrids(?:\s+v\d+)?\b/gi, 'referencia satelital de suelos')
    .replace(/\bisric_soilgrids_v\d+(?:_vecino)?\b/gi, 'referencia satelital de suelos')
    .replace(/\bgrilla_isric\b/gi, 'referencia regional de suelos')
    .replace(/\bSoilGrids\b/gi, 'referencia satelital de suelos')
    .replace(/\bISRIC\b/gi, 'referencia satelital de suelos')
    .replace(/\b(?:opentopodata_)?srtm\s*(?:30\s*m|90\s*m)?\b/gi, 'relieve satelital del terreno')
    .replace(/\bNASA\s*POWER\b/gi, 'observación satelital')
    .replace(/\bGeoINTA\b/gi, 'referencia regional')
    .replace(/\bGWETROOT\b/gi, 'agua en las raíces')
    .replace(/\bGWETTOP\b/gi, 'humedad superficial')
    .replace(/\bsoc\b/gi, 'materia orgánica')
    .replace(/\bphh2o\b/gi, 'pH del suelo')
    .replace(/\s{2,}/g, ' ')
    .replace(/\s+([.,;:])/g, '$1')
    .replace(/\.{2,}/g, '.')
    .trim()

  if (!sanitized) return ''
  return sanitized.charAt(0).toUpperCase() + sanitized.slice(1)
}

/**
 * Combina múltiples fuentes de advertencias agronómicas, las traduce al lenguaje
 * comprensible del productor y elimina duplicados conservando el orden.
 */
export function humanizeAgronomicWarnings(
  sources: ReadonlyArray<readonly string[] | null | undefined>
): string[] {
  const seen = new Set<string>()
  const result: string[] = []

  for (const list of sources) {
    if (!Array.isArray(list)) continue
    for (const item of list) {
      if (typeof item !== 'string') continue
      const formatted = humanizeAgronomicWarning(item)
      if (!formatted) continue
      const dedupeKey = formatted.toLowerCase()
      if (!seen.has(dedupeKey)) {
        seen.add(dedupeKey)
        result.push(formatted)
      }
    }
  }

  return result
}

/** kg/ha → quintales por hectárea (1 qq = 100 kg). */
export function kgHaAQq(kg: number): number {
  return kg / 100
}

/** 3400 → "34 qq/ha" (unidad de uso en Argentina, redondeada a entero). */
export function formatQq(kg: number): string {
  return `${Math.round(kgHaAQq(kg))} qq/ha`
}

/** Rango año malo–bueno: "28–41 qq/ha". Sin rango, el esperado solo; sin dato, null. */
export function formatRangoQq(
  rinde: { esperado: number | null; anio_malo: number | null; anio_bueno: number | null } | null | undefined
): string | null {
  if (rinde?.anio_malo != null && rinde.anio_bueno != null) {
    return `${Math.round(kgHaAQq(rinde.anio_malo))}–${Math.round(kgHaAQq(rinde.anio_bueno))} qq/ha`
  }
  return rinde?.esperado != null ? formatQq(rinde.esperado) : null
}

const NUMERO_AR = new Intl.NumberFormat('es-AR', { maximumFractionDigits: 1 })
const ENTERO_AR = new Intl.NumberFormat('es-AR', { maximumFractionDigits: 0 })

/** 1234.5 → "1.234,5" (separadores argentinos, hasta 1 decimal). */
export function formatNumero(valor: number): string {
  return NUMERO_AR.format(valor)
}

/** "franco_arcilloso" → "Franco arcilloso". */
export function formatIdentificador(id: string): string {
  const limpio = id.replace(/_/g, ' ')
  return limpio.charAt(0).toUpperCase() + limpio.slice(1)
}

/** 85 → "85 mm". */
export function formatMm(mm: number): string {
  return `${ENTERO_AR.format(mm)} mm`
}

/** Monto en su moneda, sin convertir: "US$ 1.250" o "$ 980.000". */
export function formatMonto(monto: number, moneda: 'ARS' | 'USD'): string {
  return `${moneda === 'USD' ? 'US$' : '$'} ${ENTERO_AR.format(monto)}`
}

/** Saldo con signo: "+12 kg/ha" o "−70 kg/ha". */
export function formatSaldoKgHa(valor: number): string {
  const redondeado = Math.round(valor)
  if (redondeado > 0) return `+${ENTERO_AR.format(redondeado)} kg/ha`
  if (redondeado < 0) return `−${ENTERO_AR.format(Math.abs(redondeado))} kg/ha`
  return '0 kg/ha'
}

/** "2026-03" → "mar. 2026". */
export function formatMesAnio(mesIso: string): string {
  const [anio, mes] = mesIso.split('-').map(Number)
  if (!anio || !mes || mes < 1 || mes > 12) return mesIso
  return `${MESES_CORTOS[mes - 1]} ${anio}`
}

function aIso(anio: number, mes: number, dia: number): string {
  return `${anio}-${String(mes).padStart(2, '0')}-${String(dia).padStart(2, '0')}`
}

/** Fecha de hoy ("AAAA-MM-DD") en la hora del usuario. */
export function hoyIso(): string {
  const hoy = new Date()
  return aIso(hoy.getFullYear(), hoy.getMonth() + 1, hoy.getDate())
}

/** Último día del mes de una fecha: "2026-02-10" → "2026-02-28". */
export function finDeMes(fechaIso: string): string {
  const [anio, mes] = fechaIso.split('-').map(Number)
  return aIso(anio, mes, new Date(anio, mes, 0).getDate())
}

/** Cierre de los últimos meses, del actual hacia atrás. */
export function ultimosMeses(cantidad: number): string[] {
  const hoy = new Date()
  return Array.from({ length: cantidad }, (_, i) => {
    const mes = new Date(hoy.getFullYear(), hoy.getMonth() - i, 1)
    return finDeMes(aIso(mes.getFullYear(), mes.getMonth() + 1, 1))
  })
}
