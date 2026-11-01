import assert from 'node:assert/strict';
import config from '../../flexicms.config';
import { validateConfig } from '@flexicms/core/flexi/config-helpers';
import { sanitizeUiHtml } from '@flexicms/core/admin/ui-html';
import { toClientField } from '@flexicms/core/flexi/client-field';
import type { CollectionField } from '@flexicms/core/flexi/types';

assert.deepEqual(validateConfig(config), [], 'la config del proyecto consumidor debe ser válida');

const pages = config.collections.find((collection) => collection.slug === 'pages');
assert.ok(pages, 'la colección pages del consumidor debe existir');
const uiFields = (pages.fields as CollectionField[]).filter((field) => field.type === 'ui');
assert.equal(uiFields.length, 1, 'se esperaba el fixture ui de pages');
assert.equal(toClientField(uiFields[0]).name, '', 'el campo ui no es un campo de datos');

const ui = uiFields[0] as { admin?: { description?: string } };
const description = ui.admin?.description;
assert.ok(description, 'el fixture ui de pages incluye una descripción');
const sanitized = sanitizeUiHtml(description);
assert.equal(
	sanitized,
	description.replace('target="_blank"', 'target="_blank" rel="noopener noreferrer"'),
	'el HTML del fixture de pages se conserva salvo el rel de seguridad',
);
assert.ok(sanitized.includes('<strong>slug</strong>'));
assert.ok(sanitized.includes('target="_blank"'));

console.log('fields option2 consumer config checks passed');
