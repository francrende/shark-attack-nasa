# BACK-41: Margen bruto por cultivo

- **Issue:** EREIA-130 (Multica)
- **Módulos:** BACK (principal), FRONT
- **Depende de:** —

> La spec dice qué hay que lograr y cómo verificarlo. No lleva estado: el estado vive en el issue.

## Objetivo

Que el productor vea cuánto le puede dejar cada cultivo, en dólares por hectárea, en un año malo, uno esperado y uno bueno. Hoy cada cultivo se compara contra su propio año normal, así que los puntajes no sirven para comparar cultivos entre sí. El margen sí, y es la base del análisis de escenarios (ML-33, EREIA-131).

## Contexto

**Lo que ya existe**

- `/simulate` devuelve `rinde_kg_ha` (`esperado`, `anio_malo`, `anio_bueno`, `normal`) por cultivo en `ranking_cultivos` ([schemas.py](../backend/schemas.py), `RindeKgHaOut`). Es el rinde del **departamento**, no del lote ([rinde.py](../backend/ml/rinde.py)).
- Vicia, avena de cobertura y camelina no tienen rinde. Maíz temprano y tardío comparten la serie de MAGyP.
- No hay precios ni costos: `perfil_mercado` es texto fijo ([rotation_matrix.py](../backend/services/rotation_matrix.py)).
- `provider_cache` guarda datos de proveedores en Supabase ([cache_supabase.py](../backend/providers/cache_supabase.py)). Solo persiste los espacios de `ESPACIOS_PERSISTIDOS` y las entradas sin vencimiento.
- Las campañas ya sembradas tienen su seguimiento en `GET /fields/{field_id}/campaigns/{campaign_id}/seguimiento` y en [SeguimientoCampana.tsx](../frontend/src/components/SeguimientoCampana.tsx). La respuesta se guarda en `campaigns.simulacion_json` y puede no recalcularse ([seguimiento_service.py](../backend/services/seguimiento_service.py)).

**Fuentes, probadas el 30/12/2026 (ninguna pide clave)**

| Dato | Fuente | Frecuencia |
| :--- | :--- | :--- |
| Precio actual, en pesos por tonelada | SIO Granos (MAGyP) | Día hábil |
| Precio a cosecha, en dólares | A3 (futuros de soja, maíz y trigo), **si autoriza a mostrarlo** | Día hábil |
| Precio a cosecha, en dólares | Informe de márgenes (los seis granos) | Trimestral |
| Dólar oficial | API del Banco Central | Día hábil |
| Costos, comercialización y arrendamiento por región | [Informe de márgenes](https://www.magyp.gob.ar/sitio/areas/analisis_economico/margenes/) de la Secretaría de Agricultura (PDF) | Trimestral |

Los parámetros de consulta de SIO y del Banco Central están en la descripción del issue.

**Qué se sabe del informe (edición de septiembre de 2026)**

- Trae 16 regiones; 12 corresponden a las provincias de Ereia. Quedan afuera NEA Oeste, NEA Este, NOA y San Luis.
- Cubre trigo, cebada, maíz, soja de primera, soja de segunda, girasol y sorgo. Tiene un solo costo de maíz.
- **La comercialización y cosecha es casi fija por tonelada dentro de cada región.** En maíz da 61 USD/t en Núcleo Norte (7,85 t/ha) y también en Núcleo Sur. Entre regiones cambia: 87 USD/t en el centro de Santa Fe.
- **Tiene datos que no se pueden usar sin control:**
  - Sudoeste de Buenos Aires, soja de segunda: publica 735,1 USD/ha de ingreso, igual que girasol, pero 360 × 1,77 da 637. El margen publicado (323,7) queda unos 98 USD/ha por encima.
  - Norte de Santa Fe, cebada: los gastos directos figuran en 0. Es un cultivo sin costo cargado, no un costo nulo.

## Qué precio se usa

| Momento | Precio principal | Referencia |
| :--- | :--- | :--- |
| **Planificar la próxima campaña** | A cosecha | Precio de hoy, al lado |
| **Campaña activa** (ya sembrada) | Precio de hoy del cultivo sembrado | — |

Al planificar, el productor va a vender meses después: el precio a cosecha es el que corresponde a esa decisión.

**De dónde sale el precio a cosecha**, en este orden:

1. **A3**, si autoriza: el vencimiento de la cosecha de esa campaña (por ejemplo, soja mayo y trigo diciembre).
2. **Informe de márgenes**, solo si su precio corresponde a la campaña que se planifica. Se muestra con su fecha.
3. **Sin precio a cosecha:** el cultivo muestra el margen con el precio de hoy y lo dice.

**Regla para comparar:** nunca se comparan cultivos con precios de distinto tipo. Si a alguno le falta el precio a cosecha, la comparación entre cultivos usa el precio de hoy para todos y se avisa por qué.

**Qué implica para el invierno de 2027:** el precio de cebada del informe de septiembre es de la cosecha 2026/27, así que no sirve, y A3 no publica cebada. Hasta que salga un informe con la campaña nueva, trigo y cebada se comparan con el precio de hoy. Si A3 no autoriza, tampoco hay precio a cosecha para trigo.

## Cálculo

Para cada cultivo con rinde y costo, y para cada escenario (año malo, esperado y bueno):

```
margen_bruto = rinde_t_ha × (precio_usd_t − comercializacion_usd_t) − gastos_directos_usd_ha
```

- `precio_usd_t`: el precio a cosecha o el de hoy. El margen se calcula una vez con cada uno. El de hoy es el precio de SIO dividido por el dólar del Banco Central del mismo día, o del último día hábil anterior.
- `comercializacion_usd_t`: gasto de comercialización y cosecha del informe, dividido por el rinde del informe.
- `gastos_directos_usd_ha`: labores, semillas, fitosanitarios y fertilizantes de la región.
- **Campo alquilado:**

```
alquiler_usd_ha = quintales_soja_ha / 10 × precio_soja_usd_t × proporcion_del_cultivo
margen_alquilado = margen_bruto − alquiler_usd_ha
```

  - `quintales_soja_ha`: arranca en la referencia de la región (informe) y **el productor puede cambiarlo** por lo que paga.
  - `precio_soja_usd_t`: del mismo tipo que el margen (a cosecha o de hoy). Si no hay precio de soja a cosecha, usa el de hoy.
  - `proporcion_del_cultivo`: parte del alquiler anual que paga el cultivo. Es 1 salvo en trigo, cebada y soja de segunda (en Núcleo Norte, 0,4 y 0,6).
  - Control con el informe, Núcleo Norte: 18 / 10 × 360 = 648 USD/ha en maíz; × 0,4 = 259 en trigo.
  - No hay un alquiler oficial: se negocia en cada campo. El valor del informe es una referencia y se muestra como tal.

**Ejemplo de control**, soja de primera en Núcleo Norte con los datos del informe: comercialización 274,4 / 3,46 = 79,3 USD/t; 3,46 × (360 − 79,3) − 333,8 = **637 USD/ha**. El informe publica 636,5.

**Límites conocidos**

- Parte de la comercialización depende del precio (comisiones, impuestos). Tomarla fija por tonelada es una aproximación: el error crece cuanto más se aleja el precio del que usó el informe.
- Los gastos directos son los del planteo de la región. No bajan en un año malo ni suben si el departamento rinde más que el informe.
- El margen no incluye gastos de estructura ni impuestos.

## Alcance por módulo

### BACK

- **Archivos nuevos:**
  - `backend/providers/precios_granos.py`: cliente de SIO y del Banco Central. El de A3 se agrega cuando autorice, apagado por configuración hasta entonces.
  - `backend/services/actualizacion_precios.py`: tarea diaria en segundo plano.
  - `backend/providers/data/costos_regionales.json`: costos por región y precios a cosecha con su campaña, con la edición del informe y las celdas que no cierran (`observaciones`).
  - `backend/providers/data/departamento_a_region_costos.json`: región de cada uno de los 171 departamentos de `departamentos_pampa.json`. Sale del listado oficial de la [metodología](https://www.magyp.gob.ar/sitio/areas/analisis_economico/margenes/) del informe (Anexo I b).
  - `backend/providers/generar_costos.py`: lee el informe y la metodología en PDF y escribe los dos JSON. Se corre a mano.
  - `backend/services/margen_service.py`: cálculo, en funciones puras.
  - `backend/providers/check_precios_live.py`: chequeo a mano contra las APIs reales.
- **Archivos que cambian:** `backend/schemas.py`, `backend/services/simulation_service.py`, `backend/routers/campaigns.py`, `backend/providers/cache_supabase.py`, `backend/config.py`, `backend/main.py`, `backend/AGENTS.md`.

**Precios**

1. Una tarea en segundo plano actualiza los precios al arrancar y después una vez por día, con la misma bandera que la caché persistente. `/simulate` **nunca** consulta SIO, el Banco Central ni A3: lee lo guardado.
2. Las consultas a SIO van de a una y con 6 segundos de pausa, porque responde 429 si llegan juntas.
3. Precio de hoy de cada grano: mediana de las últimas 5 jornadas con operaciones dentro de los últimos 30 días, en Rosario Norte. Si ahí no llega a 5, se usa el puerto con más jornadas y se muestra cuál es.
4. Los precios se guardan en `provider_cache`, en un espacio nuevo `precios_granos` agregado a `ESPACIOS_PERSISTIDOS`, con la fecha de la última operación, el puerto y la fuente.
5. Si una fuente falla, se reintenta en una hora y sigue valiendo el último precio guardado, con su fecha. Si tiene más de 30 días, el cultivo queda sin margen.

**Costos**

1. `generar_costos.py` usa `pdfplumber`, que ya está en `requirements.txt`. No corre en producción.
2. Controla cada región y cultivo: precio × rinde = ingreso bruto, e ingreso neto − gastos directos = margen bruto. Lo que no cierra queda en `observaciones`, y los cultivos con gastos en cero no se cargan.
3. **La aprobación es el PR:** el JSON se versiona en el repo y alguien del equipo lo revisa antes de mergear. El cálculo no usa el ingreso publicado, así que el error de la soja de segunda del sudoeste no lo afecta y no hay que corregirlo a mano.

**Contrato**

`ItemRanking` suma `margen: MargenOut | None`, opcional para no romper el frontend actual:

```python
class PrecioGranoOut(BaseModel):
    usd_t: float
    fecha: date
    fuente: Literal["sio", "informe"]      # "a3" se suma cuando autorice
    puerto: str | None = None
    entrega: str | None = None             # "2027-05" en el precio a cosecha


class MargenConPrecioOut(BaseModel):
    precio: PrecioGranoOut
    esperado_usd_ha: float
    anio_malo_usd_ha: float | None = None
    anio_bueno_usd_ha: float | None = None
    precio_soja_usd_t: float | None = None  # para valuar el alquiler


class MargenOut(BaseModel):
    a_cosecha: MargenConPrecioOut | None = None
    hoy: MargenConPrecioOut | None = None
    alquiler_referencia_qq_soja_ha: float | None = None  # de la región, año completo
    alquiler_proporcion: float = 1.0       # parte que paga este cultivo
    comercializacion_usd_t: float | None = None
    gastos_directos_usd_ha: float | None = None
    costos_region: str | None = None
    costos_edicion: str | None = None      # "2026-09"
    motivo_sin_dato: str | None = None     # en lenguaje de productor
    advertencias: list[str] = []
```

- El backend manda la referencia y los datos para calcular el alquiler; la cuenta final la hace el frontend, porque el productor puede cambiar los quintales.
- `SimulateResponse` suma `precio_para_comparar: Literal["a_cosecha", "hoy"] | None`, según la regla para comparar. No cuentan los cultivos que hoy no se pueden sembrar ni los que no tienen margen.
- `SeguimientoResponse` suma `precio_hoy: PrecioGranoOut | None`. Se agrega **después** de leer el seguimiento guardado y no se guarda con él: si no, una campaña terminada mostraría un precio viejo.
- El margen se agrega en `simulation_service`, después del predictor. **No se toca `backend/ml/`** ni cambian el puntaje o el orden del ranking.
- Los valores se redondean a 5 USD/ha para no sugerir una precisión que no hay.
- `advertencias` avisa cuando el rinde esperado se aparta más de 30 % del rinde del informe, y cuando maíz temprano y tardío usan el mismo costo.

### FRONT

- **Archivos nuevos:** `frontend/src/components/MargenCultivos.tsx`, `frontend/src/utils/margen.ts` (cálculo y textos), `frontend/src/services/alquilerLote.ts`.
- **Archivos que cambian:** `frontend/src/types/api.ts`, `frontend/src/components/RecommendationPanel.tsx`, `frontend/src/components/SeguimientoCampana.tsx`, `frontend/src/App.tsx`, `frontend/AGENTS.md`.
- **Cambios:**
  1. Una sección "Margen por cultivo", debajo de la estrategia, reúne los cultivos que se pueden sembrar, en el orden del ranking. Cada uno muestra el margen con el precio a cosecha, como rango de año malo a año bueno y con el esperado destacado. Debajo, más chico: "Con el precio de hoy: …".
  2. Si la comparación usa el precio de hoy, un solo aviso arriba lo explica: "Todavía no hay precio a cosecha para cebada. Se comparan con el precio de hoy".
  3. En una campaña activa, el seguimiento muestra "Precio de hoy: US$ 180/t · Rosario Norte, 29 dic.".
  4. Un control "Campo propio / Campo alquilado" cambia el margen de todos los cultivos a la vez, sin volver a consultar al backend. Arranca en campo propio.
     - En campo alquilado aparece "Alquiler (quintales de soja por hectárea)", completado con la referencia de la región y editable. Acepta coma decimal y valores de 0 a 40.
     - Mientras no se cambie, dice "Alquiler de referencia de la región". Al cambiarlo, dice "Alquiler ingresado por usted" y ofrece "Volver a la referencia".
     - Al lado se ve el equivalente en dólares por hectárea.
     - El valor se guarda en el navegador, por lote. No se guarda en la base.
     - Sin referencia para la región, el campo arranca vacío y el margen alquilado no se muestra hasta que se complete.
     - En trigo, cebada y soja de segunda aclara qué parte del alquiler se cuenta: "Incluye el 40 % del alquiler anual. Si no siembra soja de segunda, el trigo paga todo".
  5. Debajo va la procedencia: "Precio a cosecha según el informe oficial de septiembre de 2026. Costos de septiembre de 2026, zona Núcleo Norte".
  6. Sin margen, dice "Sin datos suficientes" y el motivo. Nunca 0 ni un guion solo.
  7. Un margen negativo se lee sin depender del color: "pérdida de US$ 40/ha".
  8. El precio, la comercialización y los gastos van en el detalle, sin siglas en el texto principal.
- El cambio en pantalla es chico a propósito: ML-33 (EREIA-131) rediseña esta vista y va a reusar los mismos datos.

## Criterios de aceptación

**Cálculo**

- [ ] Con el precio, el rinde y los costos del informe, el cálculo reproduce el margen bruto publicado con una diferencia de hasta 2 USD/ha, en las 12 regiones y los 7 cultivos. Quedan afuera la soja de segunda del sudoeste de Buenos Aires y los cultivos sin costo.
- [ ] La soja de segunda del sudoeste de Buenos Aires da 226 USD/ha con los datos del informe, no los 324 publicados, y la cebada del norte de Santa Fe queda sin margen.
- [ ] Los 171 departamentos tienen una región asignada.

**Datos y fallas**

- [ ] `/simulate` responde igual de bien con SIO, el Banco Central y A3 caídos: usa el último precio guardado y muestra su fecha.
- [ ] Sin ningún precio guardado, `/simulate` responde 200 y cada cultivo trae `motivo_sin_dato`.
- [ ] Vicia, avena de cobertura y camelina salen sin margen y con su motivo.
- [ ] Con A3 apagado, ningún dato de A3 sale en la respuesta.
- [ ] Un precio a cosecha de otra campaña no se usa: con el informe de septiembre, cebada para el invierno de 2027 sale sin margen a cosecha.
- [ ] Si falta un precio a cosecha, `precio_para_comparar` es `hoy`.
- [ ] El seguimiento de una campaña guardada hace días muestra el precio actual.
- [ ] Los tests no usan la red.

**Sin efectos secundarios**

- [ ] El puntaje y el orden del ranking no cambian. El test compara la respuesta sin `margen` ni `precio_para_comparar` contra `simulate_golden_back24.json`, que no cambia.

**Pantalla**

- [ ] Todo margen se ve como rango y con la fecha del precio y de los costos.
- [ ] Cambiar entre campo propio y alquilado actualiza todos los cultivos.
- [ ] Con los quintales y el precio de soja del informe, el alquiler calculado coincide con el publicado, con hasta 1 USD/ha de diferencia.
- [ ] Al cambiar los quintales, el margen de todos los cultivos se actualiza sin una consulta nueva, y "Volver a la referencia" recupera el valor de la región.
- [ ] El valor ingresado en un lote no aparece en otro.
- [ ] En campo alquilado, trigo, cebada y soja de segunda dicen qué parte del alquiler incluyen.
- [ ] Ningún texto fuera del detalle contiene siglas de fuentes.

## Cómo verificar

```bash
cd backend && python -m pytest -q
cd backend && python -m providers.check_precios_live     # usa la red, a mano
cd frontend && npm run build && npm run lint
```

En el navegador, en modo demo: planificar un lote, revisar que cada cultivo muestre el rango y las fechas, y cambiar entre campo propio y alquilado. Repetir con el backend sin acceso a SIO.

## Fuera de alcance

- **Pizarra de Rosario:** el acceso a la API está pedido. Es un complemento.
- **Rindes y gastos propios del lote:** BACK-42 (EREIA-132). Ahí también se evalúa tomar el alquiler de los gastos cargados (categoría `arrendamiento`).
- **Alquiler por porcentaje de la cosecha o en dólares fijos:** se suma después; la primera versión usa quintales de soja.
- **Ordenar por margen y sacar la recomendación:** ML-33 (EREIA-131).
- **Enfoque de mayor margen y secuencias a 3 años:** ML-28 (EREIA-17).
- **Descargar el informe automáticamente:** se evalúa cuando haya otra edición para probar la lectura.

## Decisiones tomadas

Acordadas por el equipo el 30/12/2026.

1. **Precio:** a cosecha como principal al planificar, y el de hoy como referencia. En las campañas activas se muestra el de hoy.
2. **Puerto del precio de hoy:** Rosario Norte y, si no hay 5 jornadas, el puerto con más operaciones. En los 30 días previos, cebada tuvo 1 jornada en Rosario Norte y 15 en Bahía Blanca. Girasol opera poco: 3 jornadas en Quequén.
3. **Campo propio o alquilado:** a elección del productor, arrancando en campo propio. En campo alquilado puede poner lo que paga.
4. **Alquiler en trigo y cebada:** se usa el reparto del informe con la soja de segunda y se aclara en pantalla, porque sin soja de segunda el cultivo de invierno paga todo.
5. **Maíz temprano y tardío:** el mismo costo, con un aviso.
6. **Cultivos sin margen** (vicia y avena de cobertura, camelina y los que no tienen datos en la zona): "Sin datos suficientes" y el motivo.

## Preguntas abiertas

- **¿Adolfo Alsina va en el sudoeste o en el oeste de Buenos Aires?** El listado oficial asigna los 171 departamentos y es el único con una contradicción: tiene el número de una región y el nombre de la otra. Se usó el sudoeste, que coincide con el número y con el orden del listado. Conviene que lo confirme alguien que conozca la zona.
- **¿A3 autoriza a mostrar sus precios?** La consulta está enviada. Hasta que conteste, A3 queda apagado y el resto se puede programar igual.
