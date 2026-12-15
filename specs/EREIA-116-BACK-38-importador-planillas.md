# BACK-38: Importador de planillas Excel y CSV

- **Issue:** EREIA-116 (Multica) — sub-issue de BACK-36 (EREIA-114)
- **Módulos:** BACK
- **Depende de:** BACK-34, BACK-37 (las tablas destino)

> La spec dice qué hay que lograr y cómo verificarlo. No lleva estado: el estado vive en el issue.

## Objetivo

Que el productor suba las planillas que ya tiene (del laboratorio, del pluviómetro, del contador, de su planilla de labores) y el sistema las convierta en registros del lote, sin obligarlo a pasarlas a un formato nuestro. Nada se guarda sin que el usuario vea la vista previa y confirme, y toda importación se puede deshacer.

## Contexto

- Decisión de la épica: **detecta y confirmás**, sin IA ([`EREIA-114-BACK-36-modulo-gestion.md`](EREIA-114-BACK-36-modulo-gestion.md)).
- Tablas destino: `labores` (BACK-34), `analisis_suelo`, `mediciones_humedad`, `lluvias`, `gastos` y `registros` (BACK-37).
- `pandas` ya está en `backend/requirements.txt`; falta `openpyxl` para leer `.xlsx`.
- Formatos argentinos frecuentes: coma decimal y punto de miles, fechas `dd/mm/aaaa`, unidades en el encabezado ("P (ppm)", "Lluvia mm"), encabezado que no está en la primera fila, varias hojas, columnas por mes en las planillas de lluvia.

## Alcance por módulo

### BACK

- Archivos: `backend/services/importador/` (nuevo: `lectura.py`, `deteccion.py`, `sinonimos.py`, `normalizacion.py`, `plantillas.py`, `ejemplos/`), `backend/routers/importaciones.py` (nuevo), `backend/sql/schema.sql`, `backend/schemas.py`, `backend/main.py`, `backend/requirements.txt`, tests.
- Flujo:
  1. `POST /api/v1/importaciones/vista-previa` (multipart: `archivo`, `field_id` opcional, `tipo` opcional para forzarlo). Lee `.xlsx` o `.csv`, hoja por hoja:
     - Ubica la fila de encabezado (la primera con mayoría de celdas de texto que matchean sinónimos).
     - **Detecta el tipo** de cada hoja por los encabezados reconocidos (puntaje por tipo) y **mapea cada columna** a un campo destino por sinónimos normalizados (sin tildes, minúsculas, sin unidades). Las unidades del encabezado se usan para elegir el campo o convertir cuando la conversión es exacta.
     - Normaliza valores: números con coma o punto, fechas en varios formatos, categorías por sinónimos ("Fertilizantes" → `fertilizante`). Pasa a formato largo las planillas de lluvia con un mes por columna.
     - Asigna el lote: el `field_id` del request o, si la planilla tiene una columna "Lote" o "Campo", matchea por nombre con los lotes del usuario. Filas sin lote asignable → error de fila.
     - Las columnas sin destino van a `extra`; una hoja sin tipo reconocible se propone como `registros` con su nombre de hoja como `tipo`.
     - Guarda la importación en estado `vista_previa` (con las filas normalizadas en `jsonb`) y devuelve el tipo detectado, el mapeo (con su confianza), las primeras filas normalizadas y los errores por fila.
  2. `POST /api/v1/importaciones/{id}/confirmar`, con el mapeo corregido por el usuario si lo cambió: re-normaliza con ese mapeo, inserta las filas válidas con `importacion_id` y pasa a `confirmada`. Las filas con error no se insertan y quedan informadas.
  3. `DELETE /api/v1/importaciones/{id}` → deshace: borra lo insertado (cascade por `importacion_id`) y pasa a `deshecha`.
  4. `GET /api/v1/importaciones` (historial) y `GET /api/v1/importaciones/plantillas/{tipo}` (descarga `.xlsx` con encabezados, una fila de ejemplo y una hoja de instrucciones).
- Tabla `importaciones`: `user_id`, `archivo_nombre`, `tipo`, `hoja`, `estado` en (`vista_previa`, `confirmada`, `deshecha`), `mapeo jsonb`, `filas jsonb`, `filas_ok`, `filas_error`, `errores jsonb`, `created_at`. Las vistas previas no confirmadas se borran a las 24 h.
- Límites: 5 MB por archivo y 5.000 filas por hoja; `.xls` viejo y archivos con macros se rechazan con un mensaje que sugiere guardarlos como `.xlsx`.
- Los sinónimos viven en `sinonimos.py` como datos (un diccionario por campo destino), para sumar variantes sin tocar la lógica.
- `ejemplos/`: planillas de ejemplo anonimizadas (laboratorio, lluvias por mes, gastos, labores) que se usan en los tests.

## Criterios de aceptación

- [ ] Cada planilla de `ejemplos/` se detecta con el tipo correcto y al menos el 90 % de sus columnas mapeadas correctamente sin intervención.
- [ ] Una planilla de lluvias con un mes por columna se convierte en un registro por día o por mes, según lo que traiga.
- [ ] Números con coma decimal y fechas `dd/mm/aaaa` se leen bien (test).
- [ ] Nada se inserta en las tablas destino hasta confirmar (test).
- [ ] Deshacer deja el lote exactamente como estaba (test).
- [ ] Ninguna columna se pierde: lo no mapeado queda en `extra` o en `registros` (test).
- [ ] Mensajes de error por fila en lenguaje de productor ("Fila 12: la fecha '31/02/2024' no existe").

## Cómo verificar

```bash
cd backend && python -m pytest services/importador -q && python -m pytest routers/test_importaciones.py -q && python -m pytest -q
```

## Fuera de alcance

- PDFs de laboratorio, fotos o interpretación con IA.
- La UI del importador (FRONT-49).
- Recordar el mapeo que corrigió un usuario para su próxima planilla (posible mejora).

## Preguntas abiertas

- ¿Hay planillas reales (anonimizadas) de productores o laboratorios para armar `ejemplos/`? Si no, se arman a partir de formatos públicos de laboratorios de suelo.
