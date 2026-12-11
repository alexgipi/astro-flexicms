import type { Field } from '../flexi/types';

/**
 * Mapeo tipo-de-campo → tipo TypeScript para el input/output de tasks
 * (tasks/spec R9, Fase 2). Cobertura V1:
 *
 * - `checkbox` → `boolean`; `number` → `number`; `date` → `Date`;
 *   `text`/`textarea`/`slug`/`email`/`code` → `string`; `point` → `[number, number]`.
 * - `select`/`radio`/`relationship`/`upload` → `string[]` con `hasMany: true`, `string` si no.
 * - `group`/`array` → objeto/fila derivados recursivamente de sus `fields`.
 * - `json`/`richText`/`blocks` → `unknown` (degradación explícita permitida por
 *   tasks/spec R9: la derivación completa de esos tipos se difiere junto con la
 *   generación de tipos global, `specs/local-api/spec.md` L36).
 * - `tabs`/`row`/`collapsible` (solo presentación, aplanados en runtime por
 *   `flattenContainerFields`) y `ui`/`join` (sin datos) no aportan claves.
 */
export type FieldValue<F extends Field> =
	F extends { type: 'checkbox' }
		? boolean
		: F extends { type: 'number' }
			? number
			: F extends { type: 'date' }
				? Date
				: F extends { type: 'point' }
					? [number, number]
					: F extends { type: 'select' | 'radio' }
						? F extends { hasMany: true }
							? string[]
							: string
						: F extends { type: 'relationship' | 'upload' }
							? F extends { hasMany: true }
								? string[]
								: string
							: F extends { type: 'group'; fields: infer Sub extends readonly Field[] }
								? FieldsToTS<Sub>
								: F extends { type: 'array'; fields: infer Sub extends readonly Field[] }
									? FieldsToTS<Sub>[]
									: F extends
											| { type: 'text' }
											| { type: 'textarea' }
											| { type: 'slug' }
											| { type: 'email' }
											| { type: 'code' }
										? string
										: unknown;

/**
 * Clave de dato que aporta un campo al tipo derivado: solo campos con `name`
 * que persisten datos. Presentación (`tabs`/`row`/`collapsible`/`ui`) y `join`
 * (virtual, resuelto en read) se excluyen; `group` sin `name` se aplana en
 * runtime y queda excluido del tipo en V1 (TODO R9: aplanado type-level).
 */
type DataKey<F extends Field> =
	F extends
		| { type: 'tabs' }
		| { type: 'row' }
		| { type: 'collapsible' }
		| { type: 'ui' }
		| { type: 'join' }
		? never
		: F extends { name: infer N extends string }
			? N
			: never;

/**
 * Tipo del objeto de datos derivado de un schema de campos: claves de los
 * campos con `name`, requeridas solo con `required: true` (paridad con la
 * validación runtime de `validateFieldsData`, operation `create`).
 */
export type FieldsToTS<Fields extends readonly Field[]> = {
	[F in Fields[number] as F extends { required: true } ? DataKey<F> : never]: FieldValue<F>;
} & {
	[F in Fields[number] as F extends { required: true } ? never : DataKey<F>]?: FieldValue<F>;
};

/**
 * Input de un task tipado desde su `inputSchema` (R9). Sin schema declarado,
 * el handler recibe un record abierto.
 */
export type TaskInputFrom<Schema extends readonly Field[] | undefined = undefined> =
	Schema extends readonly Field[] ? FieldsToTS<Schema> : Record<string, unknown>;

/**
 * Output de un task tipado desde su `outputSchema` (R9, decisión D3: el
 * outputSchema tipa, no valida). Sin schema declarado, `unknown`.
 */
export type TaskOutputFrom<Schema extends readonly Field[] | undefined = undefined> =
	Schema extends readonly Field[] ? FieldsToTS<Schema> : unknown;
