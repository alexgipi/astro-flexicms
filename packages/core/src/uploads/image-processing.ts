import { APIError } from '../api/errors';
import type { UploadFileInput, UploadConfig } from '../flexi/types';
import { normalizeUploadFilename } from './storage';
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
