import type { Collection, FlexiCmsPlugin } from '@flexicms/core/flexi/types';

export interface MessagesPluginOptions {
	/** Renombra la colección que el plugin crea. */
	slugMap?: {
		messages?: string;
		/** Alias de compatibilidad para la colección de participantes. */
		users?: string;
	};
	/** Slug de la colección existente de participantes (sender/receiver). */
	usersSlug?: string;
}

function resolveSlug(candidate: unknown, fallback: string): string {
	if (typeof candidate !== 'string') return fallback;
	const trimmed = candidate.trim();
	return trimmed === '' ? fallback : trimmed;
}

function createMessagesCollection(messagesSlug: string, participantsSlug: string): Collection {
	return {
		slug: messagesSlug,
		labels: { singular: 'Message', plural: 'Messages' },
		fields: [
			{ name: 'sender', type: 'relationship', relationTo: participantsSlug },
			{ name: 'receiver', type: 'relationship', relationTo: participantsSlug },
			{ name: 'content', type: 'textarea' },
		],
	};
}

export function createMessagesPlugin(options: MessagesPluginOptions = {}): FlexiCmsPlugin {
	const messagesSlug = resolveSlug(options?.slugMap?.messages, 'messages');
	const participantsSlug = resolveSlug(
		options?.usersSlug ?? options?.slugMap?.users,
		'users',
	);

	return (config) => {
		if (config.collections.some((collection) => collection.slug === messagesSlug)) {
			throw new Error(`[flexicms:plugin-messages] La colección '${messagesSlug}' ya existe`);
		}

		return {
			...config,
			collections: [...config.collections, createMessagesCollection(messagesSlug, participantsSlug)],
		};
	};
}
