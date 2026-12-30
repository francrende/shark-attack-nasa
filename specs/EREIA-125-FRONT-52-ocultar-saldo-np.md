# FRONT-52: Ocultar el saldo de nitrógeno y fósforo hasta que sea confiable

- **Issue:** EREIA-125 (Multica)
- **Módulos:** FRONT | BACK
- **Depende de:** —
- **Relacionado:** BACK-34 (EREIA-6), que calcula el saldo

> La spec dice qué hay que lograr y cómo verificarlo. No lleva estado: el estado vive en el issue.

## Objetivo

Que el productor no vea un saldo de nitrógeno y fósforo que todavía no se puede sostener.

## Contexto

Sin fertilizaciones cargadas, "−197 kg/ha" dice que falta nitrógeno cuando en realidad no se sabe qué se aplicó. Además, los coeficientes de [`nutrientes.py`](../backend/ml/nutrientes.py) no están verificados.

**Decisiones tomadas:**

1. El saldo se oculta para **todos** los lotes, tengan o no fertilizaciones, mientras los coeficientes no estén verificados.
2. La pestaña Nutrientes queda con las campañas, su rinde y si tienen la fertilización cargada.
3. La API no cambia: `balance_nutrientes` se sigue calculando y el frontend no lo muestra. El que lo consuma de otra forma tiene que aplicar el mismo criterio.

## Alcance por módulo

### FRONT

- Archivos: `frontend/src/gestion/FichaLote.tsx`, `frontend/src/gestion/PestanaResumen.tsx`, `frontend/src/gestion/CampanasLote.tsx`, `frontend/src/utils/formatters.ts`.
- Cambios: se quita la tarjeta del saldo del Resumen; en Nutrientes, la tabla de campañas y un botón para cargar la fertilización. Ningún texto promete el balance.

### BACK

- Archivos: `backend/services/ficha_lote.py`.
- Cambios: el ítem de rindes de "Qué conviene cargar" ya no dice que sirve para calcular el balance.

## Criterios de aceptación

- [ ] Ningún lote muestra un saldo de nitrógeno ni de fósforo.
- [ ] No queda ningún texto "en revisión" visible para el productor.
- [ ] Desde Nutrientes se llega al formulario para cargar una fertilización.

## Cómo verificar

```bash
cd backend && python -m pytest -q
cd frontend && npm run build && npm run lint
```

En el navegador: Resumen y Nutrientes de un lote con campañas cosechadas y de uno sin ellas.

## Fuera de alcance

- Verificar los coeficientes y volver a mostrar el saldo.
