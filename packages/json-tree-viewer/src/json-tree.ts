export type JsonValueKind =
  | 'array'
  | 'object'
  | 'string'
  | 'number'
  | 'boolean'
  | 'null'
  | 'undefined'
  | 'other';

export interface JsonTreeEntry {
  key: string | null;
  value: unknown;
}

export function isJsonContainer(value: unknown): value is Record<string, unknown> | unknown[] {
  if (Array.isArray(value)) return true;
  if (value === null || typeof value !== 'object') return false;
  const prototype = Object.getPrototypeOf(value);
  return prototype === Object.prototype || prototype === null;
}

export function jsonValueKind(value: unknown): JsonValueKind {
  if (Array.isArray(value)) return 'array';
  if (value === null) return 'null';
  if (typeof value === 'string') return 'string';
  if (typeof value === 'number') return 'number';
  if (typeof value === 'boolean') return 'boolean';
  if (typeof value === 'undefined') return 'undefined';
  if (isJsonContainer(value)) return 'object';
  return 'other';
}

export function formatJsonPrimitive(value: unknown): string {
  if (value === null) return 'null';
  if (typeof value === 'string') return JSON.stringify(value);
  if (typeof value === 'number') return Number.isFinite(value) ? String(value) : 'null';
  if (typeof value === 'boolean') return String(value);
  if (typeof value === 'bigint') return String(value);
  if (typeof value === 'undefined') return 'null';
  try {
    return JSON.stringify(value) ?? 'null';
  } catch {
    return String(value);
  }
}

export function jsonEntries(value: Record<string, unknown> | unknown[]): JsonTreeEntry[] {
  if (Array.isArray(value)) {
    return value.map((entry) => ({ key: null, value: entry }));
  }
  return Object.entries(value).map(([key, entry]) => ({ key, value: entry }));
}

export function jsonKeyLabel(key: string): string {
  return `${JSON.stringify(key)}: `;
}
