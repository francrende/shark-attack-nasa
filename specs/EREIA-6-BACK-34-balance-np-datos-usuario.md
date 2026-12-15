# BACK-34: Labores, cultivar y balance de N y P del lote

- **Issue:** EREIA-6 (Multica) — sub-issue de BACK-36 (EREIA-114)
- **Módulos:** BACK, ML
- **Depende de:** —

> La spec dice qué hay que lograr y cómo verificarlo. No lleva estado: el estado vive en el issue.

## Objetivo

Registrar las labores de cada lote (siembra, fertilización, pulverización, cosecha y otras) y calcular con ellas un balance estimado de nitrógeno y fósforo: lo que se llevaron las cosechas, menos lo que se aplicó y lo que fijó el cultivo. Así "ya hiciste un cultivo fuerte la campaña pasada" sale de los datos y no de una regla fija. Es el primer bloque del módulo de gestión y el paso más barato hacia el estado del lote de ML-28. No requiere reentrenar.

## Contexto

- `campaigns` guarda cultivo, siembra (`fecha_inicio`, desde BACK-30), cosecha (`fecha_fin`), `rinde_kg_ha` y `resultado_notas` ([`backend/sql/schema.sql`](../backend/sql/schema.sql)). La fecha de siembra **ya existe**: no hace falta una columna nueva.
- Ejemplo de magnitud: un maíz de 10 t/ha exporta del orden de 120 kg de N y 30 kg de P.
- Modelo de datos común del módulo: ver [`EREIA-114-BACK-36-modulo-gestion.md`](EREIA-114-BACK-36-modulo-gestion.md).

### Decisiones (2026-12-15)

- **La fertilización se guarda como labores, no como columnas de la campaña.** Una campaña puede tener varias aplicaciones (arranque, refertilización), cada una con su producto y su dosis. Reemplaza a `fert_n_kg_ha` y `fert_p_kg_ha` de la versión anterior de esta spec.
- **Coeficientes:** exportación en grano según IPNI (Ciampitti y García, Archivo Agronómico Nº 11, 2007), que cubre todos los cultivos extensivos con un mismo criterio. Fijación biológica de soja y vicia según trabajos de INTA. Los valores van en un archivo de datos con la cita de cada uno, para poder cambiar de fuente sin tocar código.
- **Sin fertilización cargada** no se inventa un manejo típico: el balance muestra solo lo exportado y la fijación, y la respuesta lo dice explícitamente.
- El balance se muestra en la ficha del lote del módulo de gestión (FRONT-48), no en Info general.
- La UI de carga de labores va en FRONT-48; esta tarea es solo backend y cálculo.
- **Coeficientes preliminares.** El archivo `coeficientes_nutrientes.json` arranca con valores de referencia redondeados y `"estado": "pendiente_de_verificar"`; mientras no se transcriban de las fuentes y se pase a `"verificado"`, el balance lo avisa en `advertencias`. La camelina queda sin coeficientes (se excluye con motivo).
- **Asignación de fertilizaciones sin campaña:** van a la campaña cuya siembra está más cerca, contando hasta 60 días antes de la siembra (fertilización de base) y hasta la cosecha.
- **Origen de los nutrientes** (`nutrientes_origen`): si el usuario los carga a mano no se recalculan al editar producto o dosis; si salieron del catálogo, sí.
- El alta de campañas no manda los campos vacíos, para que `cultivar` no rompa el alta si el SQL todavía no se aplicó en Supabase.

## Alcance por módulo

### BACK

- Archivos: `backend/sql/schema.sql`, `backend/schemas.py`, `backend/routers/labores.py` (nuevo), `backend/routers/campaigns.py`, `backend/routers/fields.py`, `backend/main.py`, tests.
- Cambios:
  1. `campaigns.cultivar text` (opcional), en create, update y response.
  2. Tabla `labores` con las columnas comunes del módulo, más:
     - `tipo` en (`siembra`, `fertilizacion`, `pulverizacion`, `labranza`, `riego`, `cosecha`, `otra`).
     - `producto text`, `dosis double`, `unidad` en (`kg_ha`, `l_ha`, `t_ha`, `mm`, `otra`).
     - `n_kg_ha`, `p_kg_ha`, `k_kg_ha`, `s_kg_ha` (nutriente puro aportado, opcionales, ≥ 0).
  3. Si una fertilización trae `producto` y `dosis` pero no los nutrientes, se calculan con el **catálogo de fertilizantes** (grado N-P-K-S de los productos comunes: urea, fosfato monoamónico, fosfato diamónico, superfosfato triple y simple, UAN, nitrato de amonio calcáreo, sulfato de amonio, mezclas). El P se guarda como P elemental (P₂O₅ × 0,436). Si el producto no está en el catálogo, quedan vacíos y la respuesta lo avisa.
  4. CRUD `GET/POST /api/v1/fields/{field_id}/labores`, `PATCH/DELETE /api/v1/fields/{field_id}/labores/{labor_id}`, con filtro opcional `?campaign_id=`. Si se manda `campaign_id`, tiene que ser del mismo lote.
  5. `GET /api/v1/fields/{field_id}/balance-nutrientes` → `BalanceNutrientesResponse`.

### ML

- Archivos: `backend/ml/nutrientes.py` (nuevo), `backend/ml/data/coeficientes_nutrientes.json` (nuevo), `backend/ml/test_nutrientes.py`.
- Cambios: funciones puras, sin I/O.
  - Por campaña cerrada con rinde: `exportado = rinde_t_ha × coef_grano[cultivo]`, para N y P.
  - `aplicado` = suma de `n_kg_ha` y `p_kg_ha` de las labores de fertilización de esa campaña (por `campaign_id`; si la labor no tiene campaña, se asigna a la campaña del lote cuyo período la contiene).
  - `fijado` (solo N): soja, como fracción del N absorbido (`rinde_t_ha × requerimiento_N`); vicia de cobertura, un valor típico por hectárea. Los cultivos de cobertura no exportan grano.
  - `balance = aplicado + fijado − exportado`, por campaña y acumulado de las últimas campañas (por defecto, las de los últimos 4 años).
  - La respuesta lista qué campañas no entran al cálculo y por qué (sin rinde, cultivo sin coeficiente).
- **Dataset y versión:** tabla de Ciampitti y García (2007) para extracción en grano; INTA para fijación biológica. Cada valor del JSON lleva su fuente.
- **Métrica objetivo con umbral:** el cálculo coincide con uno hecho a mano en los tests (tolerancia 0,1 kg/ha).
- **Baseline de comparación:** — (no existe un cálculo previo).

## Contrato

```text
BalanceNutrientesResponse
  field_id
  desde, hasta                      # período del acumulado
  campanas: [BalanceCampana]        # una por campaña considerada
    campaign_id, cultivo, campana, fecha_inicio, fecha_fin, rinde_kg_ha
    n_exportado, n_aplicado, n_fijado, n_balance      # kg/ha
    p_exportado, p_aplicado, p_balance                # kg/ha
    fertilizacion_cargada: bool
  acumulado: { n_balance, p_balance, n_exportado, p_exportado, n_aplicado, p_aplicado, n_fijado }
  fertilizacion_cargada: bool       # false si ninguna campaña considerada tiene fertilización
  campanas_excluidas: [{ campaign_id, cultivo, motivo }]
  explicacion: str                  # lenguaje de productor
  advertencias: [str]
  fuentes: [str]
```

## Criterios de aceptación

- [ ] Se pueden cargar labores y cultivar sin romper las campañas existentes (todo opcional; los tests actuales de campañas siguen en verde).
- [ ] Una fertilización con producto del catálogo y dosis guarda los nutrientes calculados (test: 100 kg/ha de urea → 46 kg N/ha).
- [ ] El balance de N y P de un lote con dos cosechas cargadas coincide con un cálculo a mano en un test.
- [ ] Sin fertilización cargada, la respuesta lo dice explícitamente en `fertilizacion_cargada` y en `explicacion`.
- [ ] Los coeficientes de exportación y fijación tienen su fuente citada en el archivo de datos.
- [ ] `schemas.py` y `frontend/src/types/api.ts` quedan en espejo.

## Cómo verificar

```bash
cd backend && python -m pytest ml/test_nutrientes.py routers/test_labores.py routers/test_campaigns.py -q && python -m pytest -q
```

Aplicar a mano en el SQL Editor de Supabase la parte nueva de `backend/sql/schema.sql` antes de probar contra la base real.

## Fuera de alcance

- La UI de carga de labores y del balance (FRONT-48).
- Importar labores desde planillas (BACK-38).
- Desvío propio del lote contra su departamento (pasa a ML-29).
- Usar el balance en el puntaje o en el planificador (ML-28).
- Potasio y azufre en el balance (se guardan en las labores, pero el balance es solo N y P).
