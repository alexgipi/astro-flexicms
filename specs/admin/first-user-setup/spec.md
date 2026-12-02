# Spec Alta inicial del usuario Admin — FlexiCMS

- **Referencia:** `../auth/` (autenticación y guarda del Admin) y `../../authentication/` (auth de colecciones).
- **Ámbito:** bootstrap del usuario de la colección de autenticación que protege el Admin cuando aún no contiene documentos: ruta `/admin/create-first-user`, formulario y creación segura del primer usuario.
- **Última actualización:** 2026-12-02
- **Estado:** propuesta; pendiente de implementación.
- **Depende de:** `../auth/`, `../../authentication/` y `../../local-api/`.

## Contexto

La guarda de `specs/admin/auth/` envía a login a quien no tiene sesión, pero una instalación nueva no tiene credenciales con las que entrar. FlexiCMS ya resuelve la colección del Admin mediante `getAdminUserCollection()` (`admin.user` o la primera colección con `auth`), pero no tiene un flujo de bootstrap para crear su primer usuario.

La comprobación debe referirse a esa colección de autenticación, no a si la base de datos carece de cualquier documento. La creación debe pasar por el pipeline de auth de FlexiCMS —validación, hooks y hash de contraseña— y no convertirse en un registro público general.

## Requisitos

### R1 — Detección del estado inicial

- **R1.1** El estado inicial se determina consultando en servidor la colección devuelta por `getAdminUserCollection()`.
- **R1.2** La colección está vacía cuando no contiene ningún usuario; documentos de otras colecciones no afectan el resultado.
- **R1.3** La comprobación no depende del `read` público de la colección y no expone al navegador el listado ni el total de usuarios.
- **R1.4** Si no hay colección de autenticación del Admin, el bootstrap no se habilita: `/admin/create-first-user` responde como ruta no disponible y se conserva el comportamiento existente de auth opcional.

### R2 — Enrutamiento del Admin vacío

- **R2.1** Si la colección de autenticación del Admin está vacía, `GET /admin` redirige con `302` a `/admin/create-first-user`.
- **R2.2** Mientras la colección siga vacía, las rutas del Admin distintas de `/admin/create-first-user` conducen al setup, incluida `/admin/login`, para no ofrecer un login sin cuentas.
- **R2.3** `/admin/create-first-user` es accesible solo mientras la colección está vacía. Si ya existe un usuario, la ruta no muestra el formulario: redirige a `/admin` si la sesión tiene acceso al Admin, o a `/admin/login` en caso contrario.
- **R2.4** Si existe al menos un usuario, se conserva el flujo normal de la guarda documentado en `../auth/`.

### R3 — Formulario y creación inicial

- **R3.1** `/admin/create-first-user` presenta un formulario de alta que **reutiliza o reproduce el aspecto del formulario de login del Admin** (mismo `AuthLayout`, estilos y estructura visual), recogiendo las credenciales y los campos adicionales necesarios para crear un documento válido en la colección de autenticación configurada.
- **R3.2** El formulario recoge las credenciales y los campos adicionales necesarios para crear un documento válido en la colección de autenticación configurada; no muestra campos internos o gestionados por FlexiCMS.
- **R3.3** La creación se realiza en servidor mediante el pipeline de FlexiCMS para usuarios con auth. Debe ejecutar validación y hooks, derivar los campos de auth gestionados y hashear la contraseña; no se permite persistir directamente en el adapter.
- **R3.4** Los errores de validación se muestran junto al formulario sin revelar secretos ni detalles internos de la base de datos.
- **R3.5** Con `auth.verify` activo, el resultado informa que debe completarse la verificación y no inicia una sesión antes de verificar la cuenta. Sin verificación, al completar la creación se dirige al login normal.
- **R3.6** Crear el primer documento no concede permisos que la configuración de Access Control deniegue; la autorización posterior al Admin continúa pasando por `operation: 'admin'`.

### R4 — Límite de seguridad del bootstrap

- **R4.1** La ruta y la operación de creación vuelven a comprobar en servidor que la colección continúa vacía; ocultar el formulario en el cliente no es un control de seguridad.
- **R4.2** La condición vacía y la creación garantizan que solicitudes concurrentes, incluso en procesos o instancias distintas, no puedan registrar más de un usuario mientras se realiza el bootstrap. Una comprobación local al proceso o un simple check-then-create no es suficiente.
- **R4.3** Cuando la colección deja de estar vacía, cualquier intento posterior de creación por esta ruta se rechaza o redirige al flujo normal; la ruta no funciona como signup público.
- **R4.4** El alta no amplía el acceso del endpoint CRUD genérico ni cambia CORS/CSRF o las demás operaciones de `/api/*`.

### R5 — Verificación

- **R5.1** Tests cubren colección vacía y no vacía, tanto con `admin.user` explícito como con el fallback a la primera colección con `auth`.
- **R5.2** Tests comprueban que usuarios/documentos de otras colecciones no alteran la decisión y que no disponer de colección admin no habilita el setup.
- **R5.3** Tests cubren creación válida, validación, hooks, hash/ocultamiento de contraseña, modo `auth.verify`, errores y la guarda de Access Control.
- **R5.4** Tests concurrentes prueban el invariante de un solo usuario inicial; tests HTTP prueban redirects, acceso directo a `/admin/create-first-user` después del bootstrap y ausencia de regresiones en `/api/*`.
- **R5.5** Typecheck y build de Astro completan sin errores.

## Criterios de aceptación (Definition of Done)

- [ ] R1: el estado vacío se consulta en la colección de auth del Admin y no se filtra información de usuarios.
- [ ] R2: `/admin` conduce al setup solo durante el estado vacío; con usuarios se mantiene la autenticación normal.
- [ ] R3: el formulario crea el usuario inicial a través del pipeline de auth y respeta verificación y Access Control.
- [ ] R4: el alta no queda abierta después del bootstrap y resiste intentos concurrentes.
- [ ] R5: pruebas de integración, typecheck y build cubren los flujos y regresiones descritos.

## Fuera de alcance

- Una marca persistente de setup completado o un flujo de recuperación distinto: como el criterio es el estado actual de la colección, eliminar todos los usuarios vuelve a habilitar este setup.
- Registro público de usuarios una vez que la colección contiene al menos un documento.
- Un rol o privilegio administrativo implícito que omita `access.admin`.
- Cambios al contrato de login, reset de contraseña o a las operaciones REST genéricas de auth.
