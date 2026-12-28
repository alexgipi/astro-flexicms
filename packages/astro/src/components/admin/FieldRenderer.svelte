<script lang="ts">
    import { getTranslation } from "../../svelte-i18n.svelte";
    import {
        formatFieldLabel,
        resolveConfiguredLabel,
    } from "@flexicms/core/flexi/labels";
    const translation = getTranslation();
    const { t } = translation;
    import { getContext } from "svelte";
    import {
        evalFieldCondition,
        validateFieldMeta,
        type CollectErrorsArgs,
    } from "@flexicms/core/admin/field-form";
    import type { FormFieldMeta } from "@flexicms/core/admin/form-meta";
    import type { OpenFormDrawer } from "@flexicms/core/admin/form-drawer";
    import type { VariantOptionGroupsBootstrap } from "@flexicms/core/commerce/variant-option-groups";
    import type { RelationshipTargetsBootstrap } from "../../lib/relationship-targets-server";
    import FieldWrapper from "./FieldWrapper.svelte";
    import TextField from "./TextField.svelte";
    import SelectField from "./SelectField.svelte";
    import RadioField from "./RadioField.svelte";
    import CheckboxField from "./CheckboxField.svelte";
    import JsonField from "./JsonField.svelte";
    import CodeField from "./CodeField.svelte";
    import RichTextField from "./RichText/field/RichTextField.svelte";
    import PointField from "./PointField.svelte";
    import ArrayEditor from "./ArrayEditor.svelte";
    import BlockEditor from "./BlockEditor.svelte";
    import GroupEditor from "./GroupEditor.svelte";
    import RowField from "./RowField.svelte";
    import CollapsibleField from "./CollapsibleField.svelte";
    import TabsField from "./TabsField.svelte";
    import JoinField from "./JoinField.svelte";
    import UploadReferenceField from "./UploadReferenceField.svelte";
    import RelationshipField from "./RelationshipField.svelte";
    import VariantOptionsField from "./VariantOptionsField.svelte";
    import UIField from "./UIField.svelte";
    import SlugField from "./SlugField.svelte";
    import { importMap } from "@flexicms/import-map";

    interface Props {
        field: FormFieldMeta;
        /** Path del campo (`gallery` o `gallery.0.url`). */
        path: string;
        /** Valor draft en ese path. */
        value: unknown;
        /** Valor original del documento antes de convertir referencias a IDs de draft. */
        initialValue?: unknown;
        /** Datos del draft completo; para actualizarlos, usar `oninput`. */
        data: Record<string, unknown>;
        /** Objeto padre del campo (draft para top-level, fila para anidados). */
        sibling: Record<string, unknown>;
        /** Errores por path (`{ 'gallery': msg, 'gallery.0.url': msg }`). */
        errors: Record<string, string>;
        mode: "create" | "edit";
        id?: unknown;
        disabled: boolean;
        /** Actualiza el draft en un path; los custom components pueden usar cualquier path. */
        oninput: (path: string, value: unknown) => void;
        /** Estado editable/desbloqueado del campo slug. */
        autogenActive?: boolean;
        onAutogenToggle?: (checked: boolean) => void;
        /** Extra (top-level, `slug`): regenerar **este** slug desde su campo `useAsSlug`. */
        onRegenerate?: () => void;
        /** Validación en vivo del campo (sobrescribe la default de tipo). */
        liveValidate?: (
            path: string,
            field: FormFieldMeta,
            newValue: unknown,
        ) => string | undefined;
        variantOptionsInitial?: VariantOptionGroupsBootstrap | null;
        onJoinRefresh?: (path: string, value: unknown) => void;
        draftsEnabled?: boolean;
        /** Oculta el hint de unicidad en presentaciones especiales del campo. */
        hideUniqueHint?: boolean;
        /** Permite reemplazar el placeholder predeterminado del campo password. */
        passwordPlaceholder?: string;
    }

    let {
        field,
        path,
        value,
        initialValue = undefined,
        data,
        sibling,
        errors,
        mode,
        id = undefined,
        disabled,
        oninput,
        autogenActive = false,
        onAutogenToggle = undefined,
        onRegenerate = undefined,
        liveValidate = undefined,
        variantOptionsInitial = null,
        onJoinRefresh = undefined,
        draftsEnabled = false,
        hideUniqueHint = false,
        passwordPlaceholder = undefined,
    }: Props = $props();

    const getOwnerCollection = getContext<(() => string) | undefined>(
        "flexicms:ownerCollection",
    );
    const withinGroup = getContext<boolean>("flexicms:withinGroup") ?? false;
    const ownerCollection = getOwnerCollection?.() ?? "";
    const getOwnerGlobal = getContext<(() => string) | undefined>(
        "flexicms:ownerGlobal",
    );
    const ownerGlobal = getOwnerGlobal?.() ?? "";
    const openFormDrawer = getContext<OpenFormDrawer | undefined>(
        "flexicms:openFormDrawer",
    );
    const relationshipTargets = getContext<RelationshipTargetsBootstrap | undefined>(
        "flexicms:relationshipTargets",
    );

    function relationshipTargetsFor(fieldPath: string) {
        const key = fieldPath
            .split(".")
            .filter((segment) => !/^\d+$/.test(segment))
            .join(".");
        return relationshipTargets?.[key];
    }
    const updateDraftPath = getContext<
        ((path: string, value: unknown) => void) | undefined
    >("flexicms:updateDraftPath");
    const getInitialData = getContext<
        (() => Record<string, unknown> | null) | undefined
    >("flexicms:initialData");
    const getSubmittedErrors = getContext<
        (() => Record<string, string>) | undefined
    >("flexicms:submittedErrors");
    const submittedErrors = $derived(getSubmittedErrors?.() ?? {});
    const flushDraft = getContext<(() => Promise<void>) | undefined>(
        "flexicms:flushDraft",
    );
    const initialData = $derived(getInitialData?.() ?? data);
    const operation = $derived(mode === "create" ? "create" : "update");

    const visible = $derived(
        evalFieldCondition(field, data, sibling, operation, path),
    );

    const required = $derived(
        Boolean(
                !(field.type === "group" && !field.name) &&
                field.required,
        ),
    );

    const validationArgs = $derived<CollectErrorsArgs>({
        mode,
        id,
        root: data,
        event: "onChange",
    });

    /** Id del control para el `<label for>` (los arrays no tienen control único). */
    const controlId = $derived("fld-" + path.replace(/\./g, "-"));

    /** Label visible: el configurado o, por defecto, el name formateado (Payload-style). */
    const fieldLabel = $derived(
        resolveConfiguredLabel(
            field.label,
            translation.i18n.language,
            translation.i18n.fallbackLanguage,
            formatFieldLabel(field.name ?? ""),
        ),
    );

    /** Path base de un contenedor de layout: su `path` llega con sufijo '.' (por no tener nombre). */
    const containerBase = $derived(
        path.endsWith(".") ? path.slice(0, -1) : path,
    );

    let CustomComponent = $derived(
        field?.components?.Field
            ? (importMap as Record<string, any>)[field.components.Field]
            : undefined,
    );

    function emit(newValue: unknown) {
        oninput(path, newValue);
        // Al editar en vivo, el error deja de estar asociado a la validación de
        // submit (toast): los índices de bloque solo tienen sentido mientras se
        // muestra ese toast. En richText cualquier cambio limpia el origen submit
        // de los bloques de ese campo.
        const submitted = getSubmittedErrors?.();
        if (submitted) {
            delete submitted[path];
            if (field.type === "richText") {
                const prefix = `${path}.block.`;
                for (const key of Object.keys(submitted)) {
                    if (key.startsWith(prefix)) delete submitted[key];
                }
            }
        }
        // Valida el campo (live override o default de tipo) y, si es array, cada fila.
        errors[path] = liveValidate
            ? (liveValidate(path, field, newValue) ?? "")
            : (validateFieldMeta(
                  field,
                  newValue,
                  path,
                  validationArgs,
                  sibling,
              ) ?? "");
        if (field.type === "array") validateRows();
        if (field.type === "blocks") validateBlocks();
        if (field.type === "group") validateGroup();
    }

    /**
     * API general para componentes personalizados: su propio campo pasa por la
     * validación normal; cualquier otro path se actualiza en el draft raíz.
     */
    function handleCustomInput(targetPath: string, newValue: unknown) {
        if (targetPath === path) {
            emit(newValue);
        } else if (updateDraftPath) {
            updateDraftPath(targetPath, newValue);
        } else {
            oninput(targetPath, newValue);
        }
    }

    /** Valida recursivamente `fields` por path aplicando contenedores layout (transparentes). */
    function validateChildren(
        metaFields: readonly FormFieldMeta[],
        holder: Record<string, unknown>,
        base: string,
    ) {
        for (const m of metaFields) {
            if (m.type === "row" || m.type === "collapsible" || (m.type === "group" && !m.name)) {
                validateChildren(m.fields ?? [], holder, base);
                continue;
            }
            if (m.type === "tabs") {
                for (const tab of m.tabs ?? []) {
                    if (tab.name) {
                        const tabValue = holder[tab.name];
                        validateChildren(
                            tab.fields ?? [],
                            tabValue &&
                                typeof tabValue === "object" &&
                                !Array.isArray(tabValue)
                                ? (tabValue as Record<string, unknown>)
                                : {},
                            base ? `${base}.${tab.name}` : tab.name,
                        );
                    } else {
                        validateChildren(tab.fields ?? [], holder, base);
                    }
                }
                continue;
            }
            const nestedPath = base ? `${base}.${m.name}` : m.name;
            errors[nestedPath] =
                validateFieldMeta(
                    m,
                    holder[m.name],
                    nestedPath,
                    validationArgs,
                    holder,
                ) ?? "";
        }
    }

    function validateGroup() {
        const group =
            value && typeof value === "object" && !Array.isArray(value)
                ? value
                : {};
        validateChildren(
            field.fields ?? [],
            group as Record<string, unknown>,
            path,
        );
    }

    function validateRows() {
        const rows = Array.isArray(value) ? value : [];
        for (let i = 0; i < rows.length; i += 1) {
            const row = rows[i] as Record<string, unknown>;
            if (!row || typeof row !== "object" || Array.isArray(row)) continue;
            validateChildren(field.fields ?? [], row, `${path}.${i}`);
        }
    }

    function validateBlocks() {
        const rows = Array.isArray(value) ? value : [];
        for (let i = 0; i < rows.length; i += 1) {
            const row = rows[i] as Record<string, unknown>;
            if (!row || typeof row !== "object" || Array.isArray(row)) continue;
            const block = (field.blocks ?? []).find(
                (b) => b.slug === String(row.blockType ?? ""),
            );
            validateChildren(block?.fields ?? [], row, `${path}.${i}`);
        }
    }
</script>

{#if visible}
    {#if field.type === "row" || field.type === "collapsible" || field.type === "tabs"}
        {#if field.type === "row"}
            <RowField
                {field}
                basePath={containerBase}
                {sibling}
                {data}
                {mode}
                {id}
                {disabled}
                {errors}
                {oninput}
                {autogenActive}
                {onAutogenToggle}
                {liveValidate}
            />
        {:else if field.type === "collapsible"}
            <CollapsibleField
                {field}
                basePath={containerBase}
                {sibling}
                {data}
                {mode}
                {id}
                {disabled}
                {errors}
                {oninput}
                {autogenActive}
                {onAutogenToggle}
                {liveValidate}
            />
        {:else if field.type === "group"}
            <GroupEditor
                {field}
                basePath={containerBase}
                {sibling}
                {data}
                {mode}
                {id}
                {disabled}
                {errors}
                {oninput}
                {autogenActive}
                {onAutogenToggle}
                {liveValidate}
            />
        {:else}
            <TabsField
                {field}
                basePath={containerBase}
                {sibling}
                {data}
                {mode}
                {id}
                {disabled}
                {errors}
                {oninput}
                {autogenActive}
                {onAutogenToggle}
                {liveValidate}
            />
        {/if}
    {:else if field.type === "ui"}
        <UIField {field} {data} />
    {:else}
        {#each Array.isArray(field?.components?.beforeInput) ? field.components.beforeInput : field?.components?.beforeInput ? [field.components.beforeInput] : [] as ref}
            <svelte:component
                this={(importMap as Record<string, any>)[ref]}
                {field}
                {path}
                {value}
                {initialValue}
                {data}
                {initialData}
                {sibling}
                {errors}
                {mode}
                {id}
                {disabled}
                {draftsEnabled}
                {flushDraft}
                {onJoinRefresh}
                oninput={handleCustomInput}
            />
        {/each}
        {#if CustomComponent}
            <div data-field-path={path}>
                <CustomComponent
                    {field}
                    {path}
                    {value}
                    {initialValue}
                    {data}
                    {initialData}
                    {sibling}
                    {errors}
                    {mode}
                    {id}
                    {disabled}
                    {draftsEnabled}
                    {flushDraft}
                    {onJoinRefresh}
                    oninput={handleCustomInput}
                />
            </div>
        {:else}
            <div
                class="fr field-type field-type--{field.type}"
                data-field-path={path}
                class:field-type--group--top-level={field.type === "group" &&
                    !withinGroup}
                class:field-type--group--within-group={field.type === "group" &&
                    withinGroup}
            >
                <FieldWrapper
                    label={fieldLabel}
                    {required}
                    readOnlyHint={disabled}
                    uniqueHint={field.unique === true && !hideUniqueHint}
                    localized={field.localized === true}
                    description={field.description}
                    error={errors[path]}
                    inline={field.type === "checkbox"}
                    hideLabel={field.type === "array" || field.type === "group" || field.type === "join"}
                    htmlFor={field.type === "array" ||
                    field.type === "blocks" ||
                    field.type === "group" ||
                    field.type === "upload"
                        ? undefined
                        : controlId}
                    components={field.components}
                    {field}
                    {path}
                    {value}
                    {data}
                    {sibling}
                    {mode}
                >
                    {#if field.type === "array"}
                        <ArrayEditor
                            {field}
                            {path}
                            value={Array.isArray(value) ? value : []}
                            {data}
                            {mode}
                            {id}
                            {disabled}
                            {errors}
                            oninput={(p, v) => {
                                oninput(p, v);
                                errors[p] = liveValidate
                                    ? (liveValidate(p, field, v) ?? "")
                                    : (validateFieldMeta(
                                          field,
                                          v,
                                          p,
                                          validationArgs,
                                          sibling,
                                      ) ?? "");
                            }}
                            onvalidate={(
                                nestedPath,
                                nestedField,
                                nestedValue,
                                row,
                            ) => {
                                errors[nestedPath] =
                                    validateFieldMeta(
                                        nestedField,
                                        nestedValue,
                                        nestedPath,
                                        validationArgs,
                                        row,
                                    ) ?? "";
                            }}
                        />
                    {:else if field.type === "blocks"}
                        <BlockEditor
                            {field}
                            {path}
                            value={Array.isArray(value) ? value : []}
                            {data}
                            {sibling}
                            {mode}
                            {id}
                            {disabled}
                            {errors}
                            oninput={(p, v) => {
                                oninput(p, v);
                                errors[p] = liveValidate
                                    ? (liveValidate(p, field, v) ?? "")
                                    : (validateFieldMeta(
                                          field,
                                          v,
                                          p,
                                          validationArgs,
                                          sibling,
                                      ) ?? "");
                            }}
                            onvalidate={(
                                nestedPath,
                                nestedField,
                                nestedValue,
                                row,
                            ) => {
                                errors[nestedPath] =
                                    validateFieldMeta(
                                        nestedField,
                                        nestedValue,
                                        nestedPath,
                                        validationArgs,
                                        row,
                                    ) ?? "";
                            }}
                        />
                    {:else if field.type === "group"}
                        <GroupEditor
                            {field}
                            {path}
                            value={(value &&
                            typeof value === "object" &&
                            !Array.isArray(value)
                                ? value
                                : {}) as Record<string, unknown>}
                            {data}
                            {mode}
                            {id}
                            {disabled}
                            {errors}
                            sibling={sibling}
                            basePath={containerBase}
                            oninput={(p, v) => {
                                oninput(p, v);
                                if (!field.name) return;
                                errors[p] = liveValidate
                                    ? (liveValidate(p, field, v) ?? "")
                                    : (validateFieldMeta(
                                          field,
                                          v,
                                          p,
                                          validationArgs,
                                          sibling,
                                      ) ?? "");
                            }}
                            onvalidate={(
                                nestedPath,
                                nestedField,
                                nestedValue,
                                sibling,
                            ) => {
                                errors[nestedPath] =
                                    validateFieldMeta(
                                        nestedField,
                                        nestedValue,
                                        nestedPath,
                                        validationArgs,
                                        sibling,
                                    ) ?? "";
                            }}
                        />
                    {:else if field.type === "upload"}
                        <UploadReferenceField
                            {field}
                            {path}
                            {value}
                            {initialValue}
                            {data}
                            {sibling}
                            {mode}
                            {id}
                            {disabled}
                            {ownerCollection}
                            {openFormDrawer}
                            oninput={(p, next) => emit(next)}
                        />
                    {:else if field.type === "textarea" || field.type === "code" || field.type === "email" || field.type === "relationship"}
                        {#if field.type === "code"}
                            <CodeField
                                id={controlId}
                                value={String(value ?? "")}
                                language={field.language}
                                error={Boolean(errors[path])}
                                {disabled}
                                oninput={(v) => emit(v)}
                            />
                        {:else if field.type === "email"}
                            <TextField
                                kind="text"
                                inputType="email"
                                id={controlId}
                                value={String(value ?? "")}
                                placeholder={resolveConfiguredLabel(
                                    field.placeholder,
                                    translation.i18n.language,
                                    translation.i18n.fallbackLanguage,
                                    "",
                                )}
                                autoComplete={field.autoComplete}
                                maxLength={field.maxLength}
                                {disabled}
                                oninput={(v) => emit(v)}
                            />
                        {:else if field.type === "relationship"}
                            {#if ownerCollection === "variants" && field.name === "options"}
                                {#if CustomComponent}
                                    <CustomComponent />
                                {/if}
                                <VariantOptionsField
                                    {field}
                                    {path}
                                    {value}
                                    {sibling}
                                    {disabled}
                                    {required}
                                    initialVariantOptions={variantOptionsInitial}
                                    oninput={(p, next) => emit(next)}
                                    onTitleChange={(title) => {
                                        oninput("title", title);
                                        errors.title = "";
                                    }}
                                />
                            {:else}
                                <RelationshipField
                                    {field}
                                    {path}
                                    {value}
                                    {initialValue}
                                    {data}
                                    {sibling}
                                    {mode}
                                    {id}
                                    {disabled}
                                    {ownerCollection}
                                    {ownerGlobal}
                                    {openFormDrawer}
                                    initialTargets={relationshipTargetsFor(path)}
                                    oninput={(p, next) => emit(next)}
                                />
                            {/if}
                        {:else}
                            <TextField
                                kind="textarea"
                                id={controlId}
                                value={String(value ?? "")}
                                placeholder={resolveConfiguredLabel(
                                    field.placeholder,
                                    translation.i18n.language,
                                    translation.i18n.fallbackLanguage,
                                    "",
                                )}
                                rows={field.rows}
                                maxLength={field.maxLength}
                                {disabled}
                                oninput={(v) => emit(v)}
                            />
                        {/if}
                    {:else if field.type === "select"}
                        {#if field.options !== undefined && field.options !== null}
                            <SelectField
                                options={field.options}
                                multiple={field.hasMany}
                                id={controlId}
                                placeholder={field.isClearable
                                    ? undefined
                                    : resolveConfiguredLabel(
                                          field.placeholder,
                                          translation.i18n.language,
                                          translation.i18n.fallbackLanguage,
                                          "",
                                      )}
                                isClearable={field.isClearable}
                                {disabled}
                                {required}
                                value={field.hasMany
                                    ? ((value as string[]) ?? [])
                                    : ((value as string) ?? "")}
                                oninput={(v) => emit(v)}
                            />
                        {:else}
                            <span class="fr-missing"
                                >{t("fields.missingOptions")}</span
                            >
                        {/if}
                    {:else if field.type === "radio"}
                        {#if field.options !== undefined && field.options !== null}
                            <RadioField
                                options={field.options}
                                name={path}
                                id={controlId}
                                layout={field.layout}
                                {disabled}
                                {required}
                                value={(value as string) ?? ""}
                                oninput={(v) => emit(v ?? "")}
                            />
                        {:else}
                            <span class="fr-missing"
                                >{t("fields.missingOptions")}</span
                            >
                        {/if}
                    {:else if field.type === "json"}
                        <JsonField
                            id={controlId}
                            value={String(value ?? "")}
                            error={Boolean(errors[path])}
                            {disabled}
                            oninput={(v) => emit(v)}
                        />
                    {:else if field.type === "richText"}
                        <RichTextField
                            id={controlId}
                            {path}
                            {value}
                            {disabled}
                            {errors}
                            {submittedErrors}
                            blocks={field.blocks ?? []}
                            editor={field.editor}
                            ai={field.ai}
                            initBlocksCollapsed={field.initBlocksCollapsed === true}
                            insertBlocksCollapsed={field.insertBlocksCollapsed === true}
                            localized={field.localized === true}
                            {mode}
                            placeholder={resolveConfiguredLabel(
                                field.placeholder,
                                translation.i18n.language,
                                translation.i18n.fallbackLanguage,
                                "",
                            )}
                            oninput={(v) => emit(v)}
                        />
                    {:else if field.type === "join"}
                        <JoinField
                            {field}
                            label={fieldLabel}
                            controlId={controlId}
                            {required}
                            {value}
                            {mode}
                            {disabled}
                            {path}
                            parentCollection={ownerCollection}
                            parentId={id}
                            {data}
                            {sibling}
                            {draftsEnabled}
                            {openFormDrawer}
                            {onJoinRefresh}
                        />
                    {:else if field.type === "checkbox"}
                        <CheckboxField
                            id={controlId}
                            value={Boolean(value)}
                            {disabled}
                            oninput={(checked) => emit(checked)}
                        />
                    {:else if field.type === "date"}
                        <TextField
                            kind="text"
                            inputType="datetime-local"
                            id={controlId}
                            value={String(value ?? "")}
                            {required}
                            {disabled}
                            oninput={(v) => emit(v)}
                        />
                    {:else if field.kind === "password"}
                        <TextField
                            kind="text"
                            inputType="password"
                            id={controlId}
                            value={String(value ?? "")}
                            placeholder={passwordPlaceholder ?? (mode === "edit"
                                ? t("fields.keepCurrentPassword")
                                : "")}
                            autoComplete="new-password"
                            required={required && mode === "create"}
                            {disabled}
                            oninput={(v) => emit(v)}
                        />
                    {:else if field.type === "number"}
                        <TextField
                            kind="text"
                            inputType="number"
                            id={controlId}
                            value={String(value ?? "")}
                            placeholder={resolveConfiguredLabel(
                                field.placeholder,
                                translation.i18n.language,
                                translation.i18n.fallbackLanguage,
                                "",
                            )}
                            step={field.step ?? "any"}
                            min={field.min}
                            max={field.max}
                            {required}
                            {disabled}
                            oninput={(v) => emit(v)}
                        />
                    {:else if field.type === "point"}
                        <PointField
                            id={controlId}
                            value={(Array.isArray(value) && value.length === 2
                                ? [Number(value[0]), Number(value[1])]
                                : null) as [number, number] | null}
                            {required}
                            {disabled}
                            oninput={(v) => emit(v)}
                        />
                    {:else if field.type === "slug"}
                        <SlugField
                            id={controlId}
                            value={String(value ?? "")}
                            placeholder={resolveConfiguredLabel(
                                field.placeholder,
                                translation.i18n.language,
                                translation.i18n.fallbackLanguage,
                                "",
                            )}
                            {disabled}
                            {required}
                            maxLength={field.maxLength}
                            autoComplete={field.autoComplete}
                            {autogenActive}
                            hasAutogen={Boolean(field.autogenName)}
                            oninput={(v) => emit(v)}
                            {onAutogenToggle}
                            {onRegenerate}
                        />
                    {:else}
                        <TextField
                            kind="text"
                            id={controlId}
                            value={String(value ?? "")}
                            placeholder={resolveConfiguredLabel(
                                field.placeholder,
                                translation.i18n.language,
                                translation.i18n.fallbackLanguage,
                                "",
                            )}
                            autoComplete={field.autoComplete}
                            maxLength={field.maxLength}
                            {disabled}
                            oninput={(v) => emit(v)}
                        />
                    {/if}
                </FieldWrapper>
            </div>
        {/if}
        {#each Array.isArray(field?.components?.afterInput) ? field.components.afterInput : field?.components?.afterInput ? [field.components.afterInput] : [] as ref}
            <svelte:component
                this={(importMap as Record<string, any>)[ref]}
                {field}
                {path}
                {value}
                {initialValue}
                {data}
                {initialData}
                {sibling}
                {errors}
                {mode}
                {id}
                {disabled}
                {draftsEnabled}
                {flushDraft}
                {onJoinRefresh}
                oninput={handleCustomInput}
            />
        {/each}
    {/if}
{/if}

<style>
    .fr {
        position: relative;
        margin-bottom: 20px;

        &:last-of-type {
            margin-bottom: 0;
        }
    }

    .fr-missing {
        font-size: 0.85rem;
        color: var(--admin-fg-muted);
    }

    .field-type {

    }

    .field-type--group {
        margin-left: calc(var(--gutter-h) * -1);
        margin-right: calc(var(--gutter-h) * -1);
        border-bottom: 1px solid var(--theme-elevation-100);
        border-top: 1px solid var(--theme-elevation-100);
    }


    .field-type--group--top-level {
        padding: 40px var(--gutter-h);
    }

    .field-type--group--within-group {
        border-top: 0;
        border-bottom: 0;
        margin-left: 0;
        margin-right: 0;
        border-left: 1px solid var(--theme-elevation-100);
        padding: 0 0 0 1.53846rem;
    }

    :global {
        .field-type--group + .field-type--group {
            border-top: 0;
            padding-top: 0;
        }

        .render-fields:not(.render-fields--margins-small) > .field-type--group, .render-fields:not(.render-fields--margins-small) > .field-type--blocks, .render-fields:not(.render-fields--margins-small) > .field-type--array, .render-fields:not(.render-fields--margins-small) > .field-type--collapsible, .render-fields:not(.render-fields--margins-small) > .field-type--rich-text {
            margin-top: 40px;
            margin-bottom: 40px;
        }
    }

</style>
