# FRONT-50: Planificar sin fricción

- **Issue:** EREIA-121 (Multica)
- **Módulos:** FRONT
- **Depende de:** FRONT-55 (EREIA-129)

> La spec dice qué hay que lograr y cómo verificarlo. No lleva estado: el estado vive en el issue.

## Objetivo

Que el productor elija el antecesor, toque Planificar y vea el resultado sin buscarlo en la pantalla.

## Contexto

FRONT-55 ya deja elegida la campaña vigente y saca el título repetido. Falta que el resultado y los cambios de escenario queden a la vista, y ordenar "Registrar siembra".

## Alcance por módulo

### FRONT

- Archivos: `frontend/src/App.tsx`, `frontend/src/components/SimulationControls.tsx`, `frontend/src/components/RegistrarSiembraDialog.tsx`.
- Cambios:
  1. Al tocar Planificar, cuando llega el resultado (o un aviso de error), el panel se desplaza hasta él. Los cambios de escenario no mueven la vista. Se respeta `prefers-reduced-motion`.
  2. Debajo de los controles de escenario se ve el primer cultivo del ranking con su rango de rinde, y se actualiza al moverlos.
  3. "Registrar siembra" va debajo del resultado y propone el cultivo recomendado, que se puede cambiar. Una cobertura no se propone, porque el formulario solo admite cultivos con seguimiento.

## Criterios de aceptación

- [ ] Con elegir solo el antecesor, Planificar queda habilitado.
- [ ] Después de Planificar, el ranking queda visible sin desplazarse a mano, en escritorio y en celular.
- [ ] Mover un control de escenario muestra el cambio sin salir de la vista.
- [ ] Registrar siembra viene con el cultivo recomendado elegido.

## Cómo verificar

```bash
cd frontend && npm run build && npm run lint
```

En el navegador, en escritorio y a 390 px: planificar, mover "Lluvias esperadas" y abrir Registrar siembra.
