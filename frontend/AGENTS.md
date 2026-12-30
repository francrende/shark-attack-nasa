# FRONT — interfaz web (React + Leaflet)

Lo global está en el [`AGENTS.md`](../AGENTS.md) de la raíz.

## Stack

React 19, TypeScript 7 (strict), Vite 8, react-leaflet 5 + Leaflet, lucide-react y oxlint. **Tailwind v4 + shadcn/ui** (`src/components/ui/`), con los tokens en `src/index.css`. También `motion` (animaciones), `vaul` (panel deslizable), `sonner` (toasts), `@tanstack/react-table` v9 (tablas), `react-dropzone` (archivos) y `three` (vista 3D del campo, sin react-three-fiber). No sumes otras librerías de UI sin preguntar.

Antes de tocar la interfaz, leé [`ui-design.mdc`](../.cursor/rules/ui-design.mdc) (paleta y jerarquía) y [`shadcn.mdc`](../.cursor/rules/shadcn.mdc) (componentes).

## Estructura

```
src/App.tsx            shell: sesión, selección de región, campos, pestañas y estado compartido del mapa
src/components/        presentacionales: vista Mapa (MapView, BarraLotes, PanelLote, RecommendationPanel, ...)
                       y piezas compartidas (Seccion, Aviso, EstadoVacio, Selector, Medidor, Desplegable)
src/components/ui/     shadcn/ui: sin lógica de negocio
src/components/campo3d/ vista 3D de un campo: nace del mapa al hacer clic en su contorno
src/gestion/           vista Gestión: ficha del lote, tablas, formularios e importador de planillas
src/hooks/, src/lib/   useMediaQuery y cn()
src/services/          único lugar con fetch: apiClient (simulate, telemetry, historial), authClient,
                       fieldsClient, geocodeClient, ultimoResultado
src/types/api.ts       espejo exacto de backend/schemas.py
src/utils/             formatters, lenguajeProductor (textos para el productor), geo, campana
src/theme/mapColors.ts colores literales para Leaflet/SVG, espejo de los tokens CSS
src/data/              catálogos: provincias, lotes demo
```

## Comandos

```bash
cd frontend
npm run dev        # http://localhost:5173
npm run build      # tsc -b + vite build: es la verificación de tipos
npm run lint       # oxlint
```

Variables (`.env.local`, no se commitea): `VITE_API_URL` (por defecto `http://localhost:8000`), `VITE_DEMO_EMAIL` y `VITE_DEMO_PASSWORD`. Vite las incrusta en el build: en Vercel, cambiarlas requiere redeploy.

## Producto y navegación

- **Una pantalla, una respuesta:** cada vista responde su pregunta en menos de 5 segundos. Primero la conclusión, el detalle detrás de "Ver detalle".
  - **Mapa:** qué conviene sembrar. El panel lateral tiene solo el seguimiento de la campaña, la planificación, la recomendación y la simulación de escenarios, sin pestañas.
  - **Gestión:** los datos del lote. *Info. general* (clima y suelo) e *Info. histórica* (campañas desde 2006/07) son pestañas de su ficha, junto con lo que carga el productor.
- **Antes de entrar**, la pantalla *Selección de región* (5 provincias pampeanas). Se guarda en `profiles.provincias`, o solo en memoria en modo demo.
- **Layout:** el header (`AppHeader`) es común a Mapa y Gestión. En Mapa, el buscador y los lotes flotan sobre el mapa (`BarraLotes`) y el panel del lote (`PanelLote`) va a la derecha y se puede colapsar. Por debajo de 1024 px el mapa ocupa todo y el panel se abre desde abajo. Las coordenadas van en el encabezado del panel, no sobre el mapa. El estado del mapa (lote, zoom) no se resetea al planificar.
- Solo la campaña vigente está habilitada (regla en el AGENTS.md raíz).

## Diseño ("cuaderno de campo analógico-moderno")

- **Nunca hex en componentes ni CSS:** usá las variables de `src/index.css`. Leaflet y SVG leen de `src/theme/mapColors.ts`.
- **Semántica fija de color:** azul `--color-water-rain` = agua y lluvia; naranja `--color-heat-soil` = calor y suelo; verde = decisión.
  - En las barras (`Medidor`), el agua va en azul porque es una cantidad. El resto usa los colores de riesgo: verde = bueno, ocre = medio, naranja = malo.
  - `--color-primary` se usa para títulos y el cultivo recomendado.
  - `--color-action-green` solo para CTAs primarios (Planificar, Guardar campo, Nuevo campo, Iniciar sesión).
  - Los botones secundarios van en terracota, marrón o azul.
  - Para texto chico sobre crema, usá las variantes `-dark`.
- **Tipografía:** Newsreader para títulos (`--font-heading`) e Inter para la UI (`--font-sans`). Los números van con `tabular-nums`, sin fuente monoespaciada. Mínimo 14 px en el cuerpo y 12 px en cualquier texto.
- **Un solo `h2` por vista** (el nombre del lote); las secciones usan `Seccion`, sin tarjetas dentro de tarjetas. Sin preguntas en los títulos ni eyebrows que repitan el título.
- **Anti-clutter:**
  - Como mucho 3–4 métricas por tarjeta y 2 paneles flotantes sobre el mapa.
  - Ranking con top 3 + "Ver todos".
  - No repetir el mismo dato en una vista.
- **Estados siempre diseñados:**
  - Carga: skeleton con la forma final.
  - Vacío: guía + una acción.
  - Error: mensaje sin culpar al usuario + último resultado real guardado (`ultimoResultado`). **Nunca datos inventados.**
  - Dato satelital atrasado: "Último dato satelital: 8 nov.".
  - Escenario simulado activo: badge + botón para restablecer.
- **Accesibilidad:**
  - Contraste WCAG AA (uso al sol).
  - Nunca solo color: siempre texto o ícono junto al riesgo.
  - Foco visible, `aria-label` en botones de solo ícono y `aria-live="polite"` en la recomendación.
  - Respetar `prefers-reduced-motion`.

## Lenguaje de productor (obligatorio)

Español formal, sin voseo ("Seleccione", no "Tocá"). Frases de 20 palabras o menos. Las siglas técnicas solo aparecen en tooltips o "Ver detalle". Centralizá los textos en `utils/lenguajeProductor.ts` y `utils/formatters.ts`.

| Campo técnico | Etiqueta en UI |
| :--- | :--- |
| `GWETROOT` / `indice_humedad_radicular_pct` | Agua en las raíces |
| `GWETTOP` | Humedad para sembrar |
| `anomalia_lluvia_90d_pct` | Lluvias de los últimos 3 meses (contra lo normal) |
| `riesgo_termico_verano` / `T2M_MIN` | Riesgo de golpe de calor / Riesgo de heladas |
| `EVPTRNS` | Demanda de agua del ambiente |
| `soc`, `clay/sand/silt`, `phh2o` | Materia orgánica · Tipo de suelo ("Franco limoso") · Acidez del suelo (pH) |
| `S_hidroclimatico` / `S_suelo` / `score_final` | Aptitud frente al agua y el clima / Aporte al suelo y la rotación / Puntaje general |
| `analisis_objetivos` | "Según qué priorice": Seguridad frente a sequía · Equilibrio · Conservación del suelo. No se elige: se muestran los tres y el recomendado es el de equilibrio (`objetivo_productor` está obsoleto y no se manda) |
| `cultivo_anterior` / `campana` | Cultivo antecesor en el lote / Campaña fina (invierno) · gruesa (verano) |
| `simulacion_what_if` | Simulación de escenarios |
| `prob_anio_malo` | Frecuencia: "3 de cada 10 campañas" |
| `riesgo: critico` | Riesgo muy alto |

**Formatos:** porcentajes enteros ("34 %") y anomalías con signo ("−24 %"); fechas humanas ("8 nov. 2026"), nunca ISO; puntajes "72 / 100"; rinde en qq/ha; coordenadas con 3 decimales como máximo, siempre secundarias. Todo número va con su lectura ("34 % · Reserva ajustada").

## Patrones y gotchas

- **Los componentes nunca llaman a `fetch`:** todo pasa por `src/services/*`. Los campos del backend no se renombran en los tipos; se traducen solo en la capa de presentación.
- Si cambia `backend/schemas.py`, actualizá `src/types/api.ts` en el mismo PR (o en un issue enlazado).
- **CSS anterior:** `src/App.css` está en la capa `legado` y solo cubre ingreso, selección de región y ajustes. No le agregues reglas: al migrar una pantalla, borrá las suyas.
- **Leaflet y el tamaño:** `AjusteDeTamano` avisa a Leaflet cuando el panel cambia el ancho del mapa. `interactive` se lee solo al crear la capa.
- **Leaflet `pathOptions`** exige colores literales: van en `mapColors.ts`, nunca inline.
- **Vista 3D del campo (`#/campo/<id>`):**
  - Entra solo el clic sobre el campo en el mapa. Elegirlo en la lista lo selecciona, sin animación.
  - `three` se importa solo desde `campo3d/escena.ts`, que se descarga al abrir un campo. No lo importes desde otro lado: pesaría en la carga del mapa.
  - El 3D arranca calcado sobre el mapa. Por eso usa su misma proyección, la misma imagen (`URL_IMAGEN_SATELITAL`) y materiales sin luces.
  - El relieve se aumenta 3 veces como máximo: con más, el campo se deforma. Las alturas se leen con colores y curvas de nivel (`campo3d/alturas.ts`), sin azul, porque un bajo no siempre junta agua.
  - El agua va en azul solo donde el satélite la vio. La parte más baja va rayada y se dice como posibilidad. Nunca escribas que un campo "no se encharca": el satélite no ve charcos chicos ni breves.
  - Con un campo abierto, la cámara del mapa la maneja `CampoAbierto`; `MapCameraController` queda en pausa.
- **Modo demo:** no llama a `PATCH /auth/me/provinces` y guarda la selección en memoria.
- **Polling de `reintento_en_curso`:** se consulta `GET /fields/{id}` cada 30 s solo mientras sea `true`.
- `npm run lint` tiene warnings previos en `App.tsx` (`set-state-in-effect`, `exhaustive-deps`). No sumes nuevos.
