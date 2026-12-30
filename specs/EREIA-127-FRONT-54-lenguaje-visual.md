# FRONT-54: Lenguaje y visual consistentes

- **Issue:** EREIA-127 (Multica)
- **Módulos:** FRONT | BACK | ML
- **Depende de:** FRONT-55 (EREIA-129)

> La spec dice qué hay que lograr y cómo verificarlo. No lleva estado: el estado vive en el issue.

## Objetivo

Que la app se lea igual en todas las pantallas: el mismo trato, y colores que signifiquen siempre lo mismo.

## Contexto

FRONT-55 ya cubre la tipografía del panel y el encabezado en celular. En el frontend no queda voseo; quedan tres mensajes del backend que ve el productor.

## Alcance por módulo

### FRONT

- Archivos: `frontend/src/components/` (`Medidor`, `TelemetryCards`, `RecommendationPanel`, `HistoricalPanel`, `MapView`), `frontend/src/gestion/` (`PestanaHistorica`, `FichaLote`), `frontend/src/App.css`, `frontend/src/index.css`, `frontend/src/theme/mapColors.ts`, `frontend/AGENTS.md`.
- Cambios:
  1. **Barras:** el agua va en azul porque es una cantidad. El resto se pinta por nivel: verde = bueno, ocre = medio, naranja = malo.
  2. **Info. histórica:** sin campañas cargadas, un solo aviso arriba con un botón para cargarlas.
  3. **Mapa:** la etiqueta del lote dice nombre, hectáreas y partido, sin coordenadas.
  4. **Ingreso:** la pestaña activa cumple el contraste mínimo.
  5. **Selección de región:** "Disponible" va en verde oliva y "Seleccionada" en terracota.

### BACK y ML

- Archivos: `backend/services/historial_service.py`, `backend/providers/nasa_telemetry.py`, `backend/ml/rinde.py`.
- Cambios: los tres mensajes pasan de voseo o tuteo a trato formal. Los textos para desarrolladores no cambian.

## Criterios de aceptación

- [ ] No queda voseo en ningún texto que vea el productor.
- [ ] Ningún valor del panel usa tipografía monoespaciada.
- [ ] El mismo color significa lo mismo en todas las barras.
- [ ] En la selección de región se distingue lo disponible de lo seleccionado.
- [ ] A 390 px se ven completos el logo y el nombre del lote.

## Cómo verificar

```bash
cd backend && python -m pytest -q
cd frontend && npm run build && npm run lint
```

En el navegador, en escritorio y a 390 px: ingreso, mapa con un lote, Info. general e Info. histórica de un lote sin campañas.
