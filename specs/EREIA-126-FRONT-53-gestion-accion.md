# FRONT-53: Gestión que lleva a la acción y sin datos crudos

- **Issue:** EREIA-126 (Multica)
- **Módulos:** FRONT
- **Depende de:** FRONT-55 (EREIA-129)

> La spec dice qué hay que lograr y cómo verificarlo. No lleva estado: el estado vive en el issue.

## Objetivo

Que en Gestión cada dato que falta lleve a cargarlo y que el productor no vea identificadores internos.

## Contexto

El rediseño de FRONT-55 ya cubre los botones de "Qué conviene cargar", el vacío de Campañas, un solo "Importar planilla", la tipografía y el selector de lotes en celular. Quedan dos puntos: el tipo de suelo se muestra como `franco_arcilloso`, y la lluvia medida se confunde con la satelital.

## Alcance por módulo

### FRONT

- Archivos: `frontend/src/gestion/FichaLote.tsx`, `frontend/src/gestion/PestanaResumen.tsx`, `frontend/src/components/TelemetryCards.tsx`, `frontend/src/utils/formatters.ts`.
- Cambios:
  1. `formatIdentificador` pasa a `utils/formatters.ts` y se usa también en la pestaña Suelo.
  2. La tarjeta del resumen dice "Lluvia medida en el lote, últimos 30 días". No se dice "pluviómetro", porque también se cargan totales por semana o por mes.

## Criterios de aceptación

- [ ] No aparece ningún identificador en snake_case en Gestión.
- [ ] Cada ítem de "Qué conviene cargar" abre el formulario o la pestaña que corresponde.
- [ ] A 390 px el contenido del lote se ve sin pasar por toda la lista de lotes.

## Cómo verificar

```bash
cd frontend && npm run build && npm run lint
```

En el navegador: pestañas Resumen y Suelo de un lote, en escritorio y a 390 px.
