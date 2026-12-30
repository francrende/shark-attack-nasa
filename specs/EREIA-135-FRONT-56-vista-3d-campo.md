# FRONT-56: Vista 3D del campo que nace del mapa, con el agua vista por satélite

- **Issue:** EREIA-135 (Multica), sub-issue de EREIA-136
- **Módulos:** FRONT | BACK
- **Depende de:** —
- **Relacionado:** ML-34 (EREIA-134), que podrá usar estos datos para estimar el riesgo

> La spec dice qué hay que lograr y cómo verificarlo. No lleva estado: el estado vive en el issue.

## Objetivo

Que quien toma un campo que no conoce se dé una idea de cómo es: hace clic en el mapa, el terreno se levanta en 3D y ve qué partes son altas, cuáles son bajas y dónde se vio agua.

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
- No se validó en el terreno ni en otras zonas. Por eso lo que calcula el sistema es una orientación, no un riesgo.

Segunda medición, con el cálculo que usa la app (2.741 cuadrados, 157 con agua en alguna fuente):

- El tercio más bajo reunió el 98 % del agua y el quinto más bajo, el 75 % (mediana).
- El historial de agua (JRC) no había registrado nada en 4 de cada 10 cuadrados donde Sentinel-2 sí mostró agua.
- Copernicus y SRTM coinciden bien en 89 % o más de los cuadrados con más de 3 m de desnivel, en 34 % de los de 1 a 3 m y en 4 % de los de menos de 1 m.

**Decisiones tomadas:**

1. **La vista nace del mapa.** No es una pestaña ni una página aparte: ocupa el lugar del mapa y el panel de planificación sigue al lado.
2. **Es para quien no conoce el campo** (30/12/2026). No se le pide que confirme ni que dibuje zonas: eso pasa a ML-34 (EREIA-134), cuando sirva para calcular el riesgo.
3. **Se separa lo visto de lo estimado** (30/12/2026). El agua que vio el satélite va pintada. La parte más baja va rayada, como posibilidad. Que no haya registro nunca se dice como "no se encharca".
4. **Entra solo el clic sobre el campo en el mapa** (30/12/2026). Elegirlo en la lista de lotes lo selecciona como hasta ahora, sin animación.
5. **Se entrega en dos partes** (30/12/2026). Primero la transición, el 3D, el relieve y el mapa de alturas, sin migración de base. El agua va en otro PR, también sin migración.
6. **Las arboledas se quitan del relieve** (30/12/2026). Copernicus mide la copa de los árboles: en un lote de prueba inflaban el desnivel de 2,4 a 5,2 m. En la llanura se bajan los picos de menos de unos 200 m de ancho; en la sierra no se tocan. Una arboleda más ancha puede quedar.
7. **`three` sin `@react-three/fiber`** (30/12/2026). Es una sola escena y así hay una dependencia menos.
8. **Copernicus solo para esta vista.** `pendiente_terreno_pct` sigue saliendo de SRTM, porque el modelo se entrenó con ese dato.

## Alcance por módulo

### BACK

- Archivos: `providers/relieve.py` (nuevo), `providers/agua_superficie.py` (nuevo), `routers/fields.py`, `schemas.py`, `sql/schema.sql` (solo un comentario), `requirements.txt` (`rasterio`), tests.
- Cambios:
  1. `GET /api/v1/fields/{field_id}/relieve` → `RelieveResponse`: `estado` (`disponible` o `sin_datos`), `limites` (sur, oeste, norte, este), `filas`, `columnas`, `alturas_m` (de norte a sur y de oeste a este), `desnivel_m` y `advertencias`. Sale de Copernicus GLO-30, sin arboledas y suavizado.
  2. `GET /api/v1/fields/{field_id}/agua` → `AguaCampoResponse`: la misma forma de grilla, con `frecuencia_pct` (porcentaje de imágenes con agua en cada celda), `superficie_pct` (parte del campo donde se vio agua), `desde_anio` y `hasta_anio`. Sale de JRC Global Surface Water, 1984-2021.
  3. **Caché:** cada resultado se guarda en `provider_cache`, con una clave que depende del contorno. Las fallas no se guardan.
  4. Son dos endpoints separados para que la falla de una fuente no deje sin la otra.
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
  - Las curvas van cada 0,5 m o más.
- El panel de planificación sigue a la derecha, o abajo en celular, y funciona igual que hoy.

**3. El agua**

- Al entrar se ve encendida y se puede apagar. Se combina con la foto y con las alturas.
- **Azul:** dónde se vio agua, "alguna vez" o "varias veces" (al menos 1 de cada 10 imágenes).
- **Rayado:** la quinta parte más baja, con el texto "Parte más baja: si se junta agua, sería acá". Solo con un desnivel de 0,5 a 15 m: con menos no se distingue un bajo y con más el agua escurre.
- Una frase resume el dato: "Entre 1984 y 2021, el satélite vio agua en el 10 % del campo, sobre todo en la parte más baja".
- Se aclara que el satélite no ve charcos chicos o breves, y se sugiere consultar al dueño o a un vecino.
- Con menos de 3 m de desnivel se avisa que la forma del terreno es orientativa.

**4. Cuando algo falta**

- Sin relieve: el campo se muestra plano, con un aviso, y el agua se ve igual.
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
- [ ] El agua vista y la parte más baja se distinguen, y la segunda nunca se presenta como un hecho ni como un nivel de riesgo.
- [ ] Un campo sin agua registrada no dice que no se encharca.
- [ ] Sin relieve, sin agua histórica o sin 3D, la vista sigue siendo usable.
- [ ] El segundo pedido de relieve o de agua del mismo campo no llama a fuentes externas.
- [ ] Un usuario no puede leer el relieve ni el agua de un campo ajeno.
- [ ] Usable a 360 px, con teclado para todo menos el dibujo libre, y con `prefers-reduced-motion`.
- [ ] `schemas.py` y `frontend/src/types/api.ts` quedan en espejo.

## Cómo verificar

```bash
cd backend && python -m pytest -q
cd frontend && npm run build && npm run lint
```

- Tests del back con grillas armadas a mano, sin red. Contra las fuentes reales: `python -m providers.check_relieve_live`.
- En Render: confirmar que `rasterio` se instala y medir memoria y tiempo del primer pedido.
- En el navegador: entrar y salir de un campo en escritorio y en un celular real de gama media.
- Con un productor o un lote conocido: comparar el agua vista y la parte más baja con lo que pasa en el lote.

## Fuera de alcance

- Que el productor marque dónde se encharca, y usar esos datos en el riesgo del cultivo (ML-34, EREIA-134).
- Simular hasta dónde llega el agua con una lluvia dada: estos datos no lo sostienen.
- Agua reciente por radar o Sentinel-2, dirección del escurrimiento, vigor del cultivo, y relieve de dron o cosechadora.
