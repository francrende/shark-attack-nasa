# FRONT-51: Un solo valor real de agua en las raíces

- **Issue:** EREIA-122 (Multica)
- **Módulos:** FRONT
- **Depende de:** —

> La spec dice qué hay que lograr y cómo verificarlo. No lleva estado: el estado vive en el issue.

## Objetivo

Que el productor vea un solo porcentaje de "agua en las raíces" para su lote, y que lo rotulado como "Dato real" sea el dato satelital. Hoy, en el mismo lote, la simulación de escenarios dice 57% "Dato real", Info. General dice 47% e Info. Histórica dice 77%. Tres números para lo mismo hacen que el productor deje de creer en todos.

## Contexto

- El valor inicial del control "Agua en las raíces al sembrar" ([SimulationControls.tsx](../frontend/src/components/SimulationControls.tsx), `WhatIfPanel`) sale de `baselineResult` en [App.tsx](../frontend/src/App.tsx). `baselineResult` lo arma `generateSimulatedResponse`, una respuesta de ejemplo generada en el navegador. Es decir, el "Dato real" no es real.
- Info. General ([TelemetryCards.tsx](../frontend/src/components/TelemetryCards.tsx)) usa `simulationResult.telemetria_nasa` o `fieldTelemetry.telemetria_nasa`. Las dos son reales: `/simulate` reemplaza `telemetria_nasa` por la telemetría del lote, sin el escenario ([simulation_service.py](../backend/services/simulation_service.py), "Bloques descriptivos: dato satelital real, sin los topes del modelo ni el What-If"), y `/telemetry` sale del mismo servicio de datos del lote.
- Por eso, el sello "Escenario simulado" en Info. General es incorrecto: esos datos nunca cambian con el escenario.
- Info. Histórica ([HistoricalPanel.tsx](../frontend/src/components/HistoricalPanel.tsx)) muestra el promedio de toda una campaña pasada (`agua_raices_promedio_pct`). Es otro dato, pero se rotula igual que el actual.

## Alcance por módulo

### FRONT

- Archivos: `frontend/src/App.tsx`, `frontend/src/components/SimulationControls.tsx`, `frontend/src/components/TelemetryCards.tsx`, `frontend/src/components/HistoricalPanel.tsx`
- Cambios:
  1. Una sola telemetría real en `App.tsx` (`simulationResult?.telemetria_nasa ?? fieldTelemetry?.telemetria_nasa ?? null`). La usan Info. General y el valor inicial del control de escenarios.
  2. Sacar `baselineResult`. `generateSimulatedResponse` queda solo para el modo simulado de `apiClient`.
  3. `WhatIfPanel` recibe `aguaRaicesRealPct: number | null`. Si es `null`, el rótulo dice "Sin dato satelital" y el control arranca en 50%, sin decir "Dato real".
  4. Info. General no muestra el sello "Escenario simulado" (se saca la prop `isWhatIfActive` de `TelemetryCards`).
  5. Info. Histórica rotula el valor como "Promedio de la campaña" para no confundirlo con el dato de hoy.

## Criterios de aceptación

- [ ] Para un mismo lote, el control de escenarios, Info. General y la explicación de la recomendación muestran el mismo porcentaje de agua en las raíces.
- [ ] Ningún valor generado en el navegador aparece rotulado como "Dato real".
- [ ] Info. General no cambia ni muestra "Escenario simulado" al mover los controles.
- [ ] Info. Histórica dice "Promedio de la campaña" junto al porcentaje.

## Cómo verificar

```bash
cd frontend && npm run build && npm run lint
```

En el navegador, en modo demo: elegir un lote, planificar y comparar el porcentaje de "Agua en las raíces al sembrar" con el de Info. General. Mover "Lluvias esperadas" y volver a Info. General: el sello no aparece y los valores no cambian.

## Fuera de alcance

- Unificar "Agua en las raíces" y "Humedad para sembrar" en Info. General: son dos profundidades distintas y las dos son reales.
- Textos de la explicación con siglas: ML-32 (EREIA-124).
