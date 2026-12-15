# FRONT-47: Pestañas del panel derecho y limpieza de textos

- **Issue:** EREIA-113 (Multica)
- **Módulos:** FRONT
- **Depende de:** —

> La spec dice qué hay que lograr y cómo verificarlo. No lleva estado: el estado vive en el issue.

## Objetivo

Ordenar la pantalla principal: las pestañas de sección pasan a ser parte del panel derecho y se sacan los textos que repiten el título, explican lo obvio o duplican un dato. El productor tiene que leer la respuesta de cada vista más rápido.

## Contexto

- Hoy las tres pestañas (`nav.top-nav-tabs` en [`App.tsx`](../frontend/src/App.tsx)) se dibujan como carpetas con `margin-top: -44px`, superpuestas al header. El botón de usuario es una cuarta "pestaña" a la derecha de esa fila.
- Una pestaña tipo carpeta del color del panel (`--color-folder-pane`) no se distingue bien: el contenido son tarjetas blancas (`--color-bg-card`) sobre beige.
- Con poco ancho, "Planificación de campaña" se corta con "…" (`text-overflow: ellipsis`).
- Reglas anti-clutter y de lenguaje de productor en [`frontend/AGENTS.md`](../frontend/AGENTS.md).

## Alcance por módulo

### FRONT

- Archivos: `src/App.tsx`, `src/App.css`, `src/components/SimulationControls.tsx`, `src/components/HistoricalPanel.tsx`, `src/components/RegistrarSiembraForm.tsx`, `src/data/historicalData.ts`, `frontend/AGENTS.md`.

**1. Pestañas como control segmentado dentro del panel**

- Las pestañas quedan dentro de `aside.right-analysis-pane`, arriba del contenido y sin superponerse al header.
- Estilo: control segmentado. Pista en `--color-folder-tab-inactive`; sección activa en `--color-bg-card` (el blanco de las tarjetas) con sombra suave. Foco visible.
- Los rótulos no se cortan con "…": si falta ancho, el texto pasa a dos líneas.
- La sección activa lleva `aria-current="page"`.
- Abrir el modal de usuario ya no cambia el estado visual de las pestañas.

**2. Botón de usuario en el header**

- Sale de la fila de pestañas y va al header, alineado a la derecha.
- Margen derecho mayor que el padding actual del header (24 px): el botón suma 16 px propios (40 px en total). No se toca el padding del header, que comparte la pantalla de selección de región.
- Mismo comportamiento: en demo lleva a iniciar sesión; autenticado abre la cuenta. Conserva `aria-label`.

**3. Limpieza de textos**

| Vista | Texto | Cambio | Motivo |
| :--- | :--- | :--- | :--- |
| Planificación | Tarjeta vacía "ESTRATEGIA DE ROTACIÓN" antes de planificar | Se elimina | Repite la ayuda que está junto al botón Planificar |
| Planificación | "Datos históricos cargados. Presione Planificar para ver la recomendación." | Se elimina (con datos listos no hay texto) | El botón habilitado ya lo dice |
| Planificación | "Seleccione campaña y cultivo antecesor para consultar los datos históricos." | "Seleccione campaña y cultivo antecesor." | Más corto; queda como guía del estado vacío |
| Planificación | Texto bajo "Simulación de escenarios" | Se elimina | Explica lo obvio; los deslizadores ya dicen "Más seco" / "Más lluvioso" |
| Planificación | "Necesitás conexión para simular escenarios." | "Se necesita conexión para simular escenarios." | Sin voseo |
| Planificación | "¿Ya sembraste este lote? Registrá la siembra…" | "Registre la siembra para seguir la campaña semana a semana." | Sin voseo ni pregunta |
| Histórica | Insignia con la campaña junto al título | Se elimina | La campaña ya está en la línea de tiempo |
| Histórica | Antetítulo "Campaña 2023/24" de la tarjeta de resumen | Se elimina; "(en curso)" pasa a la línea de tiempo | Tercera repetición del mismo dato |
| Histórica | Textos de ayuda de cada dato histórico | Se acortan y pierden las siglas (NASA POWER, MAGyP) y el tuteo | Siglas solo en "Ver detalle" o pie de fuente |

Info general no tiene textos redundantes que sacar: el resumen de una línea es la conclusión y el resto son métricas.

## Criterios de aceptación

- [ ] Las pestañas no se superponen al header en ningún ancho.
- [ ] La sección activa se distingue de las tarjetas y del fondo del panel.
- [ ] "Planificación de campaña" se lee completo a 1280 px, a 900 px y por debajo de 860 px.
- [ ] El botón de usuario está en el header, a la derecha, a 40 px del borde.
- [ ] Los textos de la tabla de limpieza están aplicados.
- [ ] `frontend/AGENTS.md` describe el nuevo layout.
- [ ] `npm run build` pasa y `npm run lint` no suma warnings.

## Cómo verificar

```bash
cd frontend && npm run build && npm run lint
```

En el navegador (`npm run dev`, modo demo): recorrer las tres pestañas a 1280 px, 900 px y 600 px de ancho; abrir y cerrar el menú de usuario; navegar las pestañas con Tab y verificar el foco.

## Fuera de alcance

- Los títulos `h2` de cada vista y la etiqueta del campo activo.
- Cambios de contenido en Info general y en la tarjeta de recomendación.
