# ML-30: Análisis de los 3 objetivos sin selector

- **Issue:** EREIA-120 (Multica)
- **Módulos:** ML | BACK | FRONT
- **Depende de:** —
- **Relacionado:** ML-28 (EREIA-17), que va a sumar el enfoque de mayor ganancia

> La spec dice qué hay que lograr y cómo verificarlo. No lleva estado: el estado vive en el issue.

## Objetivo

Hoy el productor tiene que elegir un objetivo (resistir el clima, cuidar el suelo o equilibrio) antes de ver la recomendación, y casi nadie sabe de antemano cuál le conviene. Con este cambio la respuesta trae los 3 enfoques a la vez: qué cultivo gana en cada uno, cuándo coinciden y qué se resigna al elegir uno u otro. La recomendación principal es la del enfoque de equilibrio.

## Contexto

- El objetivo solo cambia cómo se combinan los dos puntajes que ya se calculan: `OBJECTIVE_WEIGHTS` y `compute_hybrid_final_score` en [`backend/ml/predictor.py`](../backend/ml/predictor.py) (resiliencia 0,75/0,25, equilibrio 0,5/0,5, conservación 0,3/0,7, más la penalización por pilar crítico < 35). La inferencia del modelo no depende del objetivo, así que calcular los 3 solo suma operaciones aritméticas: no se infiere 3 veces.
- `objetivo_productor` entra por `SimulateRequest` ([`backend/schemas.py`](../backend/schemas.py)), que tiene `extra="forbid"`, y pasa por [`backend/services/simulation_service.py`](../backend/services/simulation_service.py) a `predict_and_recommend`. También pondera `comparacion_estrategias`.
- En el front, el selector está en [`SimulationControls.tsx`](../frontend/src/components/SimulationControls.tsx) con los textos de `OBJETIVOS_PRODUCTOR_META` ([`demoFields.ts`](../frontend/src/data/demoFields.ts)). El simulador sin conexión de [`apiClient.ts`](../frontend/src/services/apiClient.ts) usa los mismos pesos, y la clave de caché de [`ultimoResultado.ts`](../frontend/src/services/ultimoResultado.ts) incluye el objetivo.
- **Decisión tomada:** el enfoque de "mayor ganancia" **no** entra en esta tarea. Comparar kg/ha entre cultivos no tiene sentido (el maíz siempre rinde más kilos que la soja) y no hay precios ni costos en el sistema. Se agrega con el margen bruto de ML-28. El contrato de esta tarea tiene que permitir sumar ese cuarto enfoque sin romper nada.

## Alcance por módulo

### ML

- Archivos: `backend/ml/predictor.py`, `backend/ml/test_predictor.py`, `backend/ml/AGENTS.md`.
- Cambios:
  1. `predict_and_recommend` y `run_recommendation` dejan de recibir `objetivo_productor`. Para cada cultivo calculan el puntaje de los 3 enfoques con `compute_hybrid_final_score` (sin tocar pesos ni penalización).
  2. Cada ítem de `ranking_cultivos` suma `puntaje_por_objetivo: {resiliencia_hidroclimatica, equilibrio, conservacion_suelo}`. `score_final` sigue siendo el de equilibrio y el orden del ranking no cambia.
  3. Bloque nuevo `analisis_objetivos`: una entrada por enfoque, en el orden resiliencia, equilibrio, conservación. Cada entrada lleva `objetivo`, `cultivo` (el mejor sembrable con esos pesos, con el mismo desempate que el ranking: puntaje, después clima, después suelo), `score_final`, `riesgo`, `rinde_kg_ha` (el del cultivo, `None` si no tiene) y `es_recomendado` (si coincide con el cultivo de `recomendacion_principal`).
  4. `resumen_objetivos`: una o dos oraciones en lenguaje de productor. Si los 3 enfoques eligen el mismo cultivo, se dice ("Gana en los tres enfoques: es la opción más firme"). Si difieren, se dice qué se gana y qué se resigna (por ejemplo: "Si prioriza la conservación del suelo, conviene maíz tardío: deja 3 meses menos de suelo desnudo, con un riesgo de año malo algo mayor"). Se arma con datos que ya existen (sub-puntajes, meses de suelo desnudo, probabilidad de año malo); sin siglas.
  5. `recomendacion_principal`, la explicación y `comparacion_estrategias` usan equilibrio. Las explicaciones ya no hablan de "el objetivo elegido".
  6. Si ningún cultivo es sembrable, `analisis_objetivos` igual se arma con el mejor de cada enfoque y `es_recomendado` sigue la misma regla que hoy sigue el recomendado.
- **Dataset y versión:** sin reentrenamiento; bundle actual `ml10-magyp` 2.2.0.
- **Métrica objetivo con umbral:** ninguna métrica del modelo cambia. `ranking_cultivos` (orden y `score_final`) es idéntico al que daba hoy `objetivo_productor="equilibrio"` para las mismas entradas. `/simulate` < 1,5 s.
- **Baseline de comparación:** salida actual de `/simulate` con `objetivo_productor="equilibrio"` (golden `backend/routers/data/simulate_golden_back24.json`).

### BACK

- Archivos: `backend/schemas.py`, `backend/services/simulation_service.py`, `backend/routers/test_simulate.py`, `backend/routers/check_simulate_live.py`, `backend/routers/data/simulate_golden_back24.json`.
- Cambios:
  1. `SimulateRequest.objetivo_productor` pasa a opcional (`None` por defecto), queda marcado como obsoleto en OpenAPI (`deprecated=True`, con una descripción que lo diga) y **se ignora**. Se sigue aceptando porque el front de Vercel y el back de Render se despliegan por separado: un front viejo no tiene que recibir 422. Se borra en una tarea posterior, cuando ningún cliente lo mande.
  2. `SimulateResponse` suma `analisis_objetivos: list[AnalisisObjetivoOut]` y `resumen_objetivos: str`. `ItemRanking` suma `puntaje_por_objetivo`. El campo `objetivo` de `AnalisisObjetivoOut` es un `Literal` que hoy tiene los 3 valores y al que ML-28 le va a sumar `mayor_margen`.
  3. `simulation_service` deja de pasar el objetivo al predictor.
  4. Golden: se regenera solo para sumar los campos nuevos. El diff tiene que mostrar que los campos que ya existían no cambiaron.
- La caché de resultados ya no depende del objetivo; si alguna clave lo incluye, se saca.

### FRONT

- Archivos: `src/types/api.ts`, `src/components/SimulationControls.tsx`, `src/components/RecommendationPanel.tsx`, `src/App.tsx`, `src/services/apiClient.ts`, `src/services/ultimoResultado.ts`, `src/data/demoFields.ts`.
- Cambios:
  1. Se saca el selector de objetivo y su estado en `App.tsx`. Ya no se manda `objetivo_productor`.
  2. `RecommendationPanel` suma una tarjeta "Según qué priorice": 3 filas con los nombres de `OBJETIVOS_PRODUCTOR_META` (Seguridad frente a sequía, Equilibrio, Conservación del suelo), cada una con el cultivo, el riesgo y el rango de rinde, marcando la que coincide con la recomendación, y debajo `resumen_objetivos`. Si los 3 coinciden, una sola línea en lugar de la tabla.
  3. Los textos que decían "según el objetivo elegido" pasan a decir "con igual peso para clima y suelo" o equivalente.
  4. El simulador sin conexión de `apiClient.ts` arma `analisis_objetivos`, `resumen_objetivos` y `puntaje_por_objetivo` con las mismas reglas, para que el modo demo muestre lo mismo.
  5. La clave de `ultimoResultado.ts` deja de incluir el objetivo; los resultados guardados con la clave vieja se ignoran.
  6. Las descripciones de `OBJETIVOS_PRODUCTOR_META` se reutilizan como nombre y ayuda de cada fila.

## Criterios de aceptación

- [ ] Para las mismas entradas, `ranking_cultivos` (orden y `score_final`) es igual al de hoy con `objetivo_productor="equilibrio"`.
- [ ] La respuesta trae `analisis_objetivos` con los 3 enfoques y `resumen_objetivos` sin siglas técnicas.
- [ ] Un request que todavía manda `objetivo_productor` (con cualquiera de los 3 valores) responde 200 y da lo mismo que sin el campo.
- [ ] Hay tests para: los 3 enfoques eligen el mismo cultivo; eligen cultivos distintos; ningún cultivo es sembrable; un cultivo sin rinde (vicia) gana en conservación con `rinde_kg_ha = None`.
- [ ] La UI no tiene selector de objetivo y muestra la tarjeta "Según qué priorice", también en modo demo.
- [ ] `backend/ml/AGENTS.md` y `frontend/AGENTS.md` describen los 3 enfoques calculados a la vez.
- [ ] `/simulate` < 1,5 s.

## Cómo verificar

```bash
cd backend && python -m pytest -q
cd frontend && npm run build && npm run lint
```

Probalo a mano con `uvicorn main:app --reload` y `npm run dev`: planificá un lote de verano y otro de invierno, y revisá la tarjeta en un caso donde los enfoques coincidan y en otro donde no (un lote con pendiente o con poco carbono suele hacer ganar a otro cultivo en "Conservación del suelo"). En Swagger (`/docs`), `objetivo_productor` tiene que figurar como obsoleto.

## Fuera de alcance

- **Enfoque de mayor ganancia:** va en ML-28 (EREIA-17), con margen bruto. Además de los precios de mercado, ML-28 tiene que aprovechar los datos propios del lote cuando existan: rindes de campañas anteriores (`public.campaigns.rinde_kg_ha`, cargados a mano o con el importador de planillas) y gastos cargados (`public.gastos`, por categoría, por hectárea o por lote, en pesos o dólares). Con datos propios, el margen usa el rinde y los costos del lote; sin ellos, usa los del departamento y precios de referencia, y la UI dice cuál se usó.
- Borrar `objetivo_productor` del contrato: en una tarea posterior, cuando ningún cliente lo mande.
- Cambiar los pesos de cada enfoque o la penalización por pilar crítico.
