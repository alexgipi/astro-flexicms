import type { UIFieldLink } from '../flexi/types';

/** Resolve a configured UI link without evaluating config code or trusting document paths. */
export function resolveUiFieldLink(
	link: UIFieldLink,
	data: Record<string, unknown>,
): { href: string; label: string } | null {
	if (!isSafeLinkPrefix(link.hrefPrefix) || !isSafeFieldPath(link.valuePath)) return null;
	let current: unknown = data;
	for (const segment of link.valuePath.split('.')) {
		if (!current || typeof current !== 'object' || Array.isArray(current)) return null;
		if (!Object.prototype.hasOwnProperty.call(current, segment)) return null;
		current = (current as Record<string, unknown>)[segment];
	}
	if ((typeof current !== 'string' && typeof current !== 'number') || String(current).trim() === '') return null;
	const value = String(current);
	return { href: `${link.hrefPrefix}${encodeURIComponent(value)}`, label: link.label || value };
}

export function isSafeLinkPrefix(value: unknown): value is string {
	if (typeof value !== 'string' || !value.endsWith('/') || /[\u0000-\u001f]/.test(value)) return false;
	try {
		const url = new URL(value);
		return url.protocol === 'https:' && !url.username && !url.password && !url.search && !url.hash;
	} catch {
		return false;
	}
}

export function isSafeFieldPath(value: unknown): value is string {
	if (typeof value !== 'string' || value.trim() === '') return false;
	const segments = value.split('.');
	return segments.every(
		(segment) =>
			segment.length > 0 &&
			!['__proto__', 'prototype', 'constructor'].includes(segment) &&
			!/\[|\]/.test(segment),
	);
}
