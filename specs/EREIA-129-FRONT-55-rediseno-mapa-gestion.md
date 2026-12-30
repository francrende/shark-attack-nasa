# FRONT-55: Rediseño del mapa y de Gestión, con PDF y lluvias por día, semana o mes

- **Issue:** EREIA-129 (Multica)
- **Módulos:** FRONT | BACK
- **Depende de:** ML-30 (EREIA-120), FRONT-51 (EREIA-122)
- **Relacionado:** FRONT-50 (EREIA-121), FRONT-53 (EREIA-126), FRONT-54 (EREIA-127)

> La spec dice qué hay que lograr y cómo verificarlo. No lleva estado: el estado vive en el issue.

## Objetivo

Que el productor encuentre rápido qué sembrar en el mapa y tenga todos los datos del lote en Gestión, en computadora y en celular. Gestión tiene que decir qué conviene cargar, mostrar primero lo que ya se sabe por satélite y aceptar la lluvia como cada uno la mide.

## Contexto

- El front usaba CSS propio en `App.css` y `gestion.css`; las vistas repetían avisos, tablas y tarjetas.
- La lluvia y el agua en las raíces por mes ya se calculaban en [`historial_service.py`](../backend/services/historial_service.py), pero la API no las exponía.
- El importador ya guardaba totales mensuales de lluvia con `fuente = "total_mensual"`.

**Decisiones tomadas:**

1. Tailwind v4 y shadcn/ui, con la paleta y el logo actuales. El CSS viejo se borra a medida que se migra cada pantalla; quedan en `App.css` el ingreso, la elección de provincias y los ajustes.
2. El panel del mapa muestra solo planificación y recomendación. Info. general e Info. histórica viven en Gestión.
3. El período de una lluvia va en `fuente`, que ya es parte de la clave única (lote, fecha, fuente). Así no hace falta migrar la base.
4. Un total de lluvia ya incluye los días cargados de su período: se reparte solo lo que falta, en partes iguales. Si los días suman más que el total, valen los días.
5. De un PDF se leen las tablas con texto. Los escaneados se rechazan con un mensaje claro.

## Alcance por módulo

### BACK

- Archivos: `schemas.py`, `routers/importaciones.py`, `services/ficha_lote.py`, `services/historial_service.py`, `services/periodo_lluvia.py`, `services/importador/`, `requirements.txt`.
- Cambios:
  1. `GET /fields/{field_id}/ficha` suma `carga`: qué datos del lote están cargados y para qué sirve cada uno que falta.
  2. `GET /historial` suma `ultimos_meses`: lluvia y agua en las raíces de los últimos 12 meses, con lo normal de cada mes en los años anteriores.
  3. Lluvias: `fuente` acepta `total_semanal` (los 7 días que terminan en la fecha) y `total_mensual` (el mes de la fecha). Los resúmenes de la ficha no cuentan dos veces un mismo día.
  4. El importador acepta PDF, y la columna "Medición" entiende "semanal" y "mensual".
- Todos los campos nuevos son aditivos.

### FRONT

- Archivos: `src/App.tsx`, `src/components/`, `src/gestion/`, `src/index.css`, `src/App.css`, `src/types/api.ts`, configuración de Vite y TypeScript, `components.json`.
- Cambios:
  1. Componentes base en `src/components/ui/` y propios compartidos (`Aviso`, `Seccion`, `Medidor`, `Selector`, `EstadoVacio`).
  2. Mapa: barra de lotes, panel lateral en escritorio y panel deslizable en celular. La campaña vigente viene elegida.
  3. Gestión: pestañas de la ficha, con "Qué conviene cargar" en el resumen.
  4. Humedad y lluvias: primero el dato satelital, después la lluvia medida, comparada mes a mes con el satélite, y el formulario por día, semana o mes.
  5. Capa de carga mientras se verifica la sesión, y un aviso con reintento si una vista falla al dibujarse.
  6. Los campos nuevos de la API son opcionales: el front funciona con un backend anterior.
- Reglas de diseño para agentes en `.cursor/rules/` y `frontend/AGENTS.md`.

## Criterios de aceptación

- [ ] El logo y la paleta no cambian.
- [ ] El panel del mapa no muestra Info. general ni Info. histórica; Gestión sí.
- [ ] Ninguna vista tiene desborde horizontal a 360 px de ancho.
- [ ] "Humedad y lluvias" muestra el dato satelital antes que lo medido y aclara que es un valor de la zona.
- [ ] Se puede cargar una lluvia por día, por semana y por mes; cargar de nuevo el mismo período la reemplaza.
- [ ] Un mes con días cargados y con su total no suma los dos.
- [ ] Si el servicio satelital no responde, la pestaña muestra un aviso y lo cargado por el productor sigue visible.
- [ ] Un PDF con tablas de texto llega a la vista previa; uno escaneado se rechaza con un mensaje claro.

## Cómo verificar

```bash
cd backend && python -m pytest -q
cd frontend && npm run build && npm run lint
```

En el navegador, con el backend de esta rama: recorrer las pestañas de Gestión en escritorio y a 360 px, cargar una lluvia de cada período e importar un PDF real de laboratorio. La base hosteada es la de producción: usar un lote de prueba y borrar lo cargado.

## Fuera de alcance

- Leer PDF escaneados.
- Registros de lluvia de más de 500 mm: el tope de la tabla no cambia.
- Migrar a Tailwind el ingreso, la elección de provincias y los ajustes.
