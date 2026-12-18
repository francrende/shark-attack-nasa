# BACK-36: Módulo de gestión del lote

- **Issue:** EREIA-114 (Multica) — épica
- **Módulos:** BACK | FRONT | ML
- **Depende de:** —

> La spec dice qué hay que lograr y cómo verificarlo. No lleva estado: el estado vive en el issue.

## Objetivo

Que el productor tenga **todos los datos de cada lote en un solo lugar**: campañas, labores, fertilización, análisis de suelo, humedad y lluvias medidas, gastos y cualquier otro registro propio. Los puede cargar a mano o subiendo las planillas que ya tiene (Excel o CSV), sin pasarlas a un formato nuestro. Esos datos alimentan el balance de nutrientes (BACK-34) y, más adelante, la recomendación por lote (ML-28, ML-29).

## Contexto

- Hoy el lote guarda ubicación, polígono, suelo y topografía estimados (SoilGrids, SRTM) y sus campañas: cultivo, siembra (`fecha_inicio`), cosecha (`fecha_fin`) y rinde ([`backend/sql/schema.sql`](../backend/sql/schema.sql)).
- Toda la UI vive alrededor del mapa ([`frontend/src/App.tsx`](../frontend/src/App.tsx)), con las pestañas Planificación, Info general e Histórico.
- No hay forma de cargar datos medidos por el productor (laboratorio, pluviómetro, sensores) ni costos.

### Decisiones tomadas (2026-12-15)

- **Vista separada del mapa.** Gestión es un módulo propio, con su navegación. El mapa no cambia en esta épica: qué se saca del mapa se decide después, en otro issue.
- **Importador que detecta y deja confirmar.** Reconoce el tipo de planilla y cada columna por sinónimos ("P Bray", "Fósforo (ppm)"), muestra el mapeo y una vista previa con errores por fila, y no guarda nada hasta que el usuario confirma. También hay plantillas para descargar. Sin IA en esta versión.
- **Alcance de datos:** análisis de suelo, labores y fertilización, gastos por campaña, humedad y lluvias medidas, y un **registro libre** para cualquier otro dato que tenga el productor y no entre en esos tipos. La regla es no perder ningún dato: lo que no se reconoce se guarda igual.
- **Coeficientes de nutrientes:** IPNI (Ciampitti y García) para la exportación en grano; INTA para la fijación biológica de soja y vicia. Ver BACK-34.

## Modelo de datos común

Todas las tablas nuevas siguen las mismas reglas:

- `field_id` (obligatorio) y `user_id`, con RLS igual a `campaigns` (el usuario solo ve y escribe lo suyo, y el lote tiene que ser suyo).
- `campaign_id` opcional (`on delete set null`) cuando el dato pertenece a una campaña.
- `fecha` obligatoria: todo registro se ubica en el tiempo.
- `extra jsonb not null default '{}'`: las columnas de una planilla que no tienen lugar propio se guardan acá, con su encabezado original.
- `importacion_id` opcional (`on delete cascade` desde `importaciones`): deshacer una importación borra exactamente lo que trajo.
- `notas text` y `created_at`.

| Tabla | Qué guarda | Issue |
| :--- | :--- | :--- |
| `labores` | Siembra, fertilización, pulverización, labranza, riego, cosecha y otras; producto, dosis y nutrientes aportados | BACK-34 |
| `analisis_suelo` | Resultados de laboratorio por fecha y profundidad | BACK-37 |
| `mediciones_humedad` | Humedad medida por fecha y profundidad | BACK-37 |
| `lluvias` | Registros de pluviómetro | BACK-37 |
| `gastos` | Costos por categoría, moneda y campaña | BACK-37 |
| `registros` | Registro libre: tipo de texto libre + datos `jsonb` | BACK-37 |
| `importaciones` | Cada planilla subida: archivo, tipo detectado, mapeo, estado | BACK-38 |

`campaigns` suma `cultivar` (BACK-34). La fecha de siembra ya es `fecha_inicio` desde BACK-30.

## Sub-issues y orden

| Etapa | Issue | Qué entrega |
| :--- | :--- | :--- |
| 1 | BACK-34 (EREIA-6) | Labores, cultivar y balance de N y P |
| 1 | BACK-37 (EREIA-115) | Tablas y endpoints de los demás registros, y la ficha del lote |
| 2 | BACK-38 (EREIA-116) | Importador de planillas |
| 2 | FRONT-48 (EREIA-117) | Vista de gestión y ficha del lote |
| 3 | FRONT-49 (EREIA-118) | Importar planillas desde la UI |

Cada sub-issue tiene su spec. Los contratos nuevos van en [`backend/schemas.py`](../backend/schemas.py) y su espejo en [`frontend/src/types/api.ts`](../frontend/src/types/api.ts).

## Criterios de aceptación

- [ ] Un lote muestra en una sola vista todos sus datos cargados, ordenados en el tiempo.
- [ ] Una planilla de laboratorio, una de lluvias y una de gastos reales, tal como vienen, se importan con a lo sumo correcciones de mapeo en la vista previa.
- [ ] Ninguna columna de una planilla importada se pierde: lo no reconocido queda en `extra` o en `registros`.
- [ ] Una importación se puede deshacer y el lote vuelve exactamente al estado anterior.
- [ ] Todos los textos de la UI en lenguaje de productor.

## Cómo verificar

```bash
cd backend && python -m pytest -q
cd frontend && npm run build && npm run lint
```

Manual: con un usuario de prueba, importar las planillas de ejemplo de `backend/services/importador/ejemplos/` (BACK-38) y recorrer la ficha del lote.

## Fuera de alcance

- Cambios en la vista del mapa.
- Leer PDFs de laboratorio o interpretar planillas con IA.
- Usar estos datos en el puntaje o en el modelo (ML-28, ML-29).
- Compartir un lote entre varios usuarios (asesor y productor).
