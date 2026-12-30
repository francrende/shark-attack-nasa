# FRONT-48: Vista de gestión y ficha del lote

- **Issue:** EREIA-117 (Multica) — sub-issue de BACK-36 (EREIA-114)
- **Módulos:** FRONT
- **Depende de:** BACK-34, BACK-37

> La spec dice qué hay que lograr y cómo verificarlo. No lleva estado: el estado vive en el issue.

## Objetivo

Una vista de **Gestión**, separada del mapa, donde el productor ve y carga todos los datos de cada lote: la lista de sus lotes y, por cada uno, una ficha con todo lo registrado.

## Contexto

- Hoy toda la UI vive en [`frontend/src/App.tsx`](../frontend/src/App.tsx) alrededor del mapa, sin router.
- Decisión de la épica: Gestión es un módulo propio y **el mapa no cambia** en esta tarea ([`EREIA-114-BACK-36-modulo-gestion.md`](EREIA-114-BACK-36-modulo-gestion.md)).
- Endpoints: `GET /fields/{id}/ficha`, CRUD de labores (BACK-34), CRUD de análisis de suelo, humedad, lluvias, gastos y registros (BACK-37), balance de nutrientes (BACK-34).

## Alcance por módulo

### FRONT

- Archivos: `frontend/src/App.tsx` (solo la navegación entre Mapa y Gestión), `frontend/src/gestion/` (nuevo: vista, ficha, pestañas, formularios), `frontend/src/services/gestionClient.ts` (nuevo), `frontend/src/types/api.ts`.
- Cambios:
  1. **Navegación:** un control en el encabezado para pasar entre **Mapa** y **Gestión**, con la URL reflejando dónde está el usuario (`#/gestion`, `#/gestion/lotes/<id>`) para poder recargar y compartir el enlace. El módulo se carga con `lazy` para no sumar peso a la carga del mapa.
  2. **Lista de lotes:** nombre, hectáreas, cultivo actual o último, último análisis de suelo y lluvia de los últimos 30 días.
  3. **Ficha del lote**, con pestañas:
     - **Resumen:** datos del lote, campaña en curso, últimos registros de cada tipo y qué datos faltan cargar.
     - **Campañas y labores:** línea de tiempo por campaña con siembra (cultivar), labores y cosecha (rinde).
     - **Suelo:** análisis de laboratorio en el tiempo (tabla y evolución de P, MO y pH), junto al suelo estimado del lote con su origen.
     - **Humedad y lluvias:** lluvias por mes y por campaña, y las mediciones de humedad.
     - **Gastos:** por campaña y por categoría, en pesos y dólares por separado (sin convertir).
     - **Nutrientes:** el balance de N y P en lenguaje de productor ("Su lote exportó ~160 kg de N en las últimas 2 campañas y se repusieron 90"), con el aviso si no hay fertilización cargada y la sugerencia de validar con un agrónomo.
     - **Otros registros:** el registro libre, agrupado por tipo.
  4. Formularios de alta y edición para cada tipo, con validación de rangos y borrado con confirmación.
  5. Estados de vacío que expliquen qué se puede cargar y para qué sirve.

## Decisiones de implementación (2026-12-16)

- **Navegación sin router nuevo:** la vista se lee del hash (`#/gestion`, `#/gestion/lotes/<id>`) con `history.pushState`; atrás y adelante del navegador funcionan. No se sumó `react-router`.
- Al pasar a Gestión el mapa se desmonta: el lote seleccionado se conserva, pero el zoom vuelve a enfocar el lote al regresar.
- **Lista de lotes:** muestra nombre, hectáreas y departamento. El cultivo actual, el último análisis y la lluvia de 30 días por lote requerirían una ficha por lote al abrir la lista; quedan dentro de la ficha.
- **Formulario y tabla genéricos** (`gestion/FormularioRegistro.tsx`, `gestion/TablaRegistros.tsx`) que se arman desde `gestion/definiciones.ts`. Al editar se mandan solo los campos que cambiaron, para que los nutrientes calculados del catálogo se sigan recalculando.
- El registro libre se carga con tipo, título, fecha y notas; editar `datos` (jsonb) queda para el importador.
- Tamaño: el bundle inicial no creció (JS 672 kB contra 678 kB de base; CSS +0,9 %). El módulo se descarga aparte (31 kB de JS y 11 kB de CSS).

## Criterios de aceptación

- [ ] Desde el encabezado se pasa del mapa a Gestión y de vuelta, sin perder el lote seleccionado.
- [ ] La ficha de un lote muestra todos los tipos de datos cargados, y cada uno se puede crear, editar y borrar.
- [ ] Recargar en `#/gestion/lotes/<id>` vuelve a la misma ficha.
- [ ] Sin siglas técnicas en la UI (ver `frontend/AGENTS.md`).
- [ ] El tamaño del bundle inicial del mapa no crece más de un 5 % (`npm run build`).
- [ ] `npm run build && npm run lint` en verde.

## Cómo verificar

```bash
cd frontend && npm run build && npm run lint
```

Manual: con el backend local, crear un lote, cargar un dato de cada tipo desde la ficha y recargar.

## Fuera de alcance

- Importar planillas (FRONT-49).
- Sacar contenido de la vista del mapa (se decide en otro issue).
- Modo demo con datos de gestión de ejemplo (posible mejora).
