<script lang="ts">
    type RecordValue = Record<string, unknown>;
    type OptionView = { id: string; label: string };
    type VariantIssue = { id: string; title: string; reason: string };
    type Analysis = {
        signature: string;
        productID: string;
        totalCombinations: number;
        coveredCombinations: number;
        missing: Array<{ key: string; options: OptionView[] }>;
        incompatible: VariantIssue[];
        duplicates: Array<{ key: string; ids: string[] }>;
        pendingDrafts: Array<{ id: string; title: string }>;
        canGenerate: boolean;
    };

    let {
        data,
        initialData,
        id,
        disabled = false,
        draftsEnabled = false,
        flushDraft,
        onJoinRefresh,
        path,
    }: {
        data: RecordValue;
        initialData: RecordValue;
        id?: unknown;
        disabled?: boolean;
        draftsEnabled?: boolean;
        flushDraft?: () => Promise<void>;
        onJoinRefresh?: (path: string, value: unknown) => void;
        path: string;
    } = $props();

    let analysis = $state<Analysis | null>(null);
    let analyzing = $state(false);
    let operating = $state(false);
    let status = $state('');
    let errorMessage = $state('');
    let requestSequence = 0;

    const PAGE_SIZE = 100;
    const MAX_PAGES = 500;
    const MAX_FETCHED_DOCS = 50_000;
    const MAX_COMBINATIONS = 5_000;

    function relationshipID(value: unknown): string | null {
        if (typeof value === 'string' || typeof value === 'number') {
            const normalized = String(value).trim();
            return normalized || null;
        }
        if (value && typeof value === 'object' && !Array.isArray(value)) {
            const record = value as RecordValue;
            return relationshipID(record.id ?? record.value);
        }
        return null;
    }

    function relationshipIDs(value: unknown): string[] {
        if (!Array.isArray(value)) return [];
        return value.map(relationshipID).filter((item): item is string => item !== null);
    }

    function combinationKey(optionIDs: readonly string[]): string {
        return JSON.stringify([...optionIDs].sort());
    }

    function errorFromBody(body: unknown, fallback: string): string {
        if (body && typeof body === 'object') {
            const result = body as { error?: unknown; errors?: Array<{ message?: unknown }> };
            const firstError = result.errors?.[0]?.message;
            if (typeof firstError === 'string' && firstError) return firstError;
            if (typeof result.error === 'string' && result.error) return result.error;
        }
        return fallback;
    }

    async function responseBody(response: Response): Promise<unknown> {
        return response.json().catch(() => null) as Promise<unknown>;
    }

    async function fetchAllDocs(collection: string, filters: URLSearchParams, includeDrafts = false): Promise<RecordValue[]> {
        const docs: RecordValue[] = [];
        for (let page = 1; page <= MAX_PAGES; page += 1) {
            const params = new URLSearchParams(filters);
            params.set('limit', String(PAGE_SIZE));
            params.set('page', String(page));
            params.set('depth', '0');
            if (includeDrafts) params.set('draft', 'true');

            const response = await fetch(`/api/${encodeURIComponent(collection)}?${params.toString()}`);
            const body = await responseBody(response) as { docs?: unknown } | null;
            if (!response.ok) {
                throw new Error(errorFromBody(body, `No se pudo cargar ${collection} (HTTP ${response.status}).`));
            }

            const pageDocs = Array.isArray(body?.docs)
                ? body.docs.filter((doc): doc is RecordValue => Boolean(doc) && typeof doc === 'object' && !Array.isArray(doc))
                : [];
            docs.push(...pageDocs);
            if (docs.length > MAX_FETCHED_DOCS) {
                throw new Error(`La consulta de ${collection} supera el límite seguro de ${MAX_FETCHED_DOCS} documentos.`);
            }
            if (!(body as { hasNextPage?: boolean } | null)?.hasNextPage) return docs;
        }
        throw new Error(`La consulta de ${collection} superó el límite de páginas.`);
    }

    function snapshotFromForm() {
        const rawTypes = Array.isArray(data.variantTypes) ? data.variantTypes : [];
        const variantTypes = rawTypes.map(relationshipID).filter((item): item is string => item !== null);
        return {
            title: typeof data.title === 'string' ? data.title.trim() : '',
            variantTypes,
            enableVariants: data.enableVariants === true,
            invalidRelationships: variantTypes.length !== rawTypes.length || new Set(variantTypes).size !== variantTypes.length,
        };
    }

    function productIDFromProps(): string | null {
        return relationshipID(id ?? initialData?.id);
    }

    function snapshotSignature(productID: string, snapshot: ReturnType<typeof snapshotFromForm>): string {
        return JSON.stringify({ productID, title: snapshot.title, variantTypes: snapshot.variantTypes, enableVariants: snapshot.enableVariants, draftsEnabled });
    }

    async function refreshAnalysis(): Promise<Analysis | null> {
        const sequence = ++requestSequence;
        const productID = productIDFromProps();
        const snapshot = snapshotFromForm();
        const invalidate = (message = '') => {
            if (sequence !== requestSequence) return null;
            analysis = null;
            errorMessage = message;
            analyzing = false;
            return null;
        };

        if (!productID) return invalidate();
        if (snapshot.invalidRelationships) return invalidate('Hay relaciones de tipo inválidas o duplicadas.');
        if (snapshot.variantTypes.length === 0) return invalidate();
        if (!snapshot.title) return invalidate('Guarda un título de producto no vacío.');
        if (!snapshot.enableVariants) return invalidate('Activa las variantes en el producto.');

        analyzing = true;
        analysis = null;
        errorMessage = '';

        try {
            const productURL = `/api/products/${encodeURIComponent(productID)}`;
            const [productResponse, publishedProductResponse] = await Promise.all([
                fetch(`${productURL}?depth=0${draftsEnabled ? '&draft=true' : ''}`),
                draftsEnabled ? fetch(`${productURL}?depth=0`) : Promise.resolve(null),
            ]);
            const productBody = await responseBody(productResponse) as RecordValue | null;
            const publishedProductBody = publishedProductResponse
                ? await responseBody(publishedProductResponse) as RecordValue | null
                : productBody;
            if (!productResponse.ok || !productBody) {
                throw new Error(errorFromBody(productBody, `No se pudo cargar el producto (HTTP ${productResponse.status}).`));
            }
            if (publishedProductResponse && (!publishedProductResponse.ok || !publishedProductBody)) {
                throw new Error(errorFromBody(publishedProductBody, `No se pudo cargar la versión publicada del producto (HTTP ${publishedProductResponse.status}).`));
            }

            const formTitle = typeof productBody.title === 'string' ? productBody.title : '';
            const serverTypeIDs = relationshipIDs(productBody.variantTypes);
            if (formTitle.trim() !== snapshot.title || JSON.stringify(serverTypeIDs) !== JSON.stringify(snapshot.variantTypes) || productBody.enableVariants !== true) {
                throw new Error('El producto guardado no coincide con el formulario. Guarda los cambios antes de continuar.');
            }
            if (draftsEnabled && (
                publishedProductBody?.enableVariants !== true
                || JSON.stringify(relationshipIDs(publishedProductBody.variantTypes)) !== JSON.stringify(snapshot.variantTypes)
            )) {
                throw new Error('La configuración de tipos del producto publicado no coincide con su draft. Publica primero esos cambios para gestionar las variantes.');
            }

            const optionFilters = new URLSearchParams();
            snapshot.variantTypes.forEach((typeID, index) => optionFilters.append(`where[variantType][in][${index}]`, typeID));
            const [typeDocs, options, publishedVariants, draftVariants] = await Promise.all([
                Promise.all(snapshot.variantTypes.map(async (typeID) => {
                    const response = await fetch(`/api/variantTypes/${encodeURIComponent(typeID)}?depth=0`);
                    const body = await responseBody(response) as RecordValue | null;
                    if (!response.ok || !body) {
                        throw new Error(errorFromBody(body, `No se pudo cargar el tipo de variante ${typeID} (HTTP ${response.status}).`));
                    }
                    return body;
                })),
                fetchAllDocs('variantOptions', optionFilters),
                fetchAllDocs('variants', new URLSearchParams([['where[product][equals]', productID]])),
                draftsEnabled
                    ? fetchAllDocs('variants', new URLSearchParams([['where[product][equals]', productID]]), true)
                    : Promise.resolve([] as RecordValue[]),
            ]);

            const optionsByID = new Map<string, RecordValue>();
            const optionsByType = new Map<string, RecordValue[]>();
            for (const option of options) {
                const optionID = relationshipID(option.id);
                const typeID = relationshipID(option.variantType);
                if (!optionID || !typeID || !snapshot.variantTypes.includes(typeID)) continue;
                optionsByID.set(optionID, option);
                const group = optionsByType.get(typeID) ?? [];
                group.push(option);
                optionsByType.set(typeID, group);
            }

            for (const typeID of snapshot.variantTypes) {
                if (optionsByType.get(typeID)?.length) continue;
                const type = typeDocs.find((item) => String(item.id) === typeID);
                const typeLabel = String(type?.label ?? type?.name ?? typeID);
                throw new Error(`El tipo «${typeLabel}» no tiene opciones disponibles.`);
            }

            const combinationCount = snapshot.variantTypes.reduce((count, typeID) => {
                const next = count * (optionsByType.get(typeID)?.length ?? 0);
                if (!Number.isSafeInteger(next) || next > MAX_COMBINATIONS) {
                    throw new Error(`Hay más de ${MAX_COMBINATIONS} combinaciones posibles. Reduce las opciones antes de continuar.`);
                }
                return next;
            }, 1);

            // Build only after enforcing the cap, so a large cartesian product cannot exhaust memory.
            let combinations: RecordValue[][] = [[]];
            for (const typeID of snapshot.variantTypes) {
                const group = optionsByType.get(typeID) ?? [];
                combinations = combinations.flatMap((combination) => group.map((option) => [...combination, option]));
            }

            // Draft snapshots replace their published counterpart by ID; draft-only records are retained too.
            const effectiveVariants = new Map<string, RecordValue>();
            for (const variant of publishedVariants) {
                const variantID = relationshipID(variant.id);
                if (variantID) effectiveVariants.set(variantID, variant);
            }
            for (const variant of draftVariants) {
                const variantID = relationshipID(variant.id);
                if (variantID) effectiveVariants.set(variantID, variant);
            }
            const pendingDrafts = draftVariants
                .filter((variant) => variant._status === 'draft')
                .map((variant) => ({ id: String(variant.id), title: String(variant.title ?? 'Sin título') }));

            const variantsByKey = new Map<string, RecordValue[]>();
            const incompatible: VariantIssue[] = [];

            for (const variant of effectiveVariants.values()) {
                const variantID = relationshipID(variant.id);
                if (!variantID) continue;

                const rawOptionIDs = Array.isArray(variant.options) ? variant.options.map(relationshipID) : [];
                const optionIDs = rawOptionIDs.filter((optionID): optionID is string => optionID !== null);
                const optionDocs = optionIDs.map((optionID) => optionsByID.get(optionID));
                const selectedTypeIDs = optionDocs.map((option) => option ? relationshipID(option.variantType) : null);
                const wellFormed = rawOptionIDs.length === optionIDs.length
                    && optionIDs.length === snapshot.variantTypes.length
                    && new Set(optionIDs).size === optionIDs.length
                    && optionDocs.every(Boolean)
                    && selectedTypeIDs.every((typeID): typeID is string => typeID !== null && snapshot.variantTypes.includes(typeID))
                    && new Set(selectedTypeIDs).size === snapshot.variantTypes.length;

                if (!wellFormed) {
                    incompatible.push({
                        id: variantID,
                        title: String(variant.title ?? 'Sin título'),
                        reason: 'La combinación no corresponde exactamente a los tipos y opciones actuales. No se modificará automáticamente.',
                    });
                    continue;
                }

                const key = combinationKey(optionIDs);
                const matches = variantsByKey.get(key) ?? [];
                matches.push(variant);
                variantsByKey.set(key, matches);
            }

            const duplicates = [...variantsByKey.entries()]
                .filter(([, variants]) => variants.length > 1)
                .map(([key, variants]) => ({ key, ids: variants.map((variant) => String(variant.id)) }));
            const expectedKeys = new Set(combinations.map((combination) => combinationKey(combination.map((option) => String(option.id)))));
            const missing = combinations.flatMap((combination) => {
                const key = combinationKey(combination.map((option) => String(option.id)));
                if (variantsByKey.has(key)) return [];
                return [{ key, options: combination.map((option) => ({ id: String(option.id), label: String(option.label ?? '') })) }];
            });
            const hasConflicts = incompatible.length > 0 || duplicates.length > 0;
            const result: Analysis = {
                signature: snapshotSignature(productID, snapshot),
                productID,
                totalCombinations: expectedKeys.size,
                coveredCombinations: [...variantsByKey.keys()].filter((key) => expectedKeys.has(key)).length,
                missing,
                incompatible,
                duplicates,
                pendingDrafts,
                canGenerate: missing.length > 0 && !hasConflicts,
            };

            if (sequence === requestSequence) analysis = result;
            return sequence === requestSequence ? result : null;
        } catch (error) {
            if (sequence === requestSequence) {
                analysis = null;
                errorMessage = error instanceof Error ? error.message : String(error);
            }
            return null;
        } finally {
            if (sequence === requestSequence) analyzing = false;
        }
    }

    let observedSnapshot = '';
    $effect(() => {
        const productID = productIDFromProps();
        const snapshot = snapshotFromForm();
        const signature = JSON.stringify({ productID, snapshot, draftsEnabled });
        if (signature !== observedSnapshot) {
            observedSnapshot = signature;
            status = '';
            void refreshAnalysis();
        }
    });

    async function refreshVariants(): Promise<void> {
        const productID = productIDFromProps();
        if (!productID || !onJoinRefresh) return;
        const params = new URLSearchParams({ depth: '1' });
        if (draftsEnabled) params.set('draft', 'true');
        const response = await fetch(`/api/products/${encodeURIComponent(productID)}?${params}`);
        const body = await responseBody(response) as RecordValue | null;
        if (!response.ok || !body) {
            throw new Error(errorFromBody(body, `No se pudo actualizar la tabla (HTTP ${response.status}).`));
        }
        const joinValue = body[path];
        if (joinValue && typeof joinValue === 'object' && !Array.isArray(joinValue)) onJoinRefresh(path, joinValue);
    }

    async function runGenerate(): Promise<void> {
        if (operating || disabled) return;
        errorMessage = '';
        status = '';
        operating = true;

        try {
            if (draftsEnabled) {
                if (!flushDraft) throw new Error('No se pudo confirmar el guardado del borrador del producto.');
                await flushDraft();
            }

            const current = await refreshAnalysis();
            if (!current) throw new Error(errorMessage || 'No se pudo analizar el estado actual.');
            const currentSnapshot = snapshotFromForm();
            if (snapshotSignature(productIDFromProps() ?? '', currentSnapshot) !== current.signature) {
                throw new Error('El formulario cambió durante el análisis. Vuelve a analizar antes de continuar.');
            }
            if (!current.canGenerate) {
                throw new Error('No se pueden generar variantes mientras haya combinaciones incompatibles o duplicadas.');
            }

            const total = current.missing.length;
            if (total > 50 && !window.confirm(`Se van a crear ${total} variantes. ¿Continuar?`)) {
                status = 'Operación cancelada.';
                return;
            }

            let created = 0;
            const errors: string[] = [];

            for (const item of current.missing) {
                try {
                    const sku = `AUTO-${globalThis.crypto?.randomUUID?.() ?? `${Date.now()}-${Math.random().toString(36).slice(2)}`}`;
                    const body: RecordValue = {
                        product: current.productID,
                        options: item.options.map((option) => option.id),
                        sku,
                        inventory: 0,
                        priceInEUREnabled: false,
                        active: false,
                    };
                    if (draftsEnabled) body._status = 'draft';
                    const response = await fetch(`/api/variants${draftsEnabled ? '?draft=true' : ''}`, {
                        method: 'POST',
                        headers: { 'Content-Type': 'application/json' },
                        body: JSON.stringify(body),
                    });

                    const responseData = await responseBody(response);
                    if (!response.ok) {
                        errors.push(errorFromBody(responseData, `HTTP ${response.status}`));
                    } else {
                        created += 1;
                    }
                } catch (error) {
                    errors.push(error instanceof Error ? error.message : String(error));
                }
            }

            try {
                await refreshVariants();
            } catch (error) {
                errors.push(error instanceof Error ? error.message : String(error));
            }

            await refreshAnalysis();
            status = `Creadas: ${created}. Errores: ${errors.length}.`;
            if (errors.length) errorMessage = errors.slice(0, 3).join(' ');
        } catch (error) {
            errorMessage = error instanceof Error ? error.message : String(error);
            try {
                await refreshVariants();
                await refreshAnalysis();
            } catch {
                // Keep the original operation error visible.
            }
        } finally {
            operating = false;
        }
    }

    let hasTypes = $derived(snapshotFromForm().variantTypes.length > 0);
    let canGenerate = $derived(Boolean(analysis?.canGenerate && !disabled && !analyzing && !operating));
</script>

<div class="create-all-variants">
    <div class="actions">
        <button type="button" onclick={runGenerate} disabled={!canGenerate}>
            {operating ? 'Procesando…' : 'Generar variantes faltantes'}
        </button>
        <button class="secondary" type="button" onclick={() => refreshAnalysis()} disabled={analyzing || operating}>
            {analyzing ? 'Analizando…' : 'Actualizar estado'}
        </button>
    </div>

    {#if !productIDFromProps()}
        <p>Guarda el producto antes de gestionar sus variantes.</p>
    {:else if !hasTypes}
        <p>Selecciona al menos un tipo de variante.</p>
    {/if}

    <div class="analysis-summary" aria-live="polite">
        {#if analysis}
            <p role="status">
                Cobertura: {analysis.coveredCombinations}/{analysis.totalCombinations} combinaciones.
                Faltantes: {analysis.missing.length}; incompatibles: {analysis.incompatible.length};
                duplicadas: {analysis.duplicates.length}; drafts pendientes: {analysis.pendingDrafts.length}.
            </p>
        {:else if analyzing}
            <p role="status">Analizando variantes…</p>
        {:else}
            <p class="summary-placeholder" aria-hidden="true">&nbsp;</p>
        {/if}
    </div>

    {#if analysis}
        {#if analysis.totalCombinations > 0 && analysis.missing.length === 0 && analysis.incompatible.length === 0 && analysis.duplicates.length === 0}
            <p>Todas las combinaciones están cubiertas y sincronizadas.</p>
        {/if}
        {#if analysis.incompatible.length > 0}
            <p class="warning">Hay variantes incompatibles. No se borrarán ni modificarán automáticamente; resuélvelas manualmente antes de generar.</p>
            <ul aria-label="Variantes incompatibles">
                {#each analysis.incompatible as variant (variant.id)}
                    <li>{variant.title} — {variant.reason} (ID: {variant.id})</li>
                {/each}
            </ul>
        {/if}
        {#if analysis.duplicates.length > 0}
            <p class="warning">Hay combinaciones duplicadas. Resuélvelas manualmente antes de continuar.</p>
            <ul aria-label="Combinaciones duplicadas">
                {#each analysis.duplicates as duplicate (duplicate.key)}
                    <li>Documentos: {duplicate.ids.join(', ')}</li>
                {/each}
            </ul>
        {/if}
        {#if analysis.pendingDrafts.length > 0}
            <ul aria-label="Variantes draft pendientes de publicar">
                {#each analysis.pendingDrafts as variant (variant.id)}
                    <li>{variant.title} — Draft pendiente de publicación (ID: {variant.id}).</li>
                {/each}
            </ul>
        {/if}
    {/if}

    {#if status}<p role="status" aria-live="polite">{status}</p>{/if}
    {#if errorMessage}<p class="error" role="alert">{errorMessage}</p>{/if}
</div>

<style>
    .create-all-variants { display: flex; flex-direction: column; align-items: flex-start; gap: 8px; }
    .actions { display: flex; flex-wrap: wrap; gap: 8px; }
    .analysis-summary { min-height: 18px; line-height: 18px; }
    .summary-placeholder { min-height: 18px; }
    button { padding: 6px 12px; background: var(--admin-accent); border: 0; color: #fff; line-height: 20px; font-size: 13px; border-radius: 5px; }
    button.secondary { background: transparent; border: 1px solid var(--admin-accent); color: var(--admin-accent); }
    button:disabled { cursor: not-allowed; opacity: .55; }
    p, li { margin: 0; font-size: 13px; color: var(--admin-accent); font-weight: 500; }
    ul { margin: 0; padding-left: 20px; }
    .warning { color: #9a6700; }
    .error { color: #cf222e; }
</style>
