import assert from 'node:assert/strict';
import { describe, it } from 'vitest';
import { detectMentionTrigger, stripMentionTrigger } from '../src/mentions';

describe('ai-ui: trigger de menciones @campo (R13.3)', () => {
	it('detecta @ al inicio o tras espacio al final del texto', () => {
		assert.equal(detectMentionTrigger(''), null);
		assert.equal(detectMentionTrigger('hola'), null);
		assert.equal(detectMentionTrigger('hola@desc'), null, 'sin espacio previo no abre');
		assert.equal(detectMentionTrigger('hola @desc '), null, 'con espacio final ya no hay token');
		assert.deepEqual(detectMentionTrigger('@'), { start: 0, end: 1, query: '' });
		assert.deepEqual(detectMentionTrigger('@tit'), { start: 0, end: 4, query: 'tit' });
		assert.deepEqual(detectMentionTrigger('hola @desc'), { start: 5, end: 10, query: 'desc' });
		assert.deepEqual(detectMentionTrigger('hola @a @b'), { start: 8, end: 10, query: 'b' });
		assert.deepEqual(detectMentionTrigger('hola\n@body'), { start: 5, end: 10, query: 'body' });
	});

	it('quita el trigger @query final al seleccionar una mención', () => {
		assert.equal(stripMentionTrigger('@desc'), '');
		assert.equal(stripMentionTrigger('hola @desc'), 'hola');
		assert.equal(stripMentionTrigger('hola @a @b'), 'hola @a');
		assert.equal(stripMentionTrigger('hola\n@body'), 'hola\n');
		assert.equal(stripMentionTrigger('sin mencion'), 'sin mencion');
	});
});
