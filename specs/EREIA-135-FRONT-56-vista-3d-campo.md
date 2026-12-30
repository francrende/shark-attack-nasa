# FRONT-56: Vista 3D del campo que nace del mapa, con zonas de encharcamiento

- **Issue:** EREIA-135 (Multica), sub-issue de EREIA-136
- **Módulos:** FRONT | BACK
- **Depende de:** —
- **Relacionado:** ML-34 (EREIA-134), que podrá usar estas zonas para estimar el riesgo

> La spec dice qué hay que lograr y cómo verificarlo. No lleva estado: el estado vive en el issue.

## Objetivo

Que el productor haga clic en un campo del mapa y entre en él: el mapa se acerca, el terreno se levanta en 3D y se ven las zonas donde podría juntarse agua. El sistema propone un aproximado y el productor, que conoce el lote, lo confirma o lo corrige.

## Contexto

- Hoy el clic en un campo llama a `handleSelectUserField` en [`App.tsx`](../frontend/src/App.tsx): lo selecciona, centra el mapa y deja listo el panel de planificación ([`PanelLote`](../frontend/src/components/PanelLote.tsx)).
- El campo ya guarda su contorno (`fields.polygon`). La pendiente de [`srtm.py`](../backend/providers/srtm.py) sale de 9 puntos cada 300 m: sirve para el modelo, no para dibujar el terreno.
- El mapa usa imágenes de Esri World Imagery, que permiten su uso como textura desde el navegador (responden con `Access-Control-Allow-Origin: *`).

**Prueba previa (30/12/2026, zona de Pergamino).** Se comparó el relieve con el agua visible en seis imágenes de Sentinel-2, en cuadrados de 53 ha que no son lotes reales:

| Relieve | Acierto típico dentro del cuadrado (0,5 = azar, 1 = perfecto) | Cuadrados peor que el azar |
|---|---|---|
| Copernicus GLO-30 | 0,82 | 14 % |
| SRTM | 0,66 | 31 % |

- El 20 % más bajo del cuadrado reunió cerca de la mitad del agua observada.
- El relieve **no** distingue qué lotes se encharcan: el 53 % de los cuadrados sin agua observada también tenía bajos de 1 m o más.
- No se validó en el terreno ni en otras zonas. Por eso lo que calcula el sistema es una sugerencia, no un riesgo.

**Decisiones tomadas:**

1. **La vista nace del mapa.** No es una pestaña ni una página aparte: ocupa el lugar del mapa y el panel de planificación sigue al lado.
2. **Lo que marca el productor manda.** Sus zonas nunca se pisan ni se mezclan con las sugeridas.
3. **No hace falta exactitud.** Las zonas sugeridas se presentan siempre como aproximadas.
4. **Entra solo el clic sobre el campo en el mapa** (30/12/2026). Elegirlo en la lista de lotes lo selecciona como hasta ahora, sin animación.
5. **Se entrega en dos partes** (30/12/2026). Primero la transición, el 3D, el relieve y el mapa de alturas, sin migración de base. Las zonas de encharcamiento van en otro PR.
6. **Las arboledas se quitan del relieve** (30/12/2026). Copernicus mide la copa de los árboles: en un lote de prueba inflaban el desnivel de 2,4 a 5,2 m. En la llanura se bajan los picos de menos de unos 200 m de ancho; en la sierra no se tocan. Una arboleda más ancha puede quedar.
7. **`three` sin `@react-three/fiber`** (30/12/2026). Es una sola escena y así hay una dependencia menos.
8. **Copernicus solo para esta vista.** `pendiente_terreno_pct` sigue saliendo de SRTM, porque el modelo se entrenó con ese dato.

## Alcance por módulo

### BACK

- Archivos: `providers/relieve.py` (nuevo), `services/zonas_agua.py` (nuevo), `routers/fields.py`, `schemas.py`, `sql/schema.sql`, `sql/migraciones/`, `requirements.txt` (`rasterio`), tests.
- Cambios:
  1. `GET /api/v1/fields/{field_id}/relieve` → `RelieveResponse`:
     - `estado`: `disponible` o `sin_datos`.
     - `limites` (sur, oeste, norte, este), `filas`, `columnas` y `alturas_m`: grilla del campo más un margen de 60 m, de norte a sur y de oeste a este.
     - `desnivel_m`: diferencia de altura dentro del contorno.
     - `zonas_sugeridas`: hasta 5, cada una con `polygon` (`[lat, lon]`), `hectareas` y `agua_registrada` (bool).
     - `advertencias`: textos en lenguaje de productor.
  2. **Relieve:** recorte de Copernicus GLO-30 leído de forma remota, sin bajar el archivo entero. Se lee con 500 m de margen para el cálculo y se suaviza antes de usarlo.
  3. **Zonas sugeridas:** celdas más bajas que el promedio de su entorno (500 m) y dentro del 20 % más bajo del campo. Punto de partida: al menos 0,3 m por debajo y 0,25 ha. Se recortan al contorno. Los umbrales son constantes con nombre.
  4. **`agua_registrada`:** verdadero si JRC Global Surface Water (1984-2021) vio agua alguna vez en la zona. Si esa fuente falla, el relieve se devuelve igual y se avisa.
  5. **Caché:** el resultado se guarda en `provider_cache`, con una clave que depende del contorno. Las fallas transitorias no se guardan.
  6. **Zonas del productor:** columna `fields.zonas_encharcamiento jsonb`, que se edita con el `PATCH /fields/{field_id}` actual y vuelve en `FieldResponse`:
     - Lista de `{ id, polygon, frecuencia }`, con `frecuencia` en `siempre` o `a_veces`. Máximo 20 zonas y 200 vértices por zona.
     - `null` = todavía no lo revisó. `[]` = revisó y dice que no se encharca.
  7. Guardar zonas no dispara el recálculo de suelo ni de topografía.
- La lectura de archivos corre fuera del hilo principal, con tiempo máximo. Las dos fuentes se inyectan para que los tests no usen la red.

### FRONT

- Archivos: `src/App.tsx`, `src/components/campo3d/` (nuevo), `src/components/MapView.tsx`, `src/types/api.ts`, `src/services/`, `src/theme/mapColors.ts`, `package.json` (`three`, `@types/three`).

**1. Entrar al campo**

- Un clic sobre el campo en el mapa lo selecciona y abre su vista. Elegirlo en la lista solo lo selecciona. Mientras se dibuja o se edita una superficie, el clic no abre nada.
- La transición es una sola toma, de unos 1,5 segundos:
  1. El mapa se acerca al campo y lo que está fuera del contorno se atenúa.
  2. El 3D aparece visto desde arriba, con la misma imagen, posición y tamaño que el campo en el mapa: no se tiene que notar el cambio.
  3. La cámara se inclina y el terreno crece desde plano hasta su forma.
- El relieve se pide al hacer clic. Si no llegó cuando termina el acercamiento, el campo se muestra plano y se levanta al llegar. Nunca hay una pantalla de carga entre medio.
- **"Volver al mapa"**, la tecla Escape y el botón Atrás hacen el camino inverso y dejan el mapa donde estaba.
- La vista tiene su dirección, `#/campo/<id>`: se puede recargar y compartir entre dispositivos del mismo usuario.
- Con `prefers-reduced-motion`, el cambio es directo, sin animación.

**2. La vista**

- Terreno con la imagen satelital, recortado al contorno. Se gira, se acerca y se inclina con mouse o dedos, sin poder verlo desde abajo.
- Control de relieve aumentado, **de 1 a 3 veces como máximo** (30/12/2026): con más, el terreno se deforma y deja de parecerse al campo. Siempre rotulado ("Relieve aumentado 3 veces"), junto con el desnivel real.
- **Mapa de alturas** (30/12/2026): vista desde arriba, con el norte arriba, colores de bajo a alto, curvas de nivel, sombreado, leyenda y carteles en el punto más bajo y el más alto. Los colores también se pueden ver en 3D.
  - Sin azul: en la app significa agua, y un bajo no siempre se encharca.
  - Las curvas van cada 0,5 m o más. Con menos de 1 m de desnivel se avisa que la diferencia puede no ser real.
- Las zonas van en azul agua. Las sugeridas, con borde punteado y transparentes; las del productor, con borde lleno. La diferencia también se dice con texto.
- El panel de planificación sigue a la derecha, o abajo en celular, y funciona igual que hoy.

**3. Marcar las zonas**

- Con zonas sugeridas y sin revisar: "Por la forma del terreno, el agua podría juntarse acá. Usted conoce el lote: ¿es así?". Cada zona se puede **confirmar** o **descartar**, y se puede agregar otra.
- Sin zonas sugeridas: "No vemos zonas bajas marcadas. Si alguna parte se encharca, márquela.", con la opción **"No se encharca"**.
- Para dibujar o corregir, la cámara pasa a vista desde arriba. Se marcan puntos sobre el terreno, igual que al dibujar un campo, y se elige "Siempre que llueve fuerte" o "A veces".
- Se guarda con un botón explícito. Si falla, lo dibujado no se pierde y se puede reintentar.
- Una vez revisado, se ven solo las zonas del productor, con un botón para volver a ver las sugeridas.
- Si cambia el contorno del campo y una zona queda afuera, se avisa. No se borra sola.

**4. Cuando algo falta**

- Sin relieve: el campo se muestra plano, con un aviso, y se pueden marcar zonas igual.
- Sin 3D en el dispositivo: misma vista en plano, con las mismas funciones.
- Campo sin contorno: se queda en el mapa y se ofrece dibujarlo.
- `three` se carga solo al entrar a un campo; no suma peso al mapa inicial.

## Criterios de aceptación

- [ ] Un clic en un campo del mapa lleva a su vista 3D; elegirlo en la lista, no. Volver deja el mapa en la posición anterior.
- [ ] Al pasar del mapa al 3D, el contorno coincide en posición y tamaño, sin salto visible.
- [ ] Se puede planificar desde la vista del campo sin volver al mapa.
- [ ] Recargar `#/campo/<id>` abre ese campo; un id ajeno o inexistente vuelve al mapa con un aviso.
- [ ] El relieve no se puede aumentar más de 3 veces.
- [ ] Desde arriba se distinguen las partes altas y bajas sin depender solo del color.
- [ ] Ninguna zona sugerida se presenta como un hecho ni como un nivel de riesgo.
- [ ] Confirmar, descartar, dibujar, corregir y borrar zonas funciona y se conserva al recargar.
- [ ] "No se encharca" se guarda distinto de "sin revisar".
- [ ] Las zonas guardadas no cambian si después cambian las sugeridas.
- [ ] Sin relieve, sin agua histórica o sin 3D, la vista sigue siendo usable.
- [ ] El segundo pedido de relieve del mismo campo no llama a fuentes externas.
- [ ] Un usuario no puede leer el relieve ni cambiar las zonas de un campo ajeno.
- [ ] Usable a 360 px, con teclado para todo menos el dibujo libre, y con `prefers-reduced-motion`.
- [ ] `schemas.py` y `frontend/src/types/api.ts` quedan en espejo.

## Cómo verificar

```bash
cd backend && python -m pytest -q
cd frontend && npm run build && npm run lint
```

- Tests del back con grillas armadas a mano: un pozo conocido da una zona, un plano no da ninguna y un campo inclinado no da falsos bajos.
- Aplicar la migración a mano en el SQL Editor de Supabase **antes** de desplegar el backend. La base hosteada es la de producción: usar un lote de prueba y borrar lo cargado.
- En Render: confirmar que `rasterio` se instala y medir memoria y tiempo del primer pedido.
- En el navegador: entrar y salir de un campo en escritorio y en un celular real de gama media.
- Con un productor o un lote conocido: comparar las zonas sugeridas con las reales.

## Fuera de alcance

- Usar las zonas en la recomendación o en el riesgo del cultivo (ML-34, EREIA-134).
- Simular hasta dónde llega el agua con una lluvia dada: estos datos no lo sostienen.
- Agua reciente por radar o Sentinel-2, dirección del escurrimiento, vigor del cultivo, y relieve de dron o cosechadora.

## Preguntas abiertas

- ¿Alcanza con "Siempre que llueve fuerte" y "A veces", o hace falta decir cuántos días queda el agua?
