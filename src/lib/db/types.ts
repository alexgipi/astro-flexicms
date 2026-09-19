import type { CollectionField } from '../flexi/types';

export type IDType = 'serial' | 'uuid';

export type Operator =
	| 'equals'
	| 'not_equals'
	| 'greater_than'
	| 'greater_than_equal'
	| 'less_than'
	| 'less_than_equal'
	| 'like'
	| 'contains'
	| 'in'
	| 'not_in'
	| 'all'
	| 'exists';

export type FieldValue = string | number | boolean | Date | null;

export interface FieldFilter {
	equals?: FieldValue;
	not_equals?: FieldValue;
	greater_than?: FieldValue;
	greater_than_equal?: FieldValue;
	less_than?: FieldValue;
	less_than_equal?: FieldValue;
	like?: string;
	contains?: string;
	in?: FieldValue[];
	not_in?: FieldValue[];
	all?: FieldValue[];
	exists?: boolean;
}

export interface Where {
	and?: Where[];
	or?: Where[];
	[key: string]: FieldFilter | FieldValue | FieldValue[] | Where[] | undefined;
}

export type SelectType = Record<string, boolean>;
export type PopulateType = Record<string, SelectType>;

export interface SortKey {
	field: string;
	direction: 'asc' | 'desc';
}

export interface ListOptions {
	where?: Where;
	sort?: SortKey[];
	limit?: number;
	offset?: number;
	pagination?: boolean;
	select?: string[];
}

export interface DatabaseAdapter {
	tableExists(name: string): Promise<boolean>;
	createTable(name: string, fields: CollectionField[]): Promise<void>;
	dropTable?(name: string): Promise<void>;
	ensureColumns(name: string, fields: CollectionField[]): Promise<void>;
	ensureIndexes(name: string, fields: CollectionField[]): Promise<void>;
	listColumns?(name: string): Promise<string[]>;
	dropColumn?(name: string, column: string): Promise<void>;
	/** Migración 1.x: renombra los timestamps legacy (`created_at`/`updated_at`) a camelCase (`createdAt`/`updatedAt`) y garantiza que existan. Idempotente. */
	migrateTimestamps?(name: string): Promise<void>;
	list(name: string, options?: ListOptions): Promise<Record<string, unknown>[]>;
	get(name: string, id: string | number, options?: { select?: string[] }): Promise<Record<string, unknown> | null>;
	count(name: string, where?: Where): Promise<number>;
	create(name: string, data: Record<string, unknown>): Promise<Record<string, unknown>>;
	update(name: string, id: string | number, data: Record<string, unknown>): Promise<Record<string, unknown> | null>;
	delete(name: string, id: string | number): Promise<Record<string, unknown> | null>;
	transaction?<T>(fn: (adapter: DatabaseAdapter) => Promise<T>): Promise<T>;
}