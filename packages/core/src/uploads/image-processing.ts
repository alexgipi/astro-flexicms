import { APIError } from '../api/errors';
import type { UploadFileInput, UploadConfig } from '../flexi/types';
import { normalizeUploadFilename } from './storage';
import { normalizeUploadCrop, type UploadCrop } from './edits';
import { basename, extname } from 'node:path';

type SharpFactory = typeof import('sharp').default;

export interface ProcessedUploadVariant extends UploadFileInput {
	width: number;
	height: number;
}

export interface ProcessedUploadImage {
	width?: number;
	height?: number;
	variants: Record<string, ProcessedUploadVariant>;
}

let sharpFactory: Promise<SharpFactory | null> | undefined;

async function loadSharp(): Promise<SharpFactory | null> {
	sharpFactory ??= import('sharp')
		.then((module) => module.default)
		.catch(() => null);
	return sharpFactory;
}

function sizeFilename(originalName: string, sizeName: string): string {
	const extension = extname(originalName);
	const base = basename(originalName, extension);
	const suffix = sizeName
		.normalize('NFKC')
		.replace(/[^\p{L}\p{N}_-]/gu, '-')
		.replace(/-+/g, '-')
		.replace(/^[-_]+|[-_]+$/g, '') || 'size';
	return normalizeUploadFilename(`${base}-${suffix}${extension}`);
}

export async function processUploadImage(
	file: UploadFileInput,
	imageSizes: UploadConfig['imageSizes'],
): Promise<ProcessedUploadImage> {
	const sizes = Object.entries(imageSizes ?? {});
	if (!file.mimeType.startsWith('image/')) return { variants: {} };

	const sharp = await loadSharp();
	if (!sharp) {
		if (sizes.length > 0) {
			throw new APIError('Image transformations require the optional "sharp" package. Install it to use upload.imageSizes.', 400);
		}
		return { variants: {} };
	}

	let metadata: Awaited<ReturnType<ReturnType<SharpFactory>['metadata']>>;
	try {
		metadata = await sharp(file.data, { failOn: 'error' }).metadata();
	} catch (error) {
		if (sizes.length === 0) return { variants: {} };
		throw new APIError(`Unable to process image "${file.name}": ${error instanceof Error ? error.message : String(error)}`, 400);
	}

	const width = metadata.width;
	const height = metadata.height;
	if (!width || !height) {
		if (sizes.length > 0) throw new APIError(`Unable to read dimensions for image "${file.name}".`, 400);
		return { variants: {} };
	}

	const variants = Object.create(null) as Record<string, ProcessedUploadVariant>;
	for (const [name, size] of sizes) {
		try {
			const fit = size.fit ?? 'inside';
			const { data, info } = await sharp(file.data, { failOn: 'error' })
				.rotate()
				.resize({
					width: size.width,
					height: size.height,
					fit,
					...(fit === 'inside' ? { withoutEnlargement: true } : {}),
				})
				.toBuffer({ resolveWithObject: true });
			if (!info.width || !info.height) throw new Error('The image processor returned no dimensions.');
			const variantData = new Uint8Array(data.buffer, data.byteOffset, data.byteLength).slice();
			variants[name] = {
				name: sizeFilename(file.name, name),
				size: variantData.byteLength,
				mimeType: file.mimeType,
				data: variantData,
				width: info.width,
				height: info.height,
			};
		} catch (error) {
			throw new APIError(`Unable to generate image size "${name}" for "${file.name}": ${error instanceof Error ? error.message : String(error)}`, 400);
		}
	}

	return { width, height, variants };
}

/**
 * Recorta una imagen usando porcentajes del original. Se auto-orienta (EXIF)
 * antes de extraer, por lo que las coordenadas se calculan sobre las
 * dimensiones orientadas. El resultado conserva nombre/MIME y se re-codifica
 * una sola vez en su formato original.
 */
export async function cropUploadImage(file: UploadFileInput, cropValue: UploadCrop): Promise<UploadFileInput> {
	const crop = normalizeUploadCrop(cropValue);
	if (!file.mimeType.startsWith('image/')) {
		throw new APIError(`Crop is only supported for image files (received "${file.mimeType}").`, 400);
	}
	const sharp = await loadSharp();
	if (!sharp) {
		throw new APIError('Image cropping requires the optional "sharp" package. Install it to enable upload.crop.', 400);
	}
	let metadata: Awaited<ReturnType<ReturnType<SharpFactory>['metadata']>>;
	try {
		metadata = await sharp(file.data, { failOn: 'error' }).metadata();
	} catch (error) {
		throw new APIError(`Unable to read image metadata for "${file.name}": ${error instanceof Error ? error.message : String(error)}`, 400);
	}
	const swap = typeof metadata.orientation === 'number' && metadata.orientation >= 5 && metadata.orientation <= 8;
	const orientedWidth = swap ? metadata.height : metadata.width;
	const orientedHeight = swap ? metadata.width : metadata.height;
	if (!orientedWidth || !orientedHeight) {
		throw new APIError(`Unable to read dimensions for image "${file.name}".`, 400);
	}
	const left = Math.min(orientedWidth - 1, Math.max(0, Math.floor((crop.x / 100) * orientedWidth)));
	const top = Math.min(orientedHeight - 1, Math.max(0, Math.floor((crop.y / 100) * orientedHeight)));
	const maxWidth = orientedWidth - left;
	const maxHeight = orientedHeight - top;
	const width = Math.min(maxWidth, Math.max(1, Math.round((crop.width / 100) * orientedWidth)));
	const height = Math.min(maxHeight, Math.max(1, Math.round((crop.height / 100) * orientedHeight)));
	try {
		const { data, info } = await sharp(file.data, { failOn: 'error' })
			.rotate()
			.extract({ left, top, width, height })
			.toBuffer({ resolveWithObject: true });
		if (!info.width || !info.height) throw new Error('The image processor returned no dimensions.');
		const croppedData = new Uint8Array(data.buffer, data.byteOffset, data.byteLength).slice();
		return {
			name: file.name,
			size: croppedData.byteLength,
			mimeType: file.mimeType,
			data: croppedData,
		};
	} catch (error) {
		throw new APIError(`Unable to crop image "${file.name}": ${error instanceof Error ? error.message : String(error)}`, 400);
	}
}

export function publicVariantFilename(originalFilename: string, variantFilename: string, sizeName: string): string {
	const extension = extname(variantFilename) || extname(originalFilename);
	const base = basename(originalFilename, extname(originalFilename));
	const suffix = sizeName
		.normalize('NFKC')
		.replace(/[^\p{L}\p{N}_-]/gu, '-')
		.replace(/-+/g, '-')
		.replace(/^[-_]+|[-_]+$/g, '') || 'size';
	return normalizeUploadFilename(`${base}-${suffix}${extension}`);
}
