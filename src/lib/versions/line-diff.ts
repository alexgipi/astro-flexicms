import {
	diffCharsToLines,
	diffCleanupSemantic,
	diffLinesToChars,
	diffMain,
	type Diff,
} from 'diff-match-patch-es';
import { changePathKey, serializeCanonicalJSON, type Change, type JsonValue } from './compare';

export interface PathLineRange {
	path: string;
	startLine: number;
	endLine: number;
}

export interface SerializedVersionJSON {
	text: string;
	lines: string[];
	pathLineRanges: PathLineRange[];
}

export interface VersionDiffRow {
	id: number;
	kind: 'equal' | 'removed' | 'added' | 'modified';
	beforeLine?: string;
	afterLine?: string;
	beforeLineNumber?: number;
	afterLineNumber?: number;
	isModified: boolean;
	isContext: boolean;
}

const indent = (depth: number) => '  '.repeat(depth);
const isObject = (value: JsonValue): value is { [key: string]: JsonValue } =>
	typeof value === 'object' && value !== null && !Array.isArray(value);

/** Stable pretty JSON plus exact line ranges for every structural path. */
export function serializeVersionJSON(value: JsonValue): SerializedVersionJSON {
	const lines: string[] = [];
	const ranges: PathLineRange[] = [];

	const emit = (current: JsonValue, path: Array<string | number>, depth: number, prefix = ''): void => {
		const start = lines.length;
		if (Array.isArray(current)) {
			if (current.length === 0) {
				lines.push(`${prefix}[]`);
			} else {
				lines.push(`${prefix}[`);
				current.forEach((item, index) => {
					emit(item, [...path, index], depth + 1, indent(depth + 1));
					if (index < current.length - 1) lines[lines.length - 1] += ',';
				});
				lines.push(`${indent(depth)}]`);
			}
		} else if (isObject(current)) {
			const keys = Object.keys(current).sort();
			if (keys.length === 0) {
				lines.push(`${prefix}{}`);
			} else {
				lines.push(`${prefix}{`);
				keys.forEach((key, index) => {
					const keyPrefix = `${indent(depth + 1)}${JSON.stringify(key)}: `;
					emit(current[key], [...path, key], depth + 1, keyPrefix);
					if (index < keys.length - 1) lines[lines.length - 1] += ',';
				});
				lines.push(`${indent(depth)}}`);
			}
		} else {
			lines.push(`${prefix}${JSON.stringify(current)}`);
		}
		ranges.push({ path: changePathKey(path), startLine: start + 1, endLine: lines.length });
	};

	emit(value, [], 0);
	const text = lines.join('\n');
	// Keep this assertion close to the serializer so future edits cannot silently
	// make the comparison text differ from the canonical structural serializer.
	if (text !== serializeCanonicalJSON(value)) throw new Error('Version JSON serializer and canonical serializer diverged');
	return { text, lines, pathLineRanges: ranges };
}

function lineEntries(text: string): string[] {
	const entries = text.split('\n');
	if (entries.at(-1) === '') entries.pop();
	return entries;
}

function lineFlags(
	lineNumber: number | undefined,
	ranges: readonly PathLineRange[],
	modifiedPaths: Set<string>,
	contextPaths: Set<string>,
): { isModified: boolean; isContext: boolean } {
	if (lineNumber === undefined) return { isModified: false, isContext: false };
	const rangeFor = (path: string) => ranges.find((range) => range.path === path);
	let isModified = false;
	for (const path of modifiedPaths) {
		const range = rangeFor(path);
		if (range && lineNumber >= range.startLine && lineNumber <= range.endLine) {
			isModified = true;
			break;
		}
	}
	let isContext = false;
	for (const path of contextPaths) {
		const range = rangeFor(path);
		if (range && lineNumber === range.startLine) {
			isContext = true;
			break;
		}
	}
	return { isModified, isContext: !isModified && isContext };
}

function structuralPaths(changes: readonly Change[]) {
	const modified = new Set<string>();
	const context = new Set<string>();
	for (const change of changes) {
		modified.add(changePathKey(change.path));
		for (let depth = 0; depth < change.path.length; depth += 1) {
			context.add(changePathKey(change.path.slice(0, depth)));
		}
	}
	return { modified, context };
}

/** Runs DMP in line mode and aligns replacement hunks as two-panel rows. */
export function buildVersionLineDiff(
	before: JsonValue,
	after: JsonValue,
	changes: readonly Change[],
): { before: SerializedVersionJSON; after: SerializedVersionJSON; rows: VersionDiffRow[] } {
	const serializedBefore = serializeVersionJSON(before);
	const serializedAfter = serializeVersionJSON(after);
	const { chars1, chars2, lineArray } = diffLinesToChars(`${serializedBefore.text}\n`, `${serializedAfter.text}\n`);
	const operations = diffMain(chars1, chars2, { diffTimeout: 100 });
	// Clean up while each character still represents a complete source line.
	// Running semantic cleanup after decoding lets it split JSON lines into
	// partial strings, which breaks row alignment and path-to-line highlighting.
	diffCleanupSemantic(operations);
	diffCharsToLines(operations, lineArray);

	const { modified, context } = structuralPaths(changes);
	const rows: VersionDiffRow[] = [];
	let beforeIndex = 0;
	let afterIndex = 0;
	const append = (kind: VersionDiffRow['kind'], beforeLine?: string, afterLine?: string) => {
		const beforeLineNumber = beforeLine === undefined ? undefined : beforeIndex + 1;
		const afterLineNumber = afterLine === undefined ? undefined : afterIndex + 1;
		const beforeFlags = lineFlags(beforeLineNumber, serializedBefore.pathLineRanges, modified, context);
		const afterFlags = lineFlags(afterLineNumber, serializedAfter.pathLineRanges, modified, context);
		rows.push({
			id: rows.length,
			kind,
			...(beforeLine !== undefined ? { beforeLine, beforeLineNumber } : {}),
			...(afterLine !== undefined ? { afterLine, afterLineNumber } : {}),
			isModified: beforeFlags.isModified || afterFlags.isModified,
			isContext: !beforeFlags.isModified && !afterFlags.isModified && (beforeFlags.isContext || afterFlags.isContext),
		});
		if (beforeLine !== undefined) beforeIndex += 1;
		if (afterLine !== undefined) afterIndex += 1;
	};

	const parseOp = (diff: Diff): { operation: -1 | 0 | 1; lines: string[] } => ({
		operation: diff[0],
		lines: lineEntries(diff[1]),
	});
	const changeset = operations.map(parseOp);
	for (let i = 0; i < changeset.length;) {
		const entry = changeset[i];
		if (entry.operation === 0) {
			for (const line of entry.lines) append('equal', line, line);
			i += 1;
			continue;
		}
		const deleted: string[] = [];
		const inserted: string[] = [];
		while (i < changeset.length && changeset[i].operation !== 0) {
			if (changeset[i].operation === -1) deleted.push(...changeset[i].lines);
			else inserted.push(...changeset[i].lines);
			i += 1;
		}
		const paired = Math.min(deleted.length, inserted.length);
		for (let index = 0; index < paired; index += 1) append('modified', deleted[index], inserted[index]);
		for (let index = paired; index < deleted.length; index += 1) append('removed', deleted[index]);
		for (let index = paired; index < inserted.length; index += 1) append('added', undefined, inserted[index]);
	}

	return { before: serializedBefore, after: serializedAfter, rows };
}

export function modifiedOnlyRows(rows: readonly VersionDiffRow[]): VersionDiffRow[] {
	return rows.filter((row) => row.kind !== 'equal' || row.isModified || row.isContext);
}
