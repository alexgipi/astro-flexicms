import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { it } from 'vitest';
import {
	ADMIN_I18N_CHANGE_EVENT,
	nextAdminLanguageFromChange,
} from '../../../packages/astro/src/admin-i18n-sync';

/**
 * i18n F5: filtrado de eventos por instancia, idioma habilitado y limpieza de
 * listeners (mismo puente que usan las islas Svelte del Admin).
 */
it('i18n sync: aplica solo eventos de la misma instancia e idioma habilitado', () => {
	assert.equal(nextAdminLanguageFromChange(undefined, 'a', ['en', 'es']), null);
	assert.equal(nextAdminLanguageFromChange({ language: 'es', instanceId: 'b' }, 'a', ['en', 'es']), null);
	assert.equal(nextAdminLanguageFromChange({ language: 'fr', instanceId: 'a' }, 'a', ['en', 'es']), null);
	assert.equal(nextAdminLanguageFromChange({ language: 'es', instanceId: 'a' }, 'a', ['en', 'es']), 'es');
	assert.equal(nextAdminLanguageFromChange({ language: 'ca', instanceId: 'a' }, 'a', ['en', 'ca']), 'ca');
});

it('i18n sync: listeners entre islas propios, ajenos y cleanup', () => {
	const target = new EventTarget();
	const available = ['en', 'es', 'ca'];
	let language = 'en';
	const onLanguageChange = (event: Event) => {
		const next = nextAdminLanguageFromChange(
			(event as CustomEvent<{ language: string; instanceId: string }>).detail,
			'instance-a',
			available,
		);
		if (next !== null) language = next;
	};
	const dispatch = (detail: unknown) => {
		const event = new Event(ADMIN_I18N_CHANGE_EVENT);
		Object.defineProperty(event, 'detail', { value: detail });
		target.dispatchEvent(event);
	};
	target.addEventListener(ADMIN_I18N_CHANGE_EVENT, onLanguageChange);
	// Otra instancia Admin no afecta a esta raíz.
	dispatch({ language: 'es', instanceId: 'instance-b' });
	assert.equal(language, 'en');
	// La misma instancia sí se sincroniza entre islas.
	dispatch({ language: 'es', instanceId: 'instance-a' });
	assert.equal(language, 'es');
	// Un idioma no habilitado se ignora.
	dispatch({ language: 'fr', instanceId: 'instance-a' });
	assert.equal(language, 'es');
	// Cleanup: tras desmontar la raíz deja de escuchar.
	target.removeEventListener(ADMIN_I18N_CHANGE_EVENT, onLanguageChange);
	dispatch({ language: 'ca', instanceId: 'instance-a' });
	assert.equal(language, 'es');

	const runtime = readFileSync('../packages/astro/src/svelte-i18n.svelte.ts', 'utf8');
	assert.ok(runtime.includes('nextAdminLanguageFromChange('));
	assert.ok(runtime.includes('document.addEventListener(ADMIN_I18N_CHANGE_EVENT, onLanguageChange)'));
	assert.ok(runtime.includes('document.removeEventListener(ADMIN_I18N_CHANGE_EVENT, onLanguageChange)'));
});
