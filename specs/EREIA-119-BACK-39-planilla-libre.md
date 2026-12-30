# BACK-39: Planilla libre interpretada por un modelo de lenguaje

- **Issue:** EREIA-119 (Multica)
- **Módulos:** BACK · FRONT
- **Depende de:** BACK-38 (EREIA-116), FRONT-49 (EREIA-118) · **Épica:** BACK-36 (EREIA-114)

> La spec dice qué hay que lograr y cómo verificarlo. No lleva estado: el estado vive en el issue.

## Objetivo

Que el productor suba cualquier planilla propia (gastos personales, un cuaderno de campo, un control de lo que sea) y que el sistema la entienda sin que tenga que acomodarla a nuestro formato: qué es cada hoja, qué es cada columna y a qué lote va. Lo que encaja en un dato conocido alimenta los cálculos del lote; lo demás queda guardado como información del lote. El importador estructurado queda, por ahora, solo para análisis de suelo de laboratorio.

## Contexto

- BACK-38 armó el importador: lectura (`services/importador/lectura.py`), detección por sinónimos (`deteccion.py`), conversión fila por fila con errores (`analisis.py`) y el flujo `vista-previa → revisar → confirmar → deshacer` en `routers/importaciones.py`. La detección por sinónimos funciona con formatos previsibles (un informe de laboratorio) y falla con planillas armadas a gusto de cada uno.
- `analizar_hoja` ya acepta las correcciones del usuario: `tipo`, `mapeo` (índice de columna → campo) y `valores_fijos`. Si un modelo de lenguaje propone esas mismas tres cosas, todo lo demás (conversión, validación, vista previa, guardar, deshacer) se reusa sin cambios.
- Decisiones tomadas con el equipo:
  - **Solo análisis de suelo en la pantalla del importador estructurado.** Los otros tipos se ocultan en el front; el backend los sigue soportando porque la planilla libre los usa.
  - **Destino:** si el contenido es de un tipo conocido (gastos, labores, lluvias, humedad, análisis de suelo), va a su tabla. Lo demás va a `registros` como información del lote.
  - **Modelo:** Claude Haiku 5.5 (`claude-haiku-5-5`), por costo (menos de 0,002 USD por planilla).

### Por qué el modelo propone el mapeo y no transcribe los valores

- **No inventa números:** los montos, fechas y dosis los convierte nuestro código con las reglas de siempre (coma decimal, día/mes/año, límites), y cada fila con problemas sigue diciendo por qué.
- **Costo fijo:** al modelo se le manda una muestra (encabezado y hasta 20 filas); una planilla de 5000 filas cuesta lo mismo que una de 20.
- **Seguro ante contenido malicioso:** lo que escribe el modelo se valida contra un esquema cerrado (tipos y campos que existen); un campo desconocido se descarta. El texto de las celdas es dato, nunca instrucción.

## Alcance por módulo

### BACK

- Archivos: `services/importador/interpretacion.py` (nuevo), `services/importador/test_interpretacion.py` (nuevo), `services/importador/analisis.py`, `routers/importaciones.py`, `routers/test_importaciones.py`, `schemas.py`, `requirements.txt`, `.env.example`.
- **Dependencia:** `anthropic` (SDK oficial). Clave en `ANTHROPIC_API_KEY`, solo en `backend/.env` y en Render.
- **`interpretacion.py`:**
  - `muestra_de_hoja(hoja)`: las primeras 15 filas (para encontrar el encabezado) y hasta 20 filas de datos, con hasta 30 columnas y 80 caracteres por celda. Se numeran filas y columnas tal como las ve el usuario.
  - Esquema de respuesta (Pydantic): por hoja, `tipo` (uno de `TIPOS`), `fila_encabezado`, `columnas` (índice → campo o `null`), `valores_fijos` (moneda, por hectárea, unidad, tipo y título de registro), `titulo` y `descripcion` en lenguaje de productor, `confianza` (`alta`/`media`/`baja`) y `avisos`.
  - El prompt describe los tipos y sus campos a partir de `sinonimos.CAMPOS` (etiqueta, clase, categorías válidas); no se duplica el catálogo.
  - `interpretar(hojas, cliente)` devuelve una interpretación por hoja. El cliente se inyecta para testear sin red.
  - **Validación de lo que devuelve el modelo:** tipo desconocido → `registros`; campo que no existe en ese tipo o columna fuera de rango → la columna va a datos adicionales; un campo usado dos veces → se queda la primera; valores fijos fuera de las categorías → se descartan.
  - **Si el modelo no está disponible** (sin clave, error de red, límite de uso, respuesta cortada o rechazada): se usa la detección por sinónimos de BACK-38 y se avisa «No se pudo interpretar la planilla automáticamente: se usó la detección por nombres de columna. Revise el tipo y las columnas.». La subida no falla por esto.
  - Las lluvias con un mes por columna no pasan por el modelo: ya se detectan con reglas.
- **`analisis.py`:** `analizar_hoja` acepta `fila_encabezado` (1-based) para usar la que propone el modelo en vez de buscarla.
- **`routers/importaciones.py`:**
  - `POST /vista-previa` acepta `modo` (`estructurada` por defecto, `libre`). En `libre`, después de leer el archivo se llama a `interpretar` y lo que devuelve se guarda en `ajustes` de cada hoja (`tipo`, `mapeo`, `valores_fijos`, `fila_encabezado`, `descripcion`). Desde ahí el flujo es el mismo: el usuario corrige en la vista previa, confirma y puede deshacer.
  - En `estructurada` no se llama al modelo.
  - `resumen` guarda `modo` y, por hoja, `titulo`, `descripcion` y `confianza`. No hace falta migración (es `jsonb`).
  - Cambiar el tipo de una hoja en `revisar` descarta el mapeo y los valores fijos (como en BACK-38), pero conserva la `fila_encabezado`, el título y la descripción: dónde está el encabezado no depende del tipo.
- **`schemas.py`:** `ModoImportacion`; `HojaImportacion` suma `titulo`, `descripcion` y `confianza` (opcionales); `ImportacionResponse` suma `modo`. Espejo en `frontend/src/types/api.ts`.

### FRONT

- Archivos: `src/gestion/importar/ImportarPlanilla.tsx`, `SubirArchivo.tsx`, `VistaPrevia.tsx`, `Plantillas.tsx`, `etiquetas.ts`, `src/services/gestionClient.ts`, `src/types/api.ts`, `src/gestion/gestion.css`.
- **Inicio de «Importar planilla»:** dos opciones.
  - «Análisis de suelo de laboratorio»: el flujo actual con el tipo fijo en análisis de suelo (sin selector de tipo) y solo la plantilla de análisis de suelo.
  - «Otra planilla (gastos, labores, cuaderno de campo…)»: sube con `modo=libre`. Antes de subir se muestra: «Para entender la planilla se envía una muestra de hasta 20 filas a un servicio de inteligencia artificial (Anthropic). No se guarda nada hasta que usted confirme.».
- **Vista previa en modo libre:** cada hoja muestra el título y la descripción que propuso el sistema. Si la confianza es baja, un aviso pide revisar el tipo y las columnas. El selector de tipo ofrece todos los tipos (el modelo puede equivocarse de destino).
- Textos en lenguaje de productor, sin siglas.

## Criterios de aceptación

- [ ] La pantalla de importar ofrece solo análisis de suelo como planilla estructurada, más la opción de planilla libre.
- [ ] Una planilla de gastos con un formato que la detección por sinónimos no reconoce se interpreta como gastos, con sus columnas bien asignadas, y se guarda en `gastos` al confirmar.
- [ ] Una planilla que no corresponde a ningún tipo (por ejemplo, un monitoreo de plagas) se guarda en `registros` con un tipo y un título que describen su contenido y todas sus columnas en `datos`.
- [ ] Sin `ANTHROPIC_API_KEY`, o si el modelo falla, la subida en modo libre funciona igual con la detección por sinónimos y avisa.
- [ ] Un campo o tipo inventado por el modelo se descarta; nunca llega a la base.
- [ ] Al modelo se le manda solo la muestra, nunca la planilla entera.
- [ ] Los tests no usan la red: el cliente del modelo se reemplaza por uno falso.
- [ ] `schemas.py` y `api.ts` cambian juntos.

## Cómo verificar

```bash
cd backend && python -m pytest -q
cd frontend && npm run build && npm run lint
```

A mano, con `ANTHROPIC_API_KEY` en `backend/.env`:
1. Gestión → «Importar planilla» → «Otra planilla» con `services/importador/ejemplos/campo_demo/3_gastos_soja_2025-26.csv` y `6_monitoreo_plagas.xlsx`.
2. Revisar tipo, columnas y descripción en la vista previa; confirmar; deshacer.
3. Repetir sin la clave: tiene que funcionar con el aviso.

## Decisiones tomadas en la implementación

- **Una sola llamada por archivo** (hasta 10 hojas) con `messages.parse` y el esquema `Propuesta`; esfuerzo `low`. Una planilla típica usa unos 4.800 tokens de entrada (el catálogo de campos más la muestra) y 450 de salida: unos 0,0007 USD con Haiku 5.5.
- **La clave se lee con `config.Settings`** (`ANTHROPIC_API_KEY`), como el resto de las credenciales. `conftest.py` la deja vacía para que ningún test llegue al modelo; los tests del router reemplazan `get_cliente_modelo` por un cliente falso.
- **La confianza baja** agrega un aviso al principio de la hoja; las columnas que asignó el modelo no se marcan como dudosas una por una.
- **Para `registros`**, si el modelo no propone qué se registró, se usa el título de la hoja como tipo de registro.
- **En el front**, el selector de tipo se muestra solo en modo libre («Dónde se guarda»); en el de laboratorio el tipo es fijo.

## Fuera de alcance

- PDFs, fotos o texto suelto (solo `.xlsx` y `.csv`, igual que BACK-38).
- Que el modelo lea la planilla entera o complete datos que faltan.
- Volver a mostrar los otros tipos en el importador estructurado (se decide más adelante).
- Límite de uso por usuario o facturación del modelo: se revisa si el uso crece.
