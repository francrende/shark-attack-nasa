# BACK — API FastAPI, providers y Supabase

Lo global (flujo con Multica, git, estilo) está en el [`AGENTS.md`](../AGENTS.md) de la raíz. `ml/` y `services/rotation_matrix.py` son del módulo ML: ver [`ml/AGENTS.md`](ml/AGENTS.md).

## Stack

Python 3.14.5, FastAPI 0.163, Pydantic 2 + pydantic-settings, httpx (async), supabase-py 2.34 y pytest 9. Las versiones están fijadas con `==` en `requirements.txt` porque el modelo se entrenó con `scikit-learn==1.9.1` y otra versión puede no cargarlo.

## Estructura

```
main.py          app, CORS, lifespan (caché persistente, grilla de suelo, cola de reintentos) y /health (GET y HEAD)
config.py        Settings desde .env: SUPABASE_URL, SUPABASE_KEY, SUPABASE_SECRET_KEY, CACHE_PERSISTENTE, CORS_ORIGINS, ANTHROPIC_API_KEY
schemas.py       todos los modelos Pydantic de request y response (el contrato con el frontend)
routers/         endpoints, sin lógica de negocio
services/        lógica: simulation_service, datos_lote (servicio único de datos del lote), telemetry_service,
                 field_enrichment_service, reintentos_campos, seguimiento_service, historial_service, ficha_lote,
                 margen_service (margen bruto por cultivo, funciones puras),
                 actualizacion_precios (tarea diaria de precios de granos)
providers/       clientes externos y cálculo de features: nasa_power, nasa_telemetry, srtm, soilgrids, enso,
                 features, cache, cache_supabase, regional, resiliencia, supabase_client,
                 precios_granos (SIO Granos y dólar del Banco Central)
providers/data/  respaldos versionados: climatologia_pampa.json, oni.ascii.txt, suelo_lotes_ejemplo.json,
                 costos_regionales.json y departamento_a_region_costos.json (salen de generar_costos)
sql/schema.sql   esquema completo; sql/migraciones/ los cambios para bases existentes. Tablas profiles,
                 fields, campaigns, labores, registros del lote (analisis_suelo, mediciones_humedad, lluvias,
                 gastos, registros), importaciones y provider_cache, con RLS por usuario
```

## Endpoints (`/api/v1`)

- `auth`: `POST /register`, `POST /login`, `GET /me`, `PATCH /me` (nombre, email y contraseña; el email usa la secret key y la contraseña, el token del usuario; la cuenta demo, `DEMO_EMAIL`, responde 403), `PATCH /me/provinces`.
- `fields`: CRUD en `/fields` y `/fields/{id}`. Al crear o mover un campo se completan el suelo y la topografía.
- `campaigns`: CRUD en `/fields/{field_id}/campaigns` y `GET …/{campaign_id}/seguimiento`.
- `labores`: CRUD en `/fields/{field_id}/labores` y `GET /fields/{field_id}/balance-nutrientes` (cálculo en `ml/nutrientes.py`).
- Registros del lote: CRUD en `/fields/{field_id}/analisis-suelo`, `/humedad`, `/lluvias`, `/gastos` y `/registros` (una sola fábrica en `routers/registros.py`), y `GET /fields/{field_id}/ficha` con todo junto.
- Período de una lluvia (`services/periodo_lluvia.py`): va en `fuente`. `total_semanal` = los 7 días que terminan en `fecha`; `total_mensual` = el mes de `fecha`; cualquier otra fuente vale por un día. Un total ya incluye los días cargados de su período: nunca se suman los dos.
- `importaciones`: importador de planillas .xlsx/.csv y tablas de PDF en `/importaciones` (vista previa, revisar, confirmar, deshacer con `DELETE`, historial y plantillas públicas). La lógica es pura y vive en `services/importador/` (sinónimos como datos en `sinonimos.py`; `analisis.py` arma el resultado de cada hoja; `lectura_pdf.py` pasa las tablas de un PDF con texto al mismo formato y rechaza los escaneados). Las planillas de `services/importador/ejemplos/` se regeneran con `generar_ejemplos.py`. En modo `libre` (`interpretacion.py`), Claude Haiku 5.5 ve una muestra de cada hoja (encabezado y hasta 20 filas) y propone tipo, columnas y valores fijos; la conversión de los valores sigue siendo nuestra y lo que propone se valida contra `sinonimos.py`. Sin `ANTHROPIC_API_KEY` o si el modelo falla, se usa la detección por nombres de columna. Los tests inyectan un cliente falso (`get_cliente_modelo`).
- `POST /simulate`, `GET /telemetry` y `GET /historial`.

La referencia completa está en `/docs`. Los endpoints con sesión usan `Authorization: Bearer <jwt de Supabase>` y leen con el token del usuario, así que RLS filtra solo. Solo la caché y la cola de reintentos usan la secret key.

## Comandos

```bash
cd backend
python -m pytest -q                                   # suite completa, sin red
python -m pytest routers/test_simulate.py -q          # un archivo
uvicorn main:app --reload --port 8000                 # dev
python -m providers.check_nasa_power_live             # chequeos contra APIs reales (también check_srtm_live,
                                                      # check_soilgrids_live, check_features_live, check_precios_live, routers.check_simulate_live)
python -m providers.generar_precache                  # regenera respaldos de providers/data (usa red, tarda)
python -m providers.generar_costos --informe X.pdf    # costos por región, cada edición trimestral del informe
```

Producción (Render): `pip install -r requirements.txt` y `uvicorn main:app --host 0.0.0.0 --port $PORT`, con **un solo worker** porque el plan tiene 512 MB y cada worker carga el modelo.

## Patrones

- **Política de datos del lote** (`services/datos_lote.py`, el único punto de entrada para `/telemetry` y `/simulate`):
  - Suelo, materia orgánica, pendiente y elevación son fijos: se guardan en `public.fields` al crear el campo y de ahí se leen.
  - El clima histórico se guarda por celda de NASA POWER en Supabase (`provider_cache`), con `climatologia_pampa.json` como respaldo.
  - La humedad, la lluvia de 90 días y la tendencia van siempre en vivo, con caché de 6 h en memoria.
- **Resiliencia de providers:**
  - Timeout en vivo de 8 s y corte automático de 5 min tras un timeout o un 429.
  - Cascada de respaldos: suelo ISRIC → grilla ISRIC cada 100 km → GeoINTA regional. Topografía SRTM → elevación de NASA POWER → pendiente regional.
  - Todo respaldo devuelve una entrada en `advertencias`, y el campo queda con `reintentar_soilgrids` o `reintentar_srtm` en `true`.
- **Cola de reintentos** (`services/reintentos_campos.py`): reintenta cada 5 min hasta 12 veces, en modo `segundo_plano=True` (timeout largo, no toca el corte). `FieldResponse.reintento_en_curso` la refleja.
- **Precios de granos** (`services/actualizacion_precios.py`): se consultan una vez por día en segundo plano y se guardan en `provider_cache`. Ningún endpoint consulta SIO ni el Banco Central: leen con `precio_de_hoy`, que devuelve `None` si el precio tiene más de 30 días. SIO exige 6 s entre consultas.
- **Errores:** `422` para un request inválido, incluida la campaña que no corresponde a la fecha. `503` si falta un provider sin respaldo. `/simulate` nunca predice sin años análogos (da 503), mientras que `/telemetry` es tolerante y responde con aviso.
- **I/O inyectable:** providers, reloj, cliente HTTP y cliente de Supabase se pasan como parámetros para poder testear sin red.

## Gotchas

- **NASA POWER tiene de 3 a 7 días de atraso** y devuelve `-999.0` en los últimos días. Siempre se pide una ventana de 30 a 90 días y se toma el último valor válido. `-999` nunca llega al frontend.
- **`GWETROOT` y `GWETTOP` son fracciones de saturación (0–1)**, no humedad volumétrica. En la API van como porcentaje (`× 100`).
- **Imports duales:** el código importa con `try: from backend.x …` y `except ImportError: from x …`, para que funcione desde la raíz y desde `backend/`. Los routers importan como `services.x` y `providers.x`. Importar el mismo módulo con los dos nombres crea **dos singletons** (pasó con la cola de reintentos).
- **ISRIC limita a 5 llamadas por minuto** y tarda de 5 a 25 s. OpenTopoData exige 1 s entre llamadas y tiene tope diario.
- **`TestClient(app)` corre el `lifespan`.** `conftest.py` pone `CACHE_PERSISTENTE=false`; no lo saques o los tests escriben en Supabase real.
- **Golden de regresión:** `routers/data/simulate_golden_back24.json` congela la salida de `/simulate`. Si un cambio la mueve a propósito, regenerala y explicá por qué en el PR.
- **El esquema se aplica a mano en Supabase.** `schema.sql` es el esquema completo (para una base nueva). Cada cambio sobre una base existente va además en `sql/migraciones/AAAA-MM-DD-<slug>.sql`, idempotente (`if not exists`, `drop policy if exists`). El PR dice qué migración hay que correr, y el issue de Multica lleva un comentario con el archivo y en qué entornos ya se aplicó.
