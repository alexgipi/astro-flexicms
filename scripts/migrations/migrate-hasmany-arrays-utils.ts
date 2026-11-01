export function legacyTextArray(value: unknown): Array<string | null> | null {
	if (value === null || value === undefined) return null;
	if (Array.isArray(value)) return value.map((item) => item === null ? null : String(item));
	if (typeof value !== 'string') return [String(value)];
	if (value === '') return [];
	if (!value.startsWith('{') && !value.endsWith('}')) return [value];
	if (!value.startsWith('{') || !value.endsWith('}')) {
		throw new Error(`Malformed PostgreSQL array literal: ${value}`);
	}

	const inner = value.slice(1, -1);
	if (inner === '') return [];

	const result: Array<string | null> = [];
	let token = '';
	let quoted = false;
	let wasQuoted = false;
	let escaped = false;
	const pushToken = () => {
		const parsed = wasQuoted ? token : token.trim();
		result.push(!wasQuoted && parsed === 'NULL' ? null : parsed);
		token = '';
		wasQuoted = false;
	};

	for (const char of inner) {
		if (escaped) {
			token += char;
			escaped = false;
		} else if (char === '\\') {
			escaped = true;
		} else if (char === '"') {
			quoted = !quoted;
			wasQuoted = true;
		} else if (char === ',' && !quoted) {
			pushToken();
		} else {
			token += char;
		}
	}

	if (quoted || escaped) throw new Error(`Malformed PostgreSQL array literal: ${value}`);
	pushToken();
	return result;
}
