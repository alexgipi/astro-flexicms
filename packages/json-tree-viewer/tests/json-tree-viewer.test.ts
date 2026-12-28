import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { compile } from 'svelte/compiler';
import {
  formatJsonPrimitive,
  isJsonContainer,
  jsonEntries,
  jsonKeyLabel,
  jsonValueKind,
} from '../src/json-tree';

describe('json-tree-viewer', () => {
  it('classifies and formats JSON values exactly like JSON.stringify', () => {
    expect(jsonValueKind(null)).toBe('null');
    expect(jsonValueKind('text')).toBe('string');
    expect(jsonValueKind(42)).toBe('number');
    expect(jsonValueKind(true)).toBe('boolean');
    expect(jsonValueKind([1, 2])).toBe('array');
    expect(jsonValueKind({ a: 1 })).toBe('object');

    expect(formatJsonPrimitive(null)).toBe('null');
    expect(formatJsonPrimitive('hello "world"')).toBe('"hello \\"world\\""');
    expect(formatJsonPrimitive(42)).toBe('42');
    expect(formatJsonPrimitive(false)).toBe('false');
    expect(formatJsonPrimitive(Number.NaN)).toBe('null');
  });

  it('extracts object and array entries preserving order', () => {
    expect(jsonEntries({ id: 3, title: 'Tshirt' })).toEqual([
      { key: 'id', value: 3 },
      { key: 'title', value: 'Tshirt' },
    ]);
    expect(jsonEntries(['a', 'b'])).toEqual([
      { key: null, value: 'a' },
      { key: null, value: 'b' },
    ]);
    expect(jsonKeyLabel('product')).toBe('"product": ');
    expect(isJsonContainer({})).toBe(true);
    expect(isJsonContainer([])).toBe(true);
    expect(isJsonContainer(new Date())).toBe(false);
    expect(isJsonContainer('text')).toBe(false);
  });

  it('component compiles for client and server', () => {
    const source = readFileSync(new URL('../src/JSONTreeViewer.svelte', import.meta.url), 'utf8');
    expect(source).toContain('jtv-toggle');
    expect(source).toContain('jtv-toggle-icon--closed');
    expect(source).toContain('jtv-toggle-icon--open');
    expect(compile(source, { filename: 'JSONTreeViewer.svelte', generate: 'server' }).js.code.length).toBeGreaterThan(0);
    expect(compile(source, { filename: 'JSONTreeViewer.svelte', generate: 'client' }).js.code.length).toBeGreaterThan(0);
  });
});
