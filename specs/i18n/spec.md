# Spec Internacionalización de la interfaz Admin — FlexiCMS

- **Referencia:** `specs/README.md`; documentación de referencia `docs/configuration/i18n.mdx` (Astro y Payload como inspiración conceptual, no como contrato).
- **Ámbito:** traducción de la interfaz de administración de FlexiCMS en Astro y Svelte 5, incluida la preferencia de idioma de interfaz y los labels configurados de colecciones y campos.
- **Última actualización:** 2026-12-26
- **Estado:** ✅ Fases 1–5 completadas y verificadas (2026-12-26): tests SSR, traducciones, typecheck/build, test de sincronización entre islas/instancia/listeners (`admin-i18n-sync.spec.ts`) y QA manual en navegador del selector (sin reload, `html lang`, persistencia SSR, aislamiento por `instanceId`).
- **Depende de:** configuración `FlexiCmsConfig` en `@flexicms/core`, integración/rutas Admin de `@flexicms/astro` y suite Vitest existente.

## Contexto y arquitectura actual

El monorepo usa `pnpm` con `packages/*`, `templates/*` y `test`. `@flexicms/core` define `FlexiCmsConfig`, `AdminConfig` y `defineConfig()` (`packages/core/src/flexi/types.ts`, `packages/core/src/flexi/index.ts`). `@flexicms/astro` registra las rutas y middleware (`packages/astro/src/index.ts`, `packages/astro/src/injector/admin.ts`) y contiene el panel, sus páginas Astro y sus componentes Svelte.

Las páginas Astro preparan datos SSR y montan islas Svelte separadas con `client:load`. `AdminLayout.astro` monta, entre otros, `Sidebar.svelte`; las páginas montan raíces independientes como `Dashboard.svelte`, `CollectionView.svelte`, `DocForm.svelte`, `GlobalView.svelte` y `VersionDiff.svelte`. `AuthLayout.astro` también se renderiza por separado. Los contextos Svelte existentes, por ejemplo en `DocForm.svelte` y `FieldRenderer.svelte`, solo fluyen dentro de su árbol Svelte: no cruzan layouts Astro ni islas independientes.

La persistencia actual de preferencias pasa por `/api/admin/preferences`: el estado del sidebar se guarda en una cookie y otras preferencias utilizan la sesión de Astro. La ruta está en `packages/astro/src/pages/api/admin/preferences.ts`. El idioma de interfaz no debe exigir autenticación.

Los paquetes del monorepo exportan código fuente TypeScript. La raíz de `@flexicms/astro` (`packages/astro/src/index.ts`) contiene imports de Node (`node:fs`), por lo que los componentes cliente deben usar una entrada pública cliente separada para helpers de Svelte.

La suite de pruebas es Vitest (`test/vitest.config.ts`) con proyectos Node `unit`, `int` y `ssr`; no se identifica un entorno DOM/browser automatizado en el estado actual.

## Requisitos

### R1 — Alcance y separación de responsabilidades

- **R1.1** La funcionalidad de esta spec traduce cadenas propias de la interfaz Admin y los labels configurados por el usuario para colecciones y campos. No traduce documentos ni contenido editorial.
- **R1.2** La selección del idioma de interfaz es independiente de `locale`, `fallback-locale`, `localized` y de la localización de contenido/API.
- **R1.3** `@flexicms/translations` contiene recursos, tipos y lógica de traducción pura; no depende de Astro, Svelte ni de otro framework.
- **R1.4** `@flexicms/astro` integra recursos/configuración con SSR, rutas, persistencia y componentes Svelte.
- **R1.5** `@flexicms/core` no incorpora runtime ni dependencia de traducciones. Como `AdminConfig` pertenece a Core, puede añadir únicamente el tipo estructural y serializable de `admin.i18n`; ese tipo no debe importar tipos o valores de `@flexicms/translations`.
- **R1.6** No se crea `@flexicms/ui` para esta funcionalidad.
- **R1.7** No se incorporan dependencias externas de i18n sin evidencia de que las capacidades nativas no cubran un requisito.

### R2 — Recursos de idioma

- **R2.1** El inglés (`en`) es el idioma predeterminado y fallback por defecto.
- **R2.2** Los idiomas integrados iniciales son `en`, `es`, `ca` y `fr`, cada uno en un archivo independiente.
- **R2.3** El recurso inglés define la forma canónica del diccionario. Las claves se agrupan por namespace funcional y usan nombres estables en inglés.
- **R2.4** TypeScript detecta claves/ramas ausentes y tipos incompatibles en los recursos integrados. Los diccionarios de overrides del consumidor pueden ser parciales.
- **R2.5** Incorporar una clave requiere añadirla al inglés y completar la forma esperada en los recursos integrados.
- **R2.6** El paquete expone exports por idioma para permitir importar recursos individualmente. No se obliga a un consumidor a importar idiomas no soportados por su Admin.
- **R2.7** Los nombres visibles de idiomas se muestran en su idioma nativo. Se puede usar `Intl.DisplayNames`; un idioma personalizado debe seguir siendo identificable aunque el runtime no conozca su etiqueta.

### R3 — Traductor independiente del framework

- **R3.1** `createTranslator()` recibe un idioma actual, un idioma fallback y recursos indexados por código de idioma; devuelve `t(key, variables?)`.
- **R3.2** Las claves se escriben como paths anidados con puntos, por ejemplo `general.save` y `collections.selectedCount`.
- **R3.3** Las claves válidas se infieren desde el árbol inglés; no se admiten claves arbitrarias en los componentes FlexiCMS.
- **R3.4** Una clave ausente en el idioma actual se resuelve desde el idioma fallback. Si falta en ambos, `t()` devuelve la clave en formato dot-path; no lanza ni devuelve `undefined`.
- **R3.5** Los recursos personalizados se fusionan profundamente por idioma sobre los integrados. Un override de una clave no elimina las demás claves del namespace.
- **R3.6** Se soporta interpolación de variables con `{{variable}}`. Valores interpolables son texto o número. Los marcadores sin valor se conservan para facilitar la detección del error. El resultado es texto, no HTML.
- **R3.7** Se soporta pluralización básica mediante una entrada plural con `one` y `other` como mínimo, seleccionada con `Intl.PluralRules` para el idioma activo. El traductor recibe `count` en las variables y aplica la interpolación después de seleccionar la variante.
- **R3.8** No se implementa un motor de formatos. Los componentes pueden usar `Intl.NumberFormat` e `Intl.DateTimeFormat` con `i18n.language` cuando presenten cantidades o fechas.

API conceptual:

```ts
const t = createTranslator({
  language: 'es',
  fallbackLanguage: 'en',
  translations: { en, es },
})

t('general.save')
t('collections.selectedCount', { count: 2 })
```

El contrato exacto de tipos podrá adaptarse a TypeScript, pero debe preservar las garantías de esta sección.

### R4 — Configuración de FlexiCMS

- **R4.1** La configuración se incorpora bajo `admin.i18n`, respetando `FlexiCmsConfig` y `defineConfig()` existentes.
- **R4.2** La forma ofrece `fallbackLanguage`, `supportedLanguages` (mapa de código a recurso) y `translations`; la spec no introduce detección de rutas ni API paralela fuera de `admin`.
- **R4.3** Por defecto, `fallbackLanguage` es `en` y el único idioma integrado/disponible para selector es `en`. Los demás recursos se importan explícitamente desde el proyecto consumidor.
- **R4.4** `fallbackLanguage` debe tener un recurso resoluble, aunque no esté habilitado en el selector. La configuración inválida se rechaza con un mensaje de error claro.
- **R4.5** `supportedLanguages` limita el selector y sus claves son códigos de idioma cuyos valores son los recursos importados por la aplicación. Un idioma personalizado debe tener un diccionario que satisfaga el tipo estructural; las claves ausentes pueden recurrir al fallback.
- **R4.6** `translations` admite overrides parciales y namespaces adicionales del proyecto sobre los recursos soportados; no obliga a modificar archivos del paquete.
- **R4.7** El código de configuración de Core solo describe la forma de los datos y no importa el runtime de `@flexicms/translations`.

Ejemplo de configuración previsto (orientativo):

```ts
import { en } from '@flexicms/translations/languages/en'
import { es } from '@flexicms/translations/languages/es'

export default defineConfig({
  // ...
  admin: {
    user: 'users',
    i18n: {
      fallbackLanguage: 'en',
      supportedLanguages: { en, es },
      translations: {
        es: {
          custom: {
            // namespace can be anything you want
            welcome: 'Bienvenido a {{site}}' 
          },
          // override existing translation key
          general: { 
            save: 'Guardar' 
          },          
        },
      },
    },
  },
})
```

### R5 — Contexto y reactividad Svelte 5

- **R5.1** El acceso a traducciones se ofrece mediante un helper Svelte-nativo llamado `getTranslation()`, no `useTranslation()`.
- **R5.2** El proveedor/contexto se inicializa sincrónicamente desde cada raíz Svelte del Admin. El contexto usa una clave privada (por ejemplo, `Symbol`) y solo está disponible para descendientes de esa raíz.
- **R5.3** El contexto expone `t`, `i18n.language`, idiomas disponibles y una operación `setLanguage()` validada.
- **R5.4** El idioma es `$state`; el traductor es `$derived` del idioma y de los recursos. Una referencia estable a `t()` debe consultar el traductor vigente al ejecutarse.
- **R5.5** Se usan runes y handlers de Svelte 5 (`$state`, `$derived`, `$props`, `onclick`); no se utilizan `$:`, stores globales ni APIs de React.
- **R5.6** Un componente que llama `getTranslation()` sin el contexto del Admin recibe un error explícito y descriptivo; no se devuelve una traducción silenciosa incorrecta.
- **R5.7** Cada raíz crea estado aislado. No se almacena estado mutable por request en un módulo compartido del servidor.
- **R5.8** Puesto que las islas Astro son raíces Svelte independientes, el cambio se propaga mediante un evento cliente de ámbito de documento con `language` e identificador de instancia Admin. Cada raíz valida el evento y actualiza su propio `$state`; instala y limpia su listener durante su ciclo de vida.
- **R5.9** El identificador de instancia se genera una vez por respuesta/página y se pasa a las islas correspondientes. Los cambios de una instancia no alteran otras instancias que pudieran coexistir en el documento.
- **R5.10** Las cadenas Svelte se actualizan sin recargar ni desmontar la página. El markup textual Astro se traduce durante SSR y se marca para que un adaptador cliente pequeño pueda actualizar las cadenas estáticas, atributos traducibles y `html lang` al recibir el evento.
- **R5.11** Los helpers cliente se exportan desde una entrada cliente independiente de la raíz de `@flexicms/astro`, para evitar que la importación de componentes cargue el `node:fs` de la integración.

API de consumo prevista:

```svelte
<script lang="ts">
  import { getTranslation } from '@flexicms/astro/client'

  const { t, i18n } = getTranslation()
</script>

<button>{t('general.save')}</button>
<p>{i18n.language}</p>
```

### R6 — Idioma inicial y persistencia

- **R6.1** El idioma inicial del SSR se resuelve desde la cookie válida de preferencia; si falta o ya no está habilitado, se usa `admin.i18n.fallbackLanguage`.
- **R6.2** El cambio de idioma es inmediato en la UI y no espera a que termine la persistencia.
- **R6.3** La preferencia se guarda como cookie mediante la ruta existente `/api/admin/preferences`, que actualmente admite persistencia sin usuario autenticado para el sidebar.
- **R6.4** La ruta valida el idioma contra `supportedLanguages`; no permite establecer códigos arbitrarios ni cambia el idioma de contenido/API.
- **R6.5** La cookie tiene `path=/`, `SameSite=Lax` y una vida útil razonable. La preferencia no contiene datos sensibles.
- **R6.6** No se requiere autenticación ni que exista una colección de usuarios. La sesión de Astro no es el único mecanismo de persistencia.
- **R6.7** No se requiere detección de navegador en v1. `Accept-Language` podrá evaluarse en el futuro sin habilitar el routing i18n de Astro.
- **R6.8** La página Admin y las páginas de autenticación establecen `lang` en el HTML según el idioma SSR. La selección debe estar disponible también antes de autenticarse.

### R7 — Catálogo inicial y límites del contenido traducible

- **R7.1** Se traducen cadenas propias de las capacidades existentes —navegación, dashboard, formularios, validación, auth, uploads, modales, notificaciones, búsqueda, paginación y versiones— además de los labels configurados de colecciones y campos.
- **R7.2** El inventario siguiente es la primera entrega de claves y debe verificarse contra la implementación al migrar los componentes. No representa funcionalidades nuevas.
- **R7.3** Los labels configurados de colecciones (`labels.singular`/`labels.plural`), campos (`label`) y labels singular/plural de `array`/`blocks` y block configs pueden ser strings o mapas `{ [language]: string }`. Se muestra el idioma activo del Admin; si falta, se usa `admin.i18n.fallbackLanguage` y después el label generado desde `slug`/`name`.
- **R7.4** Los valores de campos, datos, contenido editorial y nombres de documentos definidos por usuarios no se traducen.
- **R7.5** El inglés es la fuente del inventario de cadenas propias del Admin. La interfaz existente contiene cadenas en ambos idiomas, por lo que su migración normaliza primero las claves y textos en inglés. Los labels configurados quedan fuera de ese catálogo y se traducen desde la configuración.

| Clave | Inglés | Español | Catalán | Francés | Área/componente actual |
| --- | --- | --- | --- | --- | --- |
| `navigation.dashboard` | Dashboard | Panel | Tauler | Tableau de bord | `Dashboard.svelte`, título SSR |
| `navigation.collections` | Collections | Colecciones | Col·leccions | Collections | `Sidebar.svelte`, `Dashboard.svelte` |
| `navigation.globals` | Globals | Globales | Globals | Globaux | `Sidebar.svelte`, `Dashboard.svelte` |
| `general.collapseNavigation` | Collapse navigation | Contraer navegación | Replega la navegació | Réduire la navigation | `Sidebar.svelte` |
| `general.expandNavigation` | Expand navigation | Expandir navegación | Desplega la navegació | Développer la navigation | `Sidebar.svelte` |
| `general.language` | Language | Idioma | Idioma | Langue | Selector (pendiente) |
| `general.logOut` | Log out | Cerrar sesión | Tanca la sessió | Se déconnecter | `LogoutButton.svelte` |
| `general.save` | Save | Guardar | Desa | Enregistrer | `DocForm.svelte`, `GlobalView.svelte` |
| `general.cancel` | Cancel | Cancelar | Cancel·la | Annuler | `ConfirmModal.svelte`, uploads |
| `general.confirm` | Confirm | Confirmar | Confirma | Confirmer | `ConfirmModal.svelte` |
| `general.createNew` | Create new | Crear nuevo | Crea’n un de nou | Créer | `CollectionView.svelte` |
| `general.columns` | Columns | Columnas | Columnes | Colonnes | `CollectionView.svelte`, `ColumnsPanel.svelte` |
| `general.actions` | Actions | Acciones | Accions | Actions | `CollectionView.svelte` |
| `general.duplicate` | Duplicate | Duplicar | Duplica | Dupliquer | colección/documento |
| `general.delete` | Delete | Eliminar | Suprimeix | Supprimer | colección/documento |
| `general.restore` | Restore | Restaurar | Restaura | Restaurer | documento/papelera/versiones |
| `general.list` | List | Lista | Llista | Liste | vista de uploads |
| `general.grid` | Grid | Cuadrícula | Graella | Grille | vista de uploads |
| `general.trash` | Trash | Papelera | Paperera | Corbeille | `CollectionView.svelte` |
| `general.emptyTrash` | Empty trash | Vaciar papelera | Buida la paperera | Vider la corbeille | `CollectionView.svelte` |
| `general.searchPlaceholder` | Search {{label}}… | Buscar en {{label}}… | Cerca a {{label}}… | Rechercher dans {{label}}… | `CollectionView.svelte` |
| `general.noResults` | No results for “{{query}}”. | No hay resultados para «{{query}}». | No hi ha resultats per a «{{query}}». | Aucun résultat pour « {{query}} ». | `CollectionView.svelte`, `JoinField.svelte` |
| `general.noDocuments` | No documents yet. | Todavía no hay documentos. | Encara no hi ha documents. | Aucun document pour le moment. | `CollectionView.svelte` |
| `general.selectedCount` | one: {{count}} item selected; other: {{count}} items selected | one: {{count}} elemento seleccionado; other: {{count}} elementos seleccionados | one: {{count}} element seleccionat; other: {{count}} elements seleccionats | one: {{count}} élément sélectionné; other: {{count}} éléments sélectionnés | `CollectionView.svelte` |
| `general.previousPage` | Previous page | Página anterior | Pàgina anterior | Page précédente | `CollectionView.svelte` |
| `general.nextPage` | Next page | Página siguiente | Pàgina següent | Page suivante | `CollectionView.svelte` |
| `general.pageSummary` | {{start}}–{{end}} of {{total}} | {{start}}–{{end}} de {{total}} | {{start}}–{{end}} de {{total}} | {{start}}–{{end}} sur {{total}} | `CollectionView.svelte` |
| `auth.email` | Email | Correo electrónico | Correu electrònic | E-mail | formularios de auth |
| `auth.password` | Password | Contraseña | Contrasenya | Mot de passe | `LoginForm.svelte` |
| `auth.logIn` | Log in | Iniciar sesión | Inicia la sessió | Se connecter | login/verificación |
| `auth.loggingIn` | Logging in… | Iniciando sesión… | S’està iniciant la sessió… | Connexion… | `LoginForm.svelte` |
| `auth.forgotPassword` | Forgot your password? | ¿Olvidaste tu contraseña? | Has oblidat la contrasenya? | Mot de passe oublié ? | `LoginForm.svelte` |
| `auth.invalidCredentials` | Invalid credentials. | Credenciales no válidas. | Credencials no vàlides. | Identifiants invalides. | `LoginForm.svelte` |
| `auth.verifyEmail` | Verify your email before logging in. | Verifica tu correo electrónico antes de iniciar sesión. | Verifica el correu electrònic abans d’iniciar la sessió. | Vérifiez votre adresse e-mail avant de vous connecter. | `LoginForm.svelte` |
| `auth.accountLocked` | Account locked after too many attempts. | Cuenta bloqueada por demasiados intentos. | Compte bloquejat per massa intents. | Compte verrouillé après trop de tentatives. | `LoginForm.svelte` |
| `errors.connection` | Could not connect to the server. | No se pudo conectar con el servidor. | No s’ha pogut connectar amb el servidor. | Impossible de se connecter au serveur. | formularios de auth |
| `fields.readOnly` | Read-only | Solo lectura | Només lectura | Lecture seule | `FieldWrapper.svelte` |
| `fields.unique` | Must be unique | Debe ser único | Ha de ser únic | Doit être unique | `FieldWrapper.svelte` |
| `fields.collapseAll` | Collapse all | Contraer todo | Replega-ho tot | Tout réduire | `ArrayEditor.svelte` |
| `fields.showAll` | Show all | Mostrar todo | Mostra-ho tot | Tout afficher | `ArrayEditor.svelte` |
| `fields.dragToReorder` | Drag to reorder | Arrastra para reordenar | Arrossega per reordenar | Faites glisser pour réorganiser | arrays/bloques/colecciones |
| `fields.missingOptions` | Configure `options` for this field. | Configura `options` para este campo. | Configura `options` per a aquest camp. | Configurez `options` pour ce champ. | `FieldRenderer.svelte` |
| `fields.keepCurrentPassword` | Leave blank to keep the current password | Déjalo vacío para conservar la contraseña actual | Deixa-ho en blanc per mantenir la contrasenya actual | Laissez vide pour conserver le mot de passe actuel | `FieldRenderer.svelte` |
| `validation.correctErrors` | Please correct the highlighted errors. | Corrige los errores marcados. | Corregeix els errors marcats. | Veuillez corriger les erreurs signalées. | formularios de documento/global |
| `validation.invalidFields` | The following fields are invalid ({{count}}): | Los siguientes campos no son válidos ({{count}}): | Els següents camps no són vàlids ({{count}}): | Les champs suivants sont invalides ({{count}}) : | `DocForm.svelte` (toast de validación) |
| `validation.errorsCount` | one: {{count}} Error; other: {{count}} Errors | one: {{count}} error; other: {{count}} errores | one: {{count}} error; other: {{count}} errors | one: {{count}} erreur; other: {{count}} erreurs | `ErrorPill.svelte` |
| `notifications.saved` | Saved | Guardado | Desat | Enregistré | `DocForm.svelte`, `GlobalView.svelte` |
| `notifications.draftSaved` | Draft saved | Borrador guardado | Esborrany desat | Brouillon enregistré | formularios con Drafts |
| `notifications.columnsSaveFailed` | Could not save columns. | No se pudieron guardar las columnas. | No s’han pogut desar les columnes. | Impossible d’enregistrer les colonnes. | `CollectionView.svelte` |
| `upload.selectFile` | Select file | Seleccionar archivo | Selecciona un fitxer | Sélectionner un fichier | `DocForm.svelte` |
| `upload.replaceFile` | Replace file | Reemplazar archivo | Substitueix el fitxer | Remplacer le fichier | `DocForm.svelte` |
| `upload.preview` | Preview | Vista previa | Previsualització | Aperçu | `DocForm.svelte` |
| `version.compareVersions` | Compare versions | Comparar versiones | Compara versions | Comparer les versions | `VersionDiff.svelte` |
| `version.restoreThisVersion` | Restore this version | Restaurar esta versión | Restaura aquesta versió | Restaurer cette version | `VersionDiff.svelte` |

El inventario se amplía durante la migración a partir de las cadenas reales de `CollectionView.svelte`, `DocForm.svelte`, `GlobalView.svelte`, los componentes de campos y uploads, autenticación, trash y versiones. El inventario no autoriza añadir funcionalidades que no existan.

### R8 — Verificación

- **R8.1** Tests puros cubren claves, fallback, clave ausente, overrides, interpolación y pluralización.
- **R8.2** Tests de tipos cubren claves válidas/inválidas y estructura de los idiomas integrados.
- **R8.3** Tests SSR cubren idioma/cookie, `html lang` y cadenas renderizadas con la traducción seleccionada.
- **R8.4** Tests de integración cubren cambio reactivo sincronizado entre islas, aislamiento por instancia, idioma guardado obsoleto y persistencia sin usuario.
- **R8.5** Se utilizan Vitest y los proyectos de prueba existentes; no se añade una herramienta de testing en esta fase.
- **R8.6** Build/typecheck verifican la entrada cliente de `@flexicms/astro` y los exports ESM de `@flexicms/translations`.
- **R8.7** Dado que la suite actual no identifica pruebas DOM/browser automatizadas, el cambio visual en tiempo real incluye QA manual documentado hasta disponer de un runner existente que lo cubra.

## Criterios de aceptación (Definition of Done)

- [x] R1: la lógica de traducción, integración Astro/Svelte y tipos estructurales de configuración permanecen separados; Core no tiene dependencia de runtime i18n.
- [x] R2: los cuatro recursos iniciales son archivos separados, están tipados desde inglés y tienen exports individuales.
- [x] R3: traductor tipado con fallback, interpolación y pluralización básica funciona sin dependencias externas.
- [x] R4: `admin.i18n` valida `fallbackLanguage`, el mapa de recursos habilitados y overrides sin exigir imports runtime en Core.
- [x] R5: contexto `getTranslation()` Svelte 5, reactividad sin recarga, propagación entre islas e aislamiento SSR funcionan.
- [x] R6: cookie validada permite idioma SSR y preferencia anónima; un idioma obsoleto cae al predeterminado.
- [x] R7: las cadenas propias del Admin del inventario inicial y las identificadas durante la migración se traducen en `en`, `es`, `ca` y `fr`; los labels de colecciones/campos se resuelven desde su mapa por idioma con fallback, sin traducir valores ni contenido. Evidencia: `packages/translations/src/languages/{en,es,ca,fr}.ts`, `packages/core/src/flexi/labels.ts` y componentes/rutas Admin.
- [x] R8: los tests SSR de configuración/cookie/`html lang`/strings y persistencia anónima/fallback pasan (`test/astro/ssr/admin-i18n-ssr.spec.ts`); también pasan tests de traducciones, `pnpm test:ssr`, typecheck de Astro y build de `templates/basic`. Test de sincronización entre islas/aislamiento por `instanceId`/listeners añadido en `test/astro/ssr/admin-i18n-sync.spec.ts` (helper `packages/astro/src/admin-i18n-sync.ts` usado por `svelte-i18n.svelte.ts`). QA manual/visual 2026-12-26 en Chrome real: `/admin/account` cambió `en→es` sin reload (marker preservado, `<html lang="es">`, `Configuración de FlexiCMS`, labels `Idioma`/`Tema del Admin`, sidebar `Artículos`, botón `Guardar`, `aria-label="Idioma"`), persistió SSR en `/admin/c/products` (`Productos`, `Crear nuevo`, `Acciones`); evento de otra instancia ignorado y evento de la misma instancia cambió `h1 Productos→Productes` y sidebar `Artículos→Articles` entre islas; preferencia restaurada a `en`.

## Fuera de alcance

- Traducción/localización del contenido editorial, documentos, valores de campos y globals; solo se localizan los labels configurados de colecciones y campos.
- Implementar `locale`, `fallback-locale`, `localized`, localización de REST/Local API, `req.locale` u otros pendientes de las specs de API.
- Rutas localizadas, prefijos de idioma, middleware i18n de Astro y `astro:i18n` routing.
- Crear `@flexicms/ui`, introducir React o replicar providers/APIs React de Payload.
- Sincronizar preferencias por usuario, entre dispositivos o entre navegadores.
- Detección automática de `Accept-Language` en la primera versión.
- RTL, catálogo de idiomas de Payload, traducción automática y sistema de plugins de idiomas.
- Motor propio de formato de números/fechas o dependencia de i18n.
