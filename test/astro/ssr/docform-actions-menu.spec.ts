import { it } from 'vitest';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { compile } from 'svelte/compiler';

it('DocForm acciones secundarias: menú flotante con floating-ui estilo Payload', () => {
	const menu = readFileSync('../packages/astro/src/components/admin/MoreActionsMenu.svelte', 'utf8');
	const compiled = compile(menu, { filename: 'MoreActionsMenu.svelte', generate: 'server' }).js.code;
	assert.ok(compiled.length > 0, 'The actions menu must compile in SSR');
	const { warnings } = compile(menu, { filename: 'MoreActionsMenu.svelte', generate: 'client' });
	assert.deepEqual(warnings.filter((warning) => warning.code.startsWith('a11y')).map((warning) => warning.code), []);

	assert.ok(menu.includes("from '@floating-ui/dom'"), 'The popup must use the project floating-ui dependency');
	assert.ok(menu.includes('autoUpdate') && menu.includes('computePosition(reference, floating'));
	assert.ok(menu.includes("placement: 'bottom-end'") && menu.includes("strategy: 'fixed'"));
	assert.ok(menu.includes('offset(6)') && menu.includes('flip({ padding: 8 })') && menu.includes('shift({ padding: 8 })'));

	assert.ok(menu.includes('aria-haspopup="menu"') && menu.includes('aria-expanded={open}'));
	assert.ok(menu.includes('role="menu"') && menu.includes('role="menuitem"'), 'The popup must expose menu semantics');
	assert.ok(menu.includes('{#if actions.length > 0}'), 'The trigger must be hidden when there are no actions');
	assert.ok(menu.includes('onPointerDown') && menu.includes("event.key === 'Escape'"), 'Click-outside and Escape must close the popup');
	assert.ok(menu.includes("event.key === 'ArrowDown'") && menu.includes("event.key === 'ArrowUp'"));
	assert.ok(menu.includes('visibility: hidden') && menu.includes('.more-actions__panel.positioned'), 'The panel is only visible after floating-ui positions it');
	assert.ok(menu.includes('z-index: 1300'), 'The panel must sit above the sticky action bar (1000) and drawers (1200)');
});

it('DocForm: las cinco acciones condicionadas viven en el menú, no en la barra', () => {
	const src = readFileSync('../packages/astro/src/components/admin/DocForm.svelte', 'utf8');
	compile(src, { filename: 'DocForm.svelte', generate: 'server' });

	assert.ok(src.includes('import MoreActionsMenu from "./MoreActionsMenu.svelte"'));
	assert.ok(src.includes('<MoreActionsMenu label={t(\'general.actions\')} actions={moreActions} />'));
	assert.ok(src.includes('const moreActions = $derived.by('), 'Secondary actions are built from the current document state');

	const actionsStart = src.indexOf('const moreActions = $derived.by(');
	const actionsBlock = src.slice(actionsStart);
	assert.ok(actionsBlock.includes('if (draftsEnabled && effectiveStatus === "published")'), 'Unpublish keeps its status condition');
	assert.ok(actionsBlock.includes('if (draftsEnabled && localizedStatus && canSave)'), 'Publish all locales keeps its localization/permission condition');
	assert.ok(actionsBlock.includes('if (effectiveStatus === "published")'), 'Unpublish all locales keeps its status condition');
	assert.ok(actionsBlock.includes('if (canDuplicate)') && actionsBlock.includes('if (canDelete || canTrash)'));
	assert.ok(actionsBlock.includes('disabled: !canSave || lockDisabled'));
	assert.ok(actionsBlock.includes('disabled: activeSave || lockDisabled'));

	for (const key of ["t('form.unpublish')", "t('form.publishAllLocales')", "t('form.unpublishAllLocales')", "t('general.duplicate')", "t('general.delete')"]) {
		assert.equal(src.split(key).length - 1, 1, `${key} must only appear once, inside the actions menu`);
	}
	assert.ok(!src.includes('class="admin-docform-more"'), 'The old inert kebab button is gone');
	assert.ok(!src.includes('class="admin-docform-danger"'));

	// Las acciones que el usuario quiso conservar en la barra siguen ahí.
	assert.ok(src.includes("onclick={() => save(\"draft\")}"), 'Save as draft stays in the action bar');
	assert.ok(src.includes("onclick={revertToPublished}"), 'Revert to published stays in the action bar');
	assert.ok(src.includes('type="datetime-local"'), 'Scheduling controls stay in the action bar');
	assert.ok(src.includes("onclick={() => (deleteModalOpen = true)}") && src.includes('t(\'general.restore\')'), 'The trash view keeps its own buttons');
});
