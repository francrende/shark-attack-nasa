import { useState } from 'react'
import { Loader2 } from 'lucide-react'
import { Skeleton } from '@/components/ui/skeleton'
import { CULTIVOS_CATALOGO } from '../data/demoFields'
import type {
  FieldCampaign,
  PerfilSuelo,
  PerfilSueloTelemetria,
  TelemetriaNasa,
  TelemetriaNasaInfo,
  TopografiaTelemetria,
} from '../types/api'
import {
  formatHumanDate,
  formatIdentificador,
  formatSignedAnomalyPct,
  humanizeAgronomicWarnings,
} from '../utils/formatters'
import { AguaSatelital } from './AguaSatelital'
import { Aviso } from './Aviso'
import { BotonDetalle } from './BotonDetalle'
import { Desplegable } from './Desplegable'
import { Medidor } from './Medidor'
import { Seccion } from './Seccion'

interface TelemetryCardsProps {
  telemetria: TelemetriaNasa | TelemetriaNasaInfo | null
  perfilSuelo: PerfilSuelo | PerfilSueloTelemetria | null
  topografia?: TopografiaTelemetria | null
  advertencias?: string[]
  latestCampaign?: FieldCampaign | null
  isLoading?: boolean
  errorMessage?: string | null
  onRetry?: () => void
  isRetryingFieldData?: boolean
}

function formatCropName(cultivoRaw: string): string {
  const meta = (
    CULTIVOS_CATALOGO as Record<string, { nombre: string } | undefined>
  )[cultivoRaw]
  if (meta?.nombre) return meta.nombre
  return formatIdentificador(cultivoRaw)
}

function formatLatestCampaign(campaign: FieldCampaign): string {
  const cropName = formatCropName(campaign.cultivo)
  const seasonLabel = campaign.campana === 'invierno' ? 'Invierno' : 'Verano'
  const dateLabel = formatHumanDate(campaign.fecha_inicio)
  const parts = [`${cropName} (${seasonLabel} · ${dateLabel})`]

  if (campaign.rinde_kg_ha !== null && campaign.rinde_kg_ha !== undefined) {
    parts.push(`Rinde: ${Math.round(campaign.rinde_kg_ha)} kg/ha`)
  }
  if (campaign.resultado_notas && campaign.resultado_notas.trim()) {
    parts.push(campaign.resultado_notas.trim())
  }

  return parts.join(' — ')
}

function formatRotationCondition(condRaw: string): string {
  const map: Record<string, string> = {
    deficit_rastrojo_por_soja:
      'Quedó poca cobertura después de la soja; conviene sumar raíces y rastrojo.',
    buena_cobertura_graminea:
      'Buena cobertura de rastrojo que ayuda a conservar la humedad.',
    suelo_enriquecido_en_nitrogeno:
      'Lote enriquecido en nitrógeno gracias al cultivo de cobertura previo.',
    alerta_extraccion_nutrientes:
      'Poca cobertura superficial; el suelo necesita reponer materia orgánica.',
    rotacion_equilibrada_oleaginosa:
      'Rotación equilibrada luego del cultivo anterior.',
  }
  return map[condRaw] ?? condRaw.replace(/_/g, ' ')
}

type NivelBarra = 'bueno' | 'medio' | 'malo'

function getHeatRiskMeaning(riesgoRaw: string): {
  label: string
  percent: number
  nivel: NivelBarra
} {
  const lower = riesgoRaw.toLowerCase()
  if (lower === 'critico' || lower === 'extremo') {
    return { label: 'Riesgo muy alto', percent: 92, nivel: 'malo' }
  }
  if (lower === 'alto') return { label: 'Riesgo alto', percent: 76, nivel: 'malo' }
  if (lower === 'medio' || lower === 'moderado') {
    return { label: 'Riesgo medio', percent: 48, nivel: 'medio' }
  }
  return { label: 'Riesgo bajo', percent: 24, nivel: 'bueno' }
}

const VAN_BEMMELEN_FACTOR = 1.724

function getOrganicMatterPct(
  perfilSuelo: PerfilSuelo | PerfilSueloTelemetria | null
): number | null {
  if (!perfilSuelo) return null
  if (
    perfilSuelo.materia_organica_g_kg !== null &&
    perfilSuelo.materia_organica_g_kg !== undefined
  ) {
    return perfilSuelo.materia_organica_g_kg / 10
  }
  if (
    perfilSuelo.carbono_organico_g_kg !== null &&
    perfilSuelo.carbono_organico_g_kg !== undefined
  ) {
    return (perfilSuelo.carbono_organico_g_kg * VAN_BEMMELEN_FACTOR) / 10
  }
  return null
}

function getOrganicMatterMeaning(moPct: number): { label: string; nivel: NivelBarra } {
  if (moPct < 2.9) return { label: 'Baja fertilidad', nivel: 'malo' }
  if (moPct < 3.5) return { label: 'Nivel medio', nivel: 'medio' }
  return { label: 'Suelo bien nutrido', nivel: 'bueno' }
}

function conUnDecimal(valor: number): string {
  return valor.toLocaleString('es-AR', { minimumFractionDigits: 1, maximumFractionDigits: 1 })
}

export function TelemetryCards({
  telemetria,
  perfilSuelo,
  topografia = null,
  advertencias = [],
  latestCampaign = null,
  isLoading = false,
  errorMessage = null,
  onRetry,
  isRetryingFieldData = false,
}: TelemetryCardsProps) {
  const [showSoilDetail, setShowSoilDetail] = useState<boolean>(false)

  const hasSoilData =
    perfilSuelo !== null &&
    ((perfilSuelo.materia_organica_g_kg !== null &&
      perfilSuelo.materia_organica_g_kg !== undefined) ||
      perfilSuelo.carbono_organico_g_kg !== null ||
      Boolean(perfilSuelo.textura_predominante) ||
      ('arcilla_pct' in perfilSuelo && perfilSuelo.arcilla_pct !== null))

  const hasAnyData =
    telemetria !== null || hasSoilData || topografia !== null || latestCampaign !== null

  if (isLoading && !hasAnyData) {
    return (
      <div aria-busy="true" aria-label="Cargando datos del campo" className="flex flex-col gap-4">
        <Skeleton className="h-12 w-full" />
        <Skeleton className="h-52 w-full" />
        <Skeleton className="h-52 w-full" />
      </div>
    )
  }

  if (!hasAnyData) {
    return (
      <Aviso onReintentar={onRetry}>
        {errorMessage || 'No fue posible obtener la información satelital del campo seleccionado.'}
      </Aviso>
    )
  }

  const radicularPct = telemetria
    ? Math.round(telemetria.indice_humedad_radicular_pct)
    : null
  const lluviaAnom =
    telemetria &&
      telemetria.anomalia_lluvia_90d_pct !== null &&
      telemetria.anomalia_lluvia_90d_pct !== undefined
      ? Math.round(telemetria.anomalia_lluvia_90d_pct)
      : null

  const moPct = getOrganicMatterPct(perfilSuelo)
  const moNormPct =
    moPct !== null ? Math.min(100, Math.round((moPct / 5.2) * 100)) : 0

  const soilPh =
    perfilSuelo && 'ph' in perfilSuelo && perfilSuelo.ph !== null
      ? perfilSuelo.ph
      : null
  const soilClay =
    perfilSuelo && 'arcilla_pct' in perfilSuelo ? perfilSuelo.arcilla_pct : null
  const soilSilt =
    perfilSuelo && 'limo_pct' in perfilSuelo ? perfilSuelo.limo_pct : null
  const soilSand =
    perfilSuelo && 'arena_pct' in perfilSuelo ? perfilSuelo.arena_pct : null
  const soilCarbon =
    perfilSuelo &&
    perfilSuelo.carbono_organico_g_kg !== null &&
    perfilSuelo.carbono_organico_g_kg !== undefined
      ? perfilSuelo.carbono_organico_g_kg
      : null

  const textureText = perfilSuelo?.textura_predominante
    ? formatIdentificador(perfilSuelo.textura_predominante)
    : null

  const heatInfo =
    telemetria?.riesgo_termico_verano
      ? getHeatRiskMeaning(telemetria.riesgo_termico_verano)
      : null
  const humanDate = telemetria
    ? formatHumanDate(telemetria.fecha_ultimo_dato_valido)
    : null

  // Resumen ejecutivo en 1 oración (< 5 segundos)
  let quickSummarySentence = 'Se muestran los datos disponibles del lote.'
  if (radicularPct !== null) {
    if (radicularPct < 38) {
      const lluviaText =
        lluviaAnom === null
          ? 'con disponibilidad reciente medida por satélite'
          : lluviaAnom < 0
            ? `por debajo del promedio (${formatSignedAnomalyPct(lluviaAnom)})`
            : 'dentro del rango normal'
      quickSummarySentence = `El lote presenta una reserva hídrica ajustada (${radicularPct}%) y precipitaciones ${lluviaText}.`
    } else {
      quickSummarySentence = textureText
        ? `El lote registra buena disponibilidad hídrica en zona radicular (${radicularPct}%) sobre suelo ${textureText.toLowerCase()}.`
        : `El lote registra buena disponibilidad hídrica en zona radicular (${radicularPct}%).`
    }
  }

  const rotationConditionText = perfilSuelo?.condicion_rotacion_previa
    ? formatRotationCondition(perfilSuelo.condicion_rotacion_previa)
    : null
  const safeAdvertencias = humanizeAgronomicWarnings([advertencias])

  const detalles: [string, string][] = []
  detalles.push([
    'Último cultivo',
    [latestCampaign ? formatLatestCampaign(latestCampaign) : null, rotationConditionText].filter(Boolean).join(' — ') ||
      'Sin último cultivo registrado en este campo.',
  ])
  const propiedades = [
    soilPh !== null ? `pH ${conUnDecimal(soilPh)}` : null,
    soilCarbon !== null ? `Carbono orgánico ${conUnDecimal(soilCarbon)} g/kg` : null,
    soilClay !== null && soilSilt !== null && soilSand !== null
      ? `Arcilla ${Math.round(soilClay)}% · Limo ${Math.round(soilSilt)}% · Arena ${Math.round(soilSand)}%`
      : null,
  ].filter(Boolean)
  if (propiedades.length > 0) detalles.push(['Propiedades del suelo', propiedades.join(' · ')])
  if (topografia) {
    detalles.push([
      'Relieve',
      `${Math.round(topografia.elevacion_m)} m sobre el nivel del mar · Pendiente ${conUnDecimal(topografia.pendiente_terreno_pct)}%`,
    ])
  }

  return (
    <>
      <div className="text-sm">
        <p className="text-base">{quickSummarySentence}</p>
        <p className="text-muted-foreground">Último dato satelital: {humanDate ?? 'no disponible'}</p>
      </div>

      {safeAdvertencias.length > 0 && (
        <Aviso>
          {safeAdvertencias.map((texto) => (
            <p key={texto}>{texto}</p>
          ))}
        </Aviso>
      )}

      <div className="grid grid-cols-1 items-start gap-5 lg:grid-cols-2">
      <Seccion titulo="Agua y lluvias">
        <AguaSatelital telemetria={telemetria} />
      </Seccion>

      <Seccion
        titulo="Calor y salud del suelo"
        accion={
          isRetryingFieldData ? (
            <Loader2 size={16} className="animate-spin text-muted-foreground" aria-label="Actualizando datos reales del lote" />
          ) : undefined
        }
      >
        <Medidor
          etiqueta="Riesgo de golpe de calor"
          lectura={heatInfo?.label ?? null}
          pct={heatInfo?.percent ?? 0}
          color={heatInfo?.nivel ?? 'medio'}
          ayuda="Días muy calurosos en el momento crítico del cultivo."
        />
        <Medidor
          etiqueta="Materia orgánica del suelo"
          lectura={moPct !== null ? `${conUnDecimal(moPct)}% · ${getOrganicMatterMeaning(moPct).label}` : null}
          pct={moNormPct}
          color={moPct !== null ? getOrganicMatterMeaning(moPct).nivel : 'medio'}
        />
        <div className="flex flex-wrap justify-between gap-x-3 border-t pt-3 text-sm">
          <span className="font-medium">Tipo de suelo</span>
          <span className={textureText ? 'font-semibold' : 'text-muted-foreground'}>
            {textureText ?? 'No disponible en este momento'}
          </span>
        </div>

        <BotonDetalle abierto={showSoilDetail} onCambiar={() => setShowSoilDetail((v) => !v)}>
          {showSoilDetail ? 'Ocultar detalle del lote' : 'Ver detalle de cobertura y suelo'}
        </BotonDetalle>
        <Desplegable abierto={showSoilDetail}>
          <dl className="flex flex-col gap-3 text-sm">
            {detalles.map(([titulo, texto]) => (
              <div key={titulo}>
                <dt className="text-muted-foreground">{titulo}</dt>
                <dd className="tabular-nums">{texto}</dd>
              </div>
            ))}
          </dl>
        </Desplegable>
      </Seccion>
      </div>
    </>
  )
}
