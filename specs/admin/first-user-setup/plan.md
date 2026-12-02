# Plan Alta inicial del usuario Admin — FlexiCMS

- **Última actualización:** 2026-12-02
- **Estado:** propuesta; pendiente de implementación.
- **Referencia:** `spec.md`.
- **Depende de:** `../auth/`, `../../authentication/` y `../../local-api/`.

## Estado actual

- `getAdminUserCollection()` resuelve la colección de auth desde `admin.user` o la primera colección con `auth` (`src/lib/collections.ts`).
- La rama de Admin del middleware resuelve sesión, aplica `access.admin` y redirige a login cuando no hay sesión (`src/middleware.ts`).
- Hay páginas de login, forgot-password, reset y verify; no existe `/admin/create-first-user` ni detección de colección vacía (`src/pages/admin/`).
- La Local API `create` ejecuta el pipeline de validación, hooks y preparación de auth (`src/lib/local-api/operations.ts`); el CRUD REST genérico no es por sí mismo un contrato de bootstrap.

## Brechas frente al contrato

1. No se determina si la colección de usuarios del Admin está vacía antes de aplicar el flujo normal de login.
2. No existe una página ni formulario de configuración inicial.
3. No hay una operación de creación pública limitada a la condición de colección vacía.
4. No existe una garantía documentada contra dos altas iniciales concurrentes.
5. No hay cobertura para los estados de verificación de email, Access Control y rutas del Admin.

## Enfoque

1. Reutilizar `getAdminUserCollection()` como única fuente de la colección que se inspecciona.
2. Definir una comprobación server-side del estado vacío, independiente del access de lectura expuesto al visitante.
3. Integrar la redirección en la página de `/admin/login` (no en el middleware): el login comprueba el estado vacío y redirige a `/admin/create-first-user`; la guarda existente sigue llevando todo acceso protegido a login, así que ninguna otra ruta necesita la comprobación.
4. Crear el primer usuario mediante una operación acotada que reutilice el pipeline de auth/Local API sin habilitar registro público general.
5. Formulario dinámico: renderizar los campos de la colección con los mismos componentes del form de documento, filtrando `join` e internos, con Email/Password/Confirm Password requeridos por defecto; claves i18n nuevas en `@flexicms/translations` (título `Welcome`, descripción `To begin, create your first user.`).
6. Elegir una estrategia atómica compatible con los adapters y despliegues soportados para impedir altas concurrentes; no depender de locks en memoria del proceso.
7. Añadir pruebas unitarias/integración/HTTP de rutas, seguridad, verificación, permisos, i18n y concurrencia; confirmar build y typecheck.

## Riesgos y decisiones

- **Check-then-create:** dos solicitudes podrían observar una colección vacía. La decisión de vacío y la creación deben protegerse con una estrategia atómica válida para cada adapter soportado.
- **Access Control:** crear la cuenta no debe saltarse `access.admin`; una configuración que deniegue acceso puede impedir entrar al Admin con esa cuenta.
- **Campos de auth:** `password` y otros campos internos son write-protected en el CRUD normal. El flujo dedicado debe reutilizar el tratamiento interno sin exponer esos campos al cliente.
- **Despliegues multi-instancia:** un mutex en memoria no evita carreras entre procesos o réplicas.
- **Auth opcional:** si no hay colección admin, el bootstrap no debe convertir el Admin sin auth en un flujo de registro.
- **Último usuario eliminado:** con el criterio de estado actual, eliminar todos los usuarios vuelve a dejar la colección vacía y reactiva el setup; decidir si se desea una marca persistente de bootstrap como ampliación separada.
