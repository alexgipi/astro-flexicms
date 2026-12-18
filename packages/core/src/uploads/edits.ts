import { APIError } from '../api/errors';

/**
 * Recorte de una imagen expresado en porcentajes del original (parity Payload).
 * `x`/`y` son la esquina superior izquierda; `width`/`height` el tamaño de la
 * selección. Todos los valores operan en el rango 0–100.
 */
export interface UploadCrop {
	x: number;
	y: number;
	width: number;
	height: number;
}

/** Ediciones no persistentes que acompañan a create/update de uploads. */
export interface UploadEdits {
	crop?: UploadCrop;
}

export const FULL_UPLOAD_CROP: UploadCrop = Object.freeze({ x: 0, y: 0, width: 100, height: 100 });

export function isFullUploadCrop(crop: UploadCrop | null | undefined): boolean {
	if (!crop) return true;
	return crop.x <= 0.0001 && crop.y <= 0.0001 && crop.width >= 99.9999 && crop.height >= 99.9999;
}

export function normalizeUploadCrop(value: unknown): UploadCrop {
	if (!value || typeof value !== 'object' || Array.isArray(value)) {
		throw new APIError('Invalid crop data: expected an object with x, y, width and height.', 400);
	}
	const record = value as Record<string, unknown>;
	const read = (key: keyof UploadCrop): number => {
		const raw = record[key];
		if (typeof raw !== 'number' || !Number.isFinite(raw)) {
			throw new APIError(`Invalid crop data: "${key}" must be a finite number.`, 400);
		}
		return raw;
	};
	const x = read('x');
	const y = read('y');
	const width = read('width');
	const height = read('height');
	const epsilon = 0.01;
	if (width <= 0 || height <= 0) {
		throw new APIError('Invalid crop data: width and height must be greater than 0.', 400);
	}
	if (x < 0 || y < 0 || x >= 100 || y >= 100) {
		throw new APIError('Invalid crop data: x and y must be between 0 and 100.', 400);
	}
	if (width > 100 + epsilon || height > 100 + epsilon || x + width > 100 + epsilon || y + height > 100 + epsilon) {
		throw new APIError('Invalid crop data: the crop area must stay inside the image.', 400);
	}
	const clamp = (n: number, min: number, max: number): number => Math.min(max, Math.max(min, n));
	return {
		x: clamp(x, 0, 100),
		y: clamp(y, 0, 100),
		width: clamp(width, 0.0001, 100 - clamp(x, 0, 100)),
		height: clamp(height, 0.0001, 100 - clamp(y, 0, 100)),
	};
}

export function normalizeUploadEdits(value: unknown): UploadEdits | undefined {
	if (value === undefined || value === null) return undefined;
	if (typeof value !== 'object' || Array.isArray(value)) {
		throw new APIError('uploadEdits must be an object.', 400);
	}
	const record = value as Record<string, unknown>;
	const edits: UploadEdits = {};
	if (record.crop !== undefined && record.crop !== null) {
		edits.crop = normalizeUploadCrop(record.crop);
	}
	return Object.keys(edits).length > 0 ? edits : undefined;
}

/** Lee `uploadEdits` de la query string REST (JSON serializado en un solo parámetro). */
export function parseUploadEditsQuery(params: URLSearchParams): UploadEdits | undefined {
	const raw = params.get('uploadEdits');
	if (raw === null || raw.trim() === '') return undefined;
	let parsed: unknown;
	try {
		parsed = JSON.parse(raw);
	} catch {
		throw new APIError('uploadEdits must contain valid JSON.', 400);
	}
	return normalizeUploadEdits(parsed);
}
