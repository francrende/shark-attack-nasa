# BACK-37: Registros del lote: suelo, humedad, lluvias, gastos y registro libre

- **Issue:** EREIA-115 (Multica) — sub-issue de BACK-36 (EREIA-114)
- **Módulos:** BACK
- **Depende de:** — (comparte el modelo común con BACK-34; si BACK-34 se mergea antes, reusar su patrón de router)

> La spec dice qué hay que lograr y cómo verificarlo. No lleva estado: el estado vive en el issue.

## Objetivo

Guardar los datos medidos y administrativos del lote (análisis de suelo, humedad medida, lluvias, gastos y cualquier otro registro) y exponer una **ficha del lote** que junte todo en una sola respuesta.

## Contexto

- Modelo de datos común del módulo y reglas de RLS: ver [`EREIA-114-BACK-36-modulo-gestion.md`](EREIA-114-BACK-36-modulo-gestion.md).
- El suelo estimado (SoilGrids) vive en `fields` ([`backend/sql/schema.sql`](../backend/sql/schema.sql)). Los análisis de laboratorio **no lo pisan**: son registros con fecha, y la ficha muestra los dos con su origen.
- Las unidades de laboratorio varían (P en ppm o mg/kg, nitratos en ppm o kg/ha, MO o carbono orgánico). Se guarda el valor con su unidad; no se convierte lo que necesita datos que no tenemos (por ejemplo, la densidad aparente).

## Alcance por módulo

### BACK

- Archivos: `backend/sql/schema.sql`, `backend/schemas.py`, `backend/routers/registros.py` (nuevo), `backend/routers/fields.py`, `backend/main.py`, tests.
- Tablas (además de las columnas comunes):
  - `analisis_suelo`: `profundidad_desde_cm`, `profundidad_hasta_cm`, `laboratorio`, `p_ppm`, `p_metodo` (por defecto `bray_1`), `n_nitratos_ppm`, `materia_organica_pct`, `carbono_organico_pct`, `ph`, `k_ppm`, `s_sulfatos_ppm`, `zn_ppm`, `cic_cmol_kg`, `conductividad_ds_m`. Todo opcional salvo `fecha`, con rangos razonables.
  - `mediciones_humedad`: `profundidad_desde_cm`, `profundidad_hasta_cm`, `humedad_pct`, `tipo_humedad` en (`volumetrica`, `gravimetrica`), `agua_util_mm`, `metodo` (barreno, sensor, sonda).
  - `lluvias`: `mm` (≥ 0, ≤ 500), `fuente` (por defecto `pluviometro`). Único por (`field_id`, `fecha`, `fuente`): reimportar no duplica.
  - `gastos`: `categoria` en (`semilla`, `fertilizante`, `agroquimicos`, `labores`, `cosecha`, `flete`, `comercializacion`, `arrendamiento`, `seguro`, `estructura`, `otros`), `descripcion`, `monto`, `moneda` en (`ARS`, `USD`), `por_hectarea` (bool: el monto es por ha o total del lote), `proveedor`.
  - `registros`: `tipo text` libre (por ejemplo "monitoreo de plagas", "napa"), `titulo`, `datos jsonb`.
- Endpoints, uno por tipo, con el mismo patrón (`GET` con filtros `desde`, `hasta` y `campaign_id`; `POST`; `PATCH`; `DELETE`):
  - `/api/v1/fields/{field_id}/analisis-suelo`
  - `/api/v1/fields/{field_id}/humedad`
  - `/api/v1/fields/{field_id}/lluvias`
  - `/api/v1/fields/{field_id}/gastos`
  - `/api/v1/fields/{field_id}/registros`
- Implementar el CRUD con **una sola fábrica de routers** parametrizada por tabla y schemas, no cinco copias.
- `GET /api/v1/fields/{field_id}/ficha` → `FichaLoteResponse`: datos del lote, campañas, y por cada tipo los últimos registros y un resumen (último análisis de suelo, lluvia de los últimos 30 días y de la campaña en curso, gastos por campaña y por categoría en cada moneda, cantidad de registros por tipo). Si BACK-34 ya está, incluye labores y el balance de nutrientes.

## Decisiones de implementación (2026-12-15)

- `gastos.por_hectarea` es `false` por defecto: una factura o una planilla del contador trae el total del lote.
- Cargar una lluvia con la misma fecha y fuente actualiza la existente y responde `200` (en vez de `201`).
- En un `PATCH`, los campos desconocidos se **suman** a `extra`; no reemplazan lo guardado.
- Los resúmenes de lluvia devuelven `null` y no `0` cuando no hay registros en el período: no es lo mismo no medir que no llover.
- Sin superficie del lote, los gastos se muestran solo en la forma en que se cargaron (total o por hectárea) y la ficha lo avisa.
- Los resúmenes viven en `services/ficha_lote.py` (funciones puras); la fábrica de CRUD en `routers/registros.py`.

## Criterios de aceptación

- [ ] Cada tipo se puede crear, listar, editar y borrar; un usuario no puede leer ni escribir registros de lotes ajenos (test con RLS simulada, como `test_campaigns.py`).
- [ ] Un `campaign_id` de otro lote se rechaza con `422`.
- [ ] Cargar dos veces la misma lluvia (mismo lote, fecha y fuente) no la duplica: actualiza el valor.
- [ ] `GET /ficha` devuelve todo en una sola respuesta y no llama a APIs externas.
- [ ] Los campos desconocidos van a `extra` sin error.
- [ ] `schemas.py` y `frontend/src/types/api.ts` quedan en espejo.

## Cómo verificar

```bash
cd backend && python -m pytest routers/test_registros.py -q && python -m pytest -q
```

Aplicar a mano en el SQL Editor de Supabase la parte nueva de `backend/sql/schema.sql`.

## Fuera de alcance

- Importar desde planillas (BACK-38).
- La UI (FRONT-48).
- Comparar la humedad medida contra la satelital (posible tarea de ML aparte).
- Margen bruto con precios de mercado.
