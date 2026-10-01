import type { Collection, FlexiCmsPlugin } from '../../../src/lib/flexi/types';

function createMessagesCollection(): Collection {
	return {
		slug: 'messages',
		label: 'Messages',
		fields: [
			{ name: 'sender', type: 'relationship', relationTo: 'users' },
			{ name: 'receiver', type: 'relationship', relationTo: 'users' },
			{ name: 'content', type: 'textarea' },
		],
	};
}

export function createMessagesPlugin(): FlexiCmsPlugin {
	return (config) => {
		if (config.collections.some((collection) => collection.slug === 'messages')) {
			throw new Error("[flexicms:plugin-messages] La colección 'messages' ya existe");
		}

		return {
			...config,
			collections: [...config.collections, createMessagesCollection()],
		};
	};
}
