import type {
	Collection,
	CollectionField,
	FieldHookArgs,
	FlexiCmsConfig,
	FlexiCmsRef,
	Global,
	HookContext,
	HookOperationName,
	HookRequest,
} from '../flexi';
import { resolveBlocks } from '../flexi/blocks';
import { resolveConfiguredLabel } from '../flexi/labels';
import { buildHookRequest } from './context';

/**
 * Fases de hook de campo ejecutadas por este módulo (spec hooks/fields R1:
 * `beforeValidate`, `beforeChange`, `afterChange`, `afterRead`, `beforeDuplicate`).
 */
export type FieldHookPhase =
	| 'beforeValidate'
	| 'beforeChange'
	| 'afterChange'
	| 'afterRead'
	| 'beforeDuplicate';

/** Opciones de una corrida de field hooks (spec hooks/fields R3–R5). */
export interface FieldHookRunOptions {
	/** Campos raíz a recorrer (colección o global). */
	fields: readonly CollectionField[];
	/** Objeto en el que se lee y se escribe el valor de cada campo (incoming data o doc). */
	data: Record<string, unknown>;
	config: FlexiCmsConfig;
	context: HookContext;
	operation: HookOperationName;
	user?: Record<string, unknown> | null;
	collection?: Collection;
	global?: Global;
	/** Documento antes de los cambios (update). */
	originalDoc?: Record<string, unknown>;
	/** Documento antes de los cambios (afterChange). */
	previousDoc?: Record<string, unknown>;
	/** Sibling data del contenedor raíz antes de los cambios. Default: `previousDoc`/`originalDoc`. */
	previousSiblingDoc?: Record<string, unknown>;
	/** Solo `afterRead`: la operación lee varios documentos. */
	findMany?: boolean;
	/**
	 * Solo `afterRead`: paths de campos denegados por field access (notación de
	 * puntos **sin índices**, p.ej. `address.secret` o `rows.ssn`) cuyos hooks no
	 * corren. Al no llevar índice, un denial de un campo anidado no colisiona con
	 * un homónimo de otra rama.
	 */
	excluded?: ReadonlySet<string>;
	/** Verdadero si la operación anula el access control (siempre `false` en REST). */
	overrideAccess?: boolean;
	/** Instancia de la Local API expuesta como `req.flexicms` a los field hooks. */
	flexicms?: FlexiCmsRef;
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
	Boolean(value) && typeof value === 'object' && !Array.isArray(value);

const dataFields = (field: CollectionField): readonly CollectionField[] =>
	((field as { fields?: CollectionField[] }).fields ?? []);

/**
 * Ejecuta la fase `phase` de field hooks recorriendo los campos de forma
 * recursiva (spec hooks/fields R3–R5). Contenedores:
 * - `group`: recorre sus `fields` con `siblingData` = el objeto del group;
 * - `array`: por cada fila, `siblingData` = la fila y `path = <campo>.<i>`;
 * - `blocks`: por cada bloque resuelto por `blockType`, `siblingData` = el bloque;
 * - `row`/`collapsible`/`tabs` y `group` sin `name`: contenedores virtuales sin capa de datos; se recorre
 *   su `fields` con el mismo `siblingData`/`path` (solo sube el `schemaPath`).
 *
 * Orden determinista padre-primero en profundidad. El retorno de un hook escribe el
 * valor del campo en su contenedor salvo que sea `undefined` (mantiene la semántica
 * de campo ausente; spec R2). Los hooks de `ui` no se ejecutan (solo presentación).
 */
export async function runFieldHooks(phase: FieldHookPhase, options: FieldHookRunOptions): Promise<void> {
	const req = buildHookRequest({
		config: options.config,
		user: options.user,
		collection: options.collection,
		global: options.global,
		context: options.context,
		flexicms: options.flexicms,
	});
	const previousContainer =
		options.previousSiblingDoc ?? options.previousDoc ?? options.originalDoc;
	await walkFields(
		options.fields,
		options.data,
		previousContainer,
		'',
		'',
		'',
		phase,
		options,
		req,
	);
}

async function walkFields(
	fields: readonly CollectionField[],
	container: Record<string, unknown>,
	previousContainer: Record<string, unknown> | undefined,
	dataPath: string,
	schemaPath: string,
	accessPath: string,
	phase: FieldHookPhase,
	options: FieldHookRunOptions,
	req: HookRequest,
): Promise<void> {
	for (const field of fields) {
		if (field.type === 'ui') continue;
		if (field.type === 'group' && !(field as { name?: string }).name) {
			// Unnamed groups are UI-only: don't run hooks against an empty key;
			// their children keep the current data, previous-data and hook paths.
			await walkFields(
				dataFields(field),
				container,
				previousContainer,
				dataPath,
				schemaPath,
				accessPath,
				phase,
				options,
				req,
			);
			continue;
		}

		const fieldName = (field as { name?: string }).name ?? '';
		const fieldPath = dataPath ? `${dataPath}.${fieldName}` : fieldName;
		const fieldSchemaPath = schemaPath ? `${schemaPath}.${fieldName}` : fieldName;
		// Path de acceso sin índices: dos filas del mismo array comparten path.
		const fieldAccessPath = accessPath ? `${accessPath}.${fieldName}` : fieldName;

		if (field.type === 'row' || field.type === 'collapsible' || field.type === 'tabs') {
			if (field.type === 'tabs') {
				const tabs =
					(field as { tabs?: { label?: string; name?: string; fields?: CollectionField[] }[] }).tabs ?? [];
				for (const tab of tabs) {
					if (tab.name !== undefined && tab.name !== '') {
						const tabValue = container?.[tab.name];
						const prev = previousContainer?.[tab.name];
						if (isRecord(tabValue)) {
							await walkFields(
								tab.fields ?? [],
								tabValue,
								isRecord(prev) ? prev : undefined,
								dataPath ? `${dataPath}.${tab.name}` : tab.name,
								fieldSchemaPath ? `${fieldSchemaPath}.${tab.name}` : tab.name,
								fieldAccessPath ? `${fieldAccessPath}.${tab.name}` : tab.name,
								phase,
								options,
								req,
							);
						}
					} else {
						await walkFields(
							tab.fields ?? [],
							container,
							previousContainer,
							dataPath,
							fieldSchemaPath ? `${fieldSchemaPath}.${resolveConfiguredLabel(tab.label, 'en', 'en', tab.name ?? 'tab')}` : resolveConfiguredLabel(tab.label, 'en', 'en', tab.name ?? 'tab'),
							accessPath,
							phase,
							options,
							req,
						);
					}
				}
			} else {
				await walkFields(
					dataFields(field),
					container,
					previousContainer,
					dataPath,
					fieldSchemaPath,
					accessPath,
					phase,
					options,
					req,
				);
			}
			continue;
		}
		if (phase === 'afterRead' && options.excluded?.has(fieldAccessPath)) continue;

		const hooks: readonly ((args: FieldHookArgs) => unknown)[] | undefined = field.hooks?.[phase];
		if (hooks && hooks.length > 0) {
			const args = {
				field,
				collection: options.collection ?? null,
				global: options.global ?? null,
				siblingFields: fields,
				path: fieldPath,
				schemaPath: fieldSchemaPath,
				siblingData: container,
				data: options.data,
				value: container[fieldName],
				context: options.context,
				req,
				operation: options.operation,
				originalDoc: options.originalDoc,
				previousDoc: options.previousDoc,
				previousSiblingDoc: options.previousSiblingDoc,
				previousValue: previousContainer?.[fieldName],
				overrideAccess: options.overrideAccess ?? false,
				...(phase === 'afterRead' ? { findMany: options.findMany ?? false } : {}),
			} as const;
			for (const hook of hooks) {
				const result = await hook(args);
				if (result !== undefined) {
					container[fieldName] = result;
					(args as { value?: unknown }).value = result;
				}
			}
		}

		if (field.type === 'group') {
			const groupValue = container[fieldName];
			const prev = previousContainer?.[fieldName];
			if (isRecord(groupValue)) {
				await walkFields(
					dataFields(field),
					groupValue,
					isRecord(prev) ? prev : undefined,
					fieldPath,
					fieldSchemaPath,
					fieldAccessPath,
					phase,
					options,
					req,
				);
			}
		} else if (field.type === 'array') {
			const rows = container[fieldName];
			const prevRows = previousContainer?.[fieldName];
			if (Array.isArray(rows)) {
				const rowFields = dataFields(field);
				for (let i = 0; i < rows.length; i += 1) {
					const row = rows[i];
					if (isRecord(row)) {
						const prevRow = Array.isArray(prevRows) ? prevRows[i] : undefined;
						await walkFields(
							rowFields,
							row,
							isRecord(prevRow) ? prevRow : undefined,
							`${fieldPath}.${i}`,
							`${fieldSchemaPath}.${i}`,
							fieldAccessPath,
							phase,
							options,
							req,
						);
					}
				}
			}
		} else if (field.type === 'blocks') {
			const items = container[fieldName];
			const prevItems = previousContainer?.[fieldName];
			if (Array.isArray(items)) {
				const resolved = resolveBlocks(field, options.config);
				for (let i = 0; i < items.length; i += 1) {
					const item = items[i];
					if (isRecord(item)) {
						const block = resolved.find((b) => b.slug === String(item.blockType ?? ''));
						if (block) {
							const prevItem = Array.isArray(prevItems) ? prevItems[i] : undefined;
							await walkFields(
								block.fields,
								item,
								isRecord(prevItem) ? prevItem : undefined,
								`${fieldPath}.${i}`,
								`${fieldSchemaPath}.${i}`,
								fieldAccessPath,
								phase,
								options,
								req,
							);
						}
					}
				}
			}
		}
	}
}
