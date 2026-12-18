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

## Fuera de alcance

- Leer PDFs o fotos.
- Editar celdas una por una en la vista previa (se corrige el archivo y se vuelve a subir).
