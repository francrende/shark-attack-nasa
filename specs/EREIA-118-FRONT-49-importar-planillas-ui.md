# FRONT-49: Importar planillas desde la UI

- **Issue:** EREIA-118 (Multica) — sub-issue de BACK-36 (EREIA-114)
- **Módulos:** FRONT
- **Depende de:** BACK-38, FRONT-48

> La spec dice qué hay que lograr y cómo verificarlo. No lleva estado: el estado vive en el issue.

## Objetivo

Que el productor suba un Excel o CSV desde Gestión, vea cómo lo interpretó el sistema, corrija lo que haga falta y confirme. Y que pueda ver y deshacer sus importaciones.

## Contexto

- Endpoints de BACK-38: `POST /importaciones/vista-previa`, `POST /importaciones/{id}/confirmar`, `DELETE /importaciones/{id}`, `GET /importaciones`, `GET /importaciones/plantillas/{tipo}`.
- Vista y ficha del lote de FRONT-48.

## Alcance por módulo

### FRONT

- Archivos: `frontend/src/gestion/importar/` (nuevo), `frontend/src/services/gestionClient.ts`, `frontend/src/types/api.ts`.
- Cambios:
  1. **Botón "Importar planilla"** en la vista de gestión (para varios lotes, si la planilla trae una columna de lote) y en la ficha de un lote (para ese lote).
  2. **Subida:** arrastrar o elegir archivo, con los límites (5 MB, `.xlsx` o `.csv`) avisados antes de subir.
  3. **Vista previa:** qué entendió el sistema ("Análisis de suelo, 14 filas, lote San Martín"), una tabla con las columnas originales y, arriba de cada una, a qué dato se asignó, con un selector para cambiarlo o descartarla ("Guardar como dato extra"). Filas con error resaltadas con su motivo. Si hay varias hojas, una pestaña por hoja.
  4. **Confirmar:** muestra cuántas filas se van a guardar y cuántas tienen error, y al terminar lleva a la ficha del lote.
  5. **Historial de importaciones:** archivo, fecha, tipo, filas guardadas y botón "Deshacer" con confirmación.
  6. **Descargar plantillas** de cada tipo.

## Criterios de aceptación

- [ ] Se puede importar cada planilla de ejemplo de BACK-38 corrigiendo el mapeo desde la vista previa.
- [ ] Cambiar el destino de una columna se refleja en la confirmación.
- [ ] Deshacer una importación saca sus datos de la ficha sin recargar la página.
- [ ] Sin siglas técnicas en la UI.
- [ ] `npm run build && npm run lint` en verde.

## Cómo verificar

```bash
cd frontend && npm run build && npm run lint
```

Manual: con el backend local, importar `backend/services/importador/ejemplos/*`, corregir una columna, confirmar, ver los datos en la ficha y deshacer.

## Decisiones tomadas en la implementación

- El importador se abre dentro de Gestión, en el lugar de la ficha (sin ventana emergente ni ruta nueva): desde el botón «Importar planilla» de la lista de lotes (varios lotes) o del encabezado de la ficha (ese lote). Al volver a la ficha, esta se vuelve a cargar, así lo importado o deshecho se ve sin recargar la página.
- La tabla de columnas muestra, por columna, el selector de destino, el encabezado original y hasta tres valores de ejemplo. Las columnas asignadas por parecido (confianza menor a 1) se resaltan. Un destino ya usado en otra columna aparece deshabilitado.
- Debajo, «Así se va a guardar» muestra las primeras filas ya convertidas, y después la lista de filas con error con su motivo.
- Cada cambio (tipo, columna, lote, valores para todas las filas, incluir hoja) llama a `POST /importaciones/{id}/revisar` y redibuja con la respuesta. Los campos de texto se aplican al salir del campo.
- «Datos para todas las filas» muestra los datos obligatorios que faltan y los que se dedujeron del encabezado (por ejemplo, moneda), editables.
- Al confirmar se muestra el resultado (registros por tipo, filas con error, avisos) con «Deshacer esta importación», «Importar otra planilla» y «Ver el lote».
- La subida multipart y la descarga de plantillas usan `fetch` en `gestionClient.ts`; para eso `authClient.ts` exporta `urlBackend` y `parseErrorMessage`.
- Sin verificación en navegador en esta entrega: build y lint en verde; el flujo de la API está cubierto por los tests de BACK-38.

## Fuera de alcance

- Leer PDFs o fotos.
- Editar celdas una por una en la vista previa (se corrige el archivo y se vuelve a subir).
