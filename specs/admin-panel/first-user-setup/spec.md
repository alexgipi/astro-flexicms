# Spec Alta inicial del usuario Admin — FlexiCMS

- **Referencia:** `../auth/` (autenticación y guarda del Admin) y `../../authentication/` (auth de colecciones).
- **Ámbito:** bootstrap del usuario de la colección de autenticación que protege el Admin cuando aún no contiene documentos: ruta `/admin/create-first-user`, formulario y creación segura del primer usuario.
- **Última actualización:** 2026-12-09 (ajuste R3.5: sesión iniciada directamente tras el alta sin verificación).
- **Estado:** implementado (fases 1–4 + ajuste R3.5 completadas).
- **Depende de:** `../auth/`, `../../authentication/` y `../../local-api/`.

## Contexto

La guarda de `specs/admin-panel/auth/` envía a login a quien no tiene sesión, pero una instalación nueva no tiene credenciales con las que entrar. FlexiCMS ya resuelve la colección del Admin mediante `getAdminUserCollection()` (`admin.user` o la primera colección con `auth`), pero no tiene un flujo de bootstrap para crear su primer usuario.

La comprobación debe referirse a esa colección de autenticación, no a si la base de datos carece de cualquier documento. La creación debe pasar por el pipeline de auth de FlexiCMS —validación, hooks y hash de contraseña— y no convertirse en un registro público general.

## Requisitos

### R1 — Detección del estado inicial

- **R1.1** El estado inicial se determina consultando en servidor la colección devuelta por `getAdminUserCollection()`.
- **R1.2** La colección está vacía cuando no contiene ningún usuario; documentos de otras colecciones no afectan el resultado.
- **R1.3** La comprobación no depende del `read` público de la colección y no expone al navegador el listado ni el total de usuarios.
- **R1.4** Si no hay colección de autenticación del Admin, el bootstrap no se habilita: `/admin/create-first-user` responde como ruta no disponible y se conserva el comportamiento existente de auth opcional.

### R2 — Enrutamiento del Admin vacío

- **R2.1** La comprobación del estado vacío vive en la página de login: si la colección de autenticación del Admin está vacía, `GET /admin/login` redirige con `302` a `/admin/create-first-user` (conservando un eventual `?redirect=` válido). El resto de rutas del Admin **no** realiza la comprobación: la guarda existente de `../auth/` sigue llevando a login, que es quien decide si redirigir al alta. Así cualquier acceso protegido ya cubierto converge en login sin tocar el middleware por ruta.
- **R2.2** `/admin/create-first-user` es accesible solo mientras la colección está vacía. Si ya existe un usuario, la ruta no muestra el formulario: redirige a `/admin` si la sesión tiene acceso al Admin, o a `/admin/login` en caso contrario.
- **R2.3** Si existe al menos un usuario, `/admin/login` muestra el formulario de login normal (sin redirección al alta) y se conserva el flujo de la guarda documentado en `../auth/`.

### R3 — Formulario y creación inicial

- **R3.1** `/admin/create-first-user` se ve como el formulario de forgot-password: `AuthLayout` **sin logo**, solo la cabecera (título + descripción) y el form. Cabecera: título `Welcome`, descripción `To begin, create your first user.` — incluidas en i18n con claves nuevas en `@flexicms/translations` (p. ej. `auth.createFirstUserTitle` / `auth.createFirstUserDescription`) y valores en los cuatro idiomas (`en`/`es`/`ca`/`fr`).
- **R3.2** El formulario es **dinámico según los campos de la colección de usuario** y renderiza cada campo igual que el formulario de documento de esa colección (mismos componentes de render: text, number, select, group, array, etc.). Reglas:
  - Los campos **`join` no aparecen** en este form.
  - Los campos internos o gestionados por FlexiCMS (`hidden`/`writeProtected`) no se muestran.
  - **Email, Password y Confirm Password se incluyen siempre y son requeridos por defecto** (Confirm Password es un campo solo-form con validación de coincidencia, error `auth.passwordMismatch` existente). El resto de campos es requerido solo si declara `required: true`.
- **R3.3** La creación se realiza en servidor mediante el pipeline de FlexiCMS para usuarios con auth. Debe ejecutar validación y hooks, derivar los campos de auth gestionados y hashear la contraseña; no se permite persistir directamente en el adapter.
- **R3.4** Los errores de validación se muestran junto al formulario sin revelar secretos ni detalles internos de la base de datos.
- **R3.5** Con `auth.verify` activo, el resultado informa que debe completarse la verificación y no inicia una sesión antes de verificar la cuenta. Sin verificación, al completar la creación el propio endpoint del bootstrap inicia sesión con el pipeline de login (`flexicms.login` + cookie `flexicms-token`, igual que `loginOperation`) y el cliente se dirige directamente al destino (`redirect` o `/admin`), sin pasar por `/admin/login`.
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
- **R5.4** Tests concurrentes prueban el invariante de un solo usuario inicial; tests HTTP prueban el redirect de `/admin/login` al alta con colección vacía, el login normal con usuarios, acceso directo a `/admin/create-first-user` después del bootstrap y ausencia de regresiones en `/api/*`.
- **R5.5** Typecheck y build de Astro completan sin errores.
- **R5.6** Tests cubren las claves i18n nuevas en los cuatro idiomas (`en`/`es`/`ca`/`fr`) y la generación dinámica del form: exclusión de campos `join` e internos, Email/Password/Confirm Password requeridos por defecto y `required: true` para el resto.

## Criterios de aceptación (Definition of Done)

- [x] R1: el estado vacío se consulta en la colección de auth del Admin y no se filtra información de usuarios.
- [x] R2: `/admin/login` redirige al alta solo durante el estado vacío; `/admin/create-first-user` se cierra tras el bootstrap; con usuarios se mantiene la autenticación normal.
- [x] R3: el formulario dinámico (aspecto forgot-password, sin logo, campos de la colección sin `join` ni internos, i18n `Welcome`/`To begin, create your first user.`) crea el usuario inicial a través del pipeline de auth y respeta verificación y Access Control; sin `auth.verify`, el alta termina con sesión iniciada (cookie del endpoint) y el cliente va directo al destino.
- [x] R4: el alta no queda abierta después del bootstrap y resiste intentos concurrentes.
- [x] R5: pruebas de integración, typecheck y build cubren los flujos y regresiones descritos.

Evidencia: `test/astro/integration/first-user.int.spec.ts` (estado inicial, creación, hooks/hash, validación, `auth.verify`, Access Control, filtrado de campos, concurrencia y login directo sin verificación), `test/astro/ssr/first-user-setup.spec.ts` (rutas, form, i18n 4 idiomas, cookie del alta y HTTP live condicional), `pnpm test:first-user`, `pnpm exec tsc --noEmit` (sin errores nuevos) y `pnpm --dir templates/basic build`.

## Fuera de alcance

- Una marca persistente de setup completado o un flujo de recuperación distinto: como el criterio es el estado actual de la colección, eliminar todos los usuarios vuelve a habilitar este setup.
- Registro público de usuarios una vez que la colección contiene al menos un documento.
- Un rol o privilegio administrativo implícito que omita `access.admin`.
- Cambios al contrato de login, reset de contraseña o a las operaciones REST genéricas de auth.
