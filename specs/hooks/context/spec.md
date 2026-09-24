# Spec Hook Context — FlexiCMS

- **Referencia:** `../../../docs/hooks/context.md`
- **Ámbito:** contexto compartido durante una operación y disponible para todos sus hooks.
- **Última actualización:** 2026-09-20
- **Depende de:** `../overview/spec.md`

## Requisitos

### R1 — Forma

`context` es un objeto mutable y JSON-compatible por defecto:

```ts
export type HookContext = Record<string, unknown>
```

El contexto pertenece a una operación concreta y se crea si el caller no lo proporciona.

### R2 — Propagación

- El mismo objeto se entrega a todos los hooks de la operación.
- La mutación hecha por un hook está disponible para los siguientes hooks.
- Un contexto nunca se comparte accidentalmente entre dos requests.
- Una operación interna iniciada desde un hook puede recibir un contexto nuevo o explícito; no se hereda implícitamente para evitar loops.

### R3 — Request

El `context` de los argumentos y `req.context` deben referirse al mismo objeto durante la operación. El request expuesto a hooks debe incluir, cuando estén disponibles:

- `req.user`
- `req.flexicms`
- `req.context`
- información de la operación actual

`req.flexicms` es la nomenclatura canónica de FlexiCMS. No se introduce Local API como requisito de esta spec.

### R4 — Tipado

El contexto público puede declararse como `Record<string, unknown>`. La implementación debe permitir ampliar el tipo mediante genéricos o module augmentation sin obligar a definir un schema global.

### R5 — Seguridad

- `context` no se persiste en documentos.
- No se serializa hacia el Admin.
- No debe contener secretos en logs o respuestas de API.
- El contexto de una operación no puede ser modificado por datos enviados por el cliente salvo que una capa explícita lo permita.

## Criterios de aceptación

- [x] Cada operación crea un contexto aislado.
- [x] Todos los hooks de una operación reciben la misma referencia.
- [x] Se puede transportar un valor de `beforeChange` a `afterChange`.
- [x] Un contexto de una request no aparece en otra request.
- [x] `req.flexicms` está disponible en el contexto de hooks.
- [x] El contexto no aparece en respuestas REST ni en la configuración serializada al cliente.
