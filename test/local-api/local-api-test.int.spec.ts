import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { normalizeAuth } from '@flexicms/core/auth/fields';
import { signResetToken } from '@flexicms/core/auth/jwt';
import { getCollection } from '@flexicms/core/flexi/config-helpers';
import { APIError, ValidationError, createFlexicms, getFlexicms } from '@flexicms/core/local-api';
import type { FlexiCms } from '@flexicms/core/local-api';

import { localApiAppConfig, pageData, postData, sentEmails } from './fixtures/app-config';

// Migrado de scripts/tests/local-api-test.ts (parte determinista). La paridad con
// REST vive en `local-api-rest.int.spec.ts`, que solo corre con TEST_LIVE.
const created: Array<{ collection: string; id: string }> = [];
let flexicms: FlexiCms;

const track = <T extends { id: string }>(collection: string, doc: T): T => {
	created.push({ collection, id: doc.id });
	return doc;
};

beforeAll(() => {
	flexicms = createFlexicms(localApiAppConfig);
});

afterAll(async () => {
	for (const entry of created.reverse()) {
		await flexicms.delete({ collection: entry.collection, id: entry.id }).catch(() => undefined);
	}
});

describe('local API: instancia y singleton', () => {
	it('getFlexicms() devuelve siempre la misma instancia', () => {
		const first = getFlexicms({ config: localApiAppConfig });
		expect(getFlexicms()).toBe(first);
		expect(first.config).toBe(localApiAppConfig);
	});

	it('createFlexicms(config) produce una instancia propia sobre la misma config', () => {
		const separate = createFlexicms(localApiAppConfig);
		expect(separate).not.toBe(flexicms);
		expect(separate.config).toBe(localApiAppConfig);
	});

	it('expone la config de la app (colecciones y global site_settings)', () => {
		expect(Array.isArray(flexicms.config.collections)).toBe(true);
		expect(flexicms.config.collections.length).toBeGreaterThanOrEqual(4);
		expect(flexicms.config.globals?.some((global: { slug: string }) => global.slug === 'site_settings')).toBe(true);
	});

	it('expone sendEmail', () => {
		expect(typeof flexicms.sendEmail).toBe('function');
	});
});

describe('local API: create de posts', () => {
	it('preserva slug explícito, aplica defaults y ejecuta afterChange', async () => {
		const title = `Local API ${randomUUID()}`;
		const explicitSlug = 'slug-provided-by-caller';
		const post = track(
			'posts',
			(await flexicms.create({ collection: 'posts', data: postData({ title, slug: explicitSlug }) })) as {
				id: string;
				slug: string;
				status: string;
				attribution: string;
				hooked_after_change?: boolean;
			},
		);

		expect(typeof post.id).toBe('string');
		expect(post.slug).toBe(explicitSlug);
		expect(post.status).toBe('draft');
		expect(typeof post.attribution).toBe('string');
		expect(post.attribution.length).toBeGreaterThan(0);
		expect(post.hooked_after_change).toBe(true);
	});

	it('cambiar el campo fuente no regenera el slug al actualizar', async () => {
		const post = track(
			'posts',
			(await flexicms.create({
				collection: 'posts',
				data: postData({ title: `Original ${randomUUID()}`, slug: 'slug-manual-fijo' }),
			})) as { id: string; slug: string },
		);

		const updated = await flexicms.update({
			collection: 'posts',
			id: post.id,
			data: { title: `Renamed ${randomUUID()}` },
		});
		expect((updated as { slug: string }).slug).toBe('slug-manual-fijo');
	});
});

describe('local API: validación y errores', () => {
	it('lanza ValidationError con errors[] en un create inválido', async () => {
		await expect(flexicms.create({ collection: 'posts', data: { title: '' } })).rejects.toBeInstanceOf(ValidationError);
	});

	it('lanza APIError 404 al leer una colección desconocida', async () => {
		const error = await flexicms.findByID({ collection: 'nope', id: '1' }).catch((caught: unknown) => caught);
		expect(error).toBeInstanceOf(APIError);
		expect((error as APIError).status).toBe(404);
	});
});

describe('local API: access y overrideAccess', () => {
	it('respeta access con overrideAccess:false para un guest', async () => {
		const error = await flexicms
			.create({ collection: 'posts', data: { title: 'no' }, overrideAccess: false })
			.catch((caught: unknown) => caught);
		expect(error).toBeInstanceOf(APIError);
		expect((error as APIError).status).toBe(403);
	});
});

describe('local API: find / findByID / count', () => {
	let postId: string;

	beforeAll(async () => {
		const post = track(
			'posts',
			(await flexicms.create({ collection: 'posts', data: postData({ title: `Find ${randomUUID()}` }) })) as {
				id: string;
			},
		);
		postId = post.id;
	});

	it('find devuelve docs con metadata de paginación', async () => {
		const found = (await flexicms.find({ collection: 'posts', where: { id: { equals: postId } } })) as {
			docs: Record<string, unknown>[];
			totalDocs: number;
			page: number;
			limit: number;
		};
		expect(Array.isArray(found.docs)).toBe(true);
		expect(found.docs[0]?.id).toBe(postId);
		expect(typeof found.totalDocs).toBe('number');
	});

	it('find oculta los campos hidden de users (password)', async () => {
		const hiddenUsers = (await flexicms.find({ collection: 'users' })) as { docs: Record<string, unknown>[] };
		expect(hiddenUsers.docs.every((doc) => !('password' in doc))).toBe(true);
	});

	it('find con pagination:false devuelve solo {docs}', async () => {
		const noPagination = (await flexicms.find({ collection: 'posts', pagination: false, limit: 1 })) as {
			docs: unknown[];
		};
		expect('totalDocs' in noPagination).toBe(false);
		expect(noPagination.docs.length).toBe(1);
	});

	it('findByID devuelve el documento, lanza 404 y respeta disableErrors', async () => {
		expect((await flexicms.findByID({ collection: 'posts', id: postId }))?.id).toBe(postId);

		const missingId = '00000000-0000-0000-0000-000000000000';
		await expect(flexicms.findByID({ collection: 'posts', id: missingId })).rejects.toBeInstanceOf(APIError);
		expect(await flexicms.findByID({ collection: 'posts', id: missingId, disableErrors: true })).toBeNull();
	});

	it('count cuenta el total y respeta where', async () => {
		const count = await flexicms.count({ collection: 'posts' });
		expect(count.totalDocs).toBeGreaterThan(0);

		const empty = await flexicms.count({
			collection: 'posts',
			where: { id: { equals: '00000000-0000-0000-0000-000000000000' } },
		});
		expect(empty.totalDocs).toBe(0);
	});

	it('update por id aplica el cambio y devuelve el doc', async () => {
		const updated = await flexicms.update({ collection: 'posts', id: postId, data: { rating: 7 } });
		expect(updated && !('docs' in updated)).toBe(true);
		expect((updated as { rating: number }).rating).toBe(7);
	});

	it('update por where devuelve {docs, errors} y persiste el cambio', async () => {
		const multi = await flexicms.update({
			collection: 'posts',
			where: { id: { equals: postId } },
			data: { rating: 8 },
		});
		expect('docs' in (multi ?? {})).toBe(true);
		expect((multi as { errors: unknown[] }).errors.length).toBe(0);
		expect((await flexicms.findByID({ collection: 'posts', id: postId }))?.rating).toBe(8);
	});

	it('delete por id devuelve el doc y el documento deja de existir', async () => {
		const deleted = await flexicms.delete({ collection: 'posts', id: postId });
		expect(deleted && !('docs' in deleted)).toBe(true);
		expect((deleted as { id: string }).id).toBe(postId);
		await expect(flexicms.findByID({ collection: 'posts', id: postId })).rejects.toBeInstanceOf(APIError);

		const multiDelete = await flexicms.delete({
			collection: 'posts',
			where: { id: { equals: '00000000-0000-0000-0000-000000000000' } },
		});
		expect('docs' in (multiDelete ?? {})).toBe(true);
		expect((multiDelete as { errors: unknown[] }).errors.length).toBe(0);
	});
});

describe('local API: duplicate', () => {
	it('sufija solo los campos únicos (useAsTitle único) y reintenta por colisión', async () => {
		const source = await flexicms.create({
			collection: 'users',
			data: {
				name: `Dup ${randomUUID()}`,
				email: `dup-${randomUUID()}@example.com`,
				username: `dup-${randomUUID()}`,
				password: 'FlexiTest-2026!',
			},
			disableVerificationEmail: true,
		});
		const dupSource = track('users', source as { id: string; email: string });

		const dup1 = track(
			'users',
			(await flexicms.duplicate({ collection: 'users', id: dupSource.id, disableVerificationEmail: true })) as {
				id: string;
				email: string;
				name: string;
			},
		);
		expect(dup1.id).not.toBe(dupSource.id);
		// `email` es único y es useAsTitle → recibe el sufijo.
		expect(dup1.email).toBe(`${dupSource.email} (Duplicated)`);
		// `name` no es único → queda intacto (no se sufija).
		expect(dup1.name).toBe((source as { name: string }).name);

		const dup2 = track(
			'users',
			(await flexicms.duplicate({ collection: 'users', id: dupSource.id, disableVerificationEmail: true })) as {
				id: string;
				email: string;
			},
		);
		expect(dup2.email).toBe(`${dupSource.email} (Duplicated 2)`);
		expect(Boolean(await flexicms.findByID({ collection: 'users', id: dup1.id }))).toBe(true);
		expect(Boolean(await flexicms.findByID({ collection: 'users', id: dup2.id }))).toBe(true);
	});

	it('no sufija campos no únicos ni el slug no único', async () => {
		const source = track(
			'posts',
			(await flexicms.create({ collection: 'posts', data: postData({ title: `NoUnique ${randomUUID()}` }) })) as {
				id: string;
				title: string;
				slug: string;
			},
		);
		const copy = track(
			'posts',
			(await flexicms.duplicate({ collection: 'posts', id: source.id })) as {
				id: string;
				title: string;
				slug: string;
			},
		);
		expect(copy.title).toBe(source.title);
		expect(copy.slug).toBe(source.slug);
	});

	it('devuelve 404 al duplicar un id inexistente', async () => {
		const error = await flexicms
			.duplicate({ collection: 'posts', id: '00000000-0000-0000-0000-000000000000' })
			.catch((caught: unknown) => caught);
		expect((error as APIError).status).toBe(404);
	});

	it('devuelve 403 al duplicar sin read y overrideAccess:false', async () => {
		const source = track(
			'posts',
			(await flexicms.create({ collection: 'posts', data: postData({ title: `DupDenied ${randomUUID()}` }) })) as {
				id: string;
			},
		);
		const error = await flexicms
			.duplicate({ collection: 'posts', id: source.id, overrideAccess: false, user: null })
			.catch((caught: unknown) => caught);
		expect((error as APIError).status).toBe(403);
	});
});

describe('local API: create con duplicateFromID', () => {
	it('copia los campos no sobrescritos sin regenerar el slug automáticamente', async () => {
		const pageSource = track(
			'pages',
			(await flexicms.create({ collection: 'pages', data: pageData({ title: `Base ${randomUUID()}`, body: 'cuerpo' }) })) as {
				id: string;
				body: string;
				slug: string;
			},
		);
		const pageCopy = track(
			'pages',
			(await flexicms.create({
				collection: 'pages',
				data: { title: `Copia ${randomUUID()}` },
				duplicateFromID: pageSource.id,
			})) as { id: string; title: string; body: string; slug: string },
		);

		expect(pageCopy.body).toBe('cuerpo');
		expect(pageCopy.title.startsWith('Copia ')).toBe(true);
		expect(pageCopy.id).not.toBe(pageSource.id);
		expect(pageCopy.slug).toBe(pageSource.slug);
	});

	it('devuelve 404 si el original no existe', async () => {
		const error = await flexicms
			.create({ collection: 'pages', data: { title: 'x' }, duplicateFromID: '00000000-0000-0000-0000-000000000000' })
			.catch((caught: unknown) => caught);
		expect((error as APIError).status).toBe(404);
	});
});

describe('local API: findDistinct', () => {
	it('devuelve values, field, totalDocs y perPage', async () => {
		const pages: Array<{ id: string }> = [];
		for (const compact of [true, true, false]) {
			const page = (await flexicms.create({
				collection: 'pages',
				data: pageData({ title: `Distinct ${randomUUID()}`, compact }),
			})) as { id: string };
			pages.push(track('pages', page));
		}
		const ids = pages.map((page) => page.id);
		const where = { id: { in: ids } };

		const distinct = await flexicms.findDistinct({ collection: 'pages', field: 'compact', where });
		expect(distinct.field).toBe('compact');
		expect(distinct.values).toEqual([false, true]);
		expect(distinct.totalDocs).toBe(2);
		expect(distinct.perPage).toBe(10);
		expect(distinct.limit).toBe(10);
	});

	it('respeta where, sort (array y string) y pagina los valores', async () => {
		const withCompact = async (compact: boolean) =>
			track(
				'pages',
				(await flexicms.create({
					collection: 'pages',
					data: pageData({ title: `DistinctSort ${randomUUID()}`, compact }),
				})) as { id: string; title: string },
			);
		const first = await withCompact(true);
		const second = await withCompact(false);
		const where = { id: { in: [first.id, second.id] } };

		const byTitle = await flexicms.findDistinct({
			collection: 'pages',
			field: 'compact',
			where: { title: { equals: second.title } },
		});
		expect(byTitle.values).toEqual([false]);
		expect(byTitle.totalDocs).toBe(1);

		const desc = await flexicms.findDistinct({
			collection: 'pages',
			field: 'compact',
			where,
			sort: [{ field: 'compact', direction: 'desc' }],
		});
		expect(desc.values).toEqual([true, false]);

		const stringSort = await flexicms.findDistinct({ collection: 'pages', field: 'compact', sort: 'compact', where });
		expect(stringSort.values).toEqual([false, true]);

		const paged = await flexicms.findDistinct({ collection: 'pages', field: 'compact', where, limit: 1, page: 2 });
		expect(paged.values).toEqual([true]);
		expect(paged.totalDocs).toBe(2);
		expect(paged.perPage).toBe(1);
		expect(paged.hasPrevPage).toBe(true);
		expect(paged.hasNextPage).toBe(false);
	});

	it('rechaza un campo inexistente (400) y un read denegado (403)', async () => {
		const badField = await flexicms.findDistinct({ collection: 'pages', field: 'nope' }).catch((caught: unknown) => caught);
		expect((badField as APIError).status).toBe(400);

		const denied = await flexicms
			.findDistinct({ collection: 'users', field: 'email', overrideAccess: false, user: null })
			.catch((caught: unknown) => caught);
		expect((denied as APIError).status).toBe(403);
	});
});

describe('local API: globals', () => {
	it('findGlobal crea defaults, updateGlobal aplica y findGlobal devuelve el estado', async () => {
		const initial = await flexicms.findGlobal({ slug: 'site_settings' });
		expect(typeof initial?.company_name).toBe('string');

		const updated = await flexicms.updateGlobal({ slug: 'site_settings', data: { tagline: '__local_api_test__' } });
		expect(updated.tagline).toBe('__local_api_test__');

		const current = await flexicms.findGlobal({ slug: 'site_settings' });
		expect(current?.tagline).toBe('__local_api_test__');
	});
});

describe('local API: flujo de auth de users', () => {
	const email = `local-api-${randomUUID()}@example.com`;
	const password = 'FlexiTest-2026!';
	let userId: string;
	let loginToken: string;

	it('crea el usuario sin verificar con token de verificación', async () => {
		const createdUser = track(
			'users',
			(await flexicms.create({
				collection: 'users',
				data: { name: 'Local API Test', email, username: `lap-${randomUUID()}`, password },
				showHiddenFields: true,
			})) as { id: string; _verified?: boolean; _verificationToken?: string },
		);
		userId = createdUser.id;
		expect(typeof userId).toBe('string');
		expect(createdUser._verified).toBe(false);
		expect(typeof createdUser._verificationToken).toBe('string');
	});

	it('bloquea el login antes de verificar (403)', async () => {
		const error = await flexicms.login({ collection: 'users', email, password }).catch((caught: unknown) => caught);
		expect((error as APIError).status).toBe(403);
	});

	it('verifica el email y rechaza un token inválido (400)', async () => {
		const rows = await flexicms.config.db.list('users', { where: { email }, limit: 1 });
		const token = rows[0]?._verificationToken as string;
		expect(await flexicms.verifyEmail({ collection: 'users', token })).toBe(true);

		const error = await flexicms
			.verifyEmail({ collection: 'users', token: 'no-such-token' })
			.catch((caught: unknown) => caught);
		expect((error as APIError).status).toBe(400);
	});

	it('permite el login verificado y no expone password', async () => {
		const login = await flexicms.login({ collection: 'users', email, password });
		expect(typeof login.token).toBe('string');
		expect(login.user.id).toBe(userId);
		expect(typeof login.exp).toBe('number');
		expect('password' in login.user).toBe(false);
		loginToken = login.token;
	});

	it('rechaza una password incorrecta (401)', async () => {
		const error = await flexicms
			.login({ collection: 'users', email, password: 'wrong-password-1' })
			.catch((caught: unknown) => caught);
		expect((error as APIError).status).toBe(401);
	});

	it('exige usuario para unlock y lo acepta con usuario autenticado', async () => {
		const guest = await flexicms.unlock({ collection: 'users', email }).catch((caught: unknown) => caught);
		expect((guest as APIError).status).toBe(401);

		const login = await flexicms.login({ collection: 'users', email, password });
		expect(await flexicms.unlock({ collection: 'users', email, user: login.user })).toBe(true);
	});

	it('resuelve el usuario desde el header Authorization y devuelve null sin token', async () => {
		const authenticated = await flexicms.auth({
			collection: 'users',
			headers: new Headers({ Authorization: `JWT ${loginToken}` }),
		});
		expect(authenticated.user?.id).toBe(userId);
		expect(authenticated.strategy).toBe('local-jwt');

		const anonymous = await flexicms.auth({ collection: 'users', headers: new Headers() });
		expect(anonymous.user).toBeNull();
	});

	it('envía el email de forgotPassword y permite resetear la password', async () => {
		sentEmails.length = 0;
		const forgot = await flexicms.forgotPassword({ collection: 'users', email });
		expect(forgot.message).toBe('Success');
		expect(sentEmails.length).toBe(1);

		const usersCollection = getCollection(flexicms.config, 'users')!;
		const authOptions = normalizeAuth(usersCollection.auth);
		const rows = await flexicms.config.db.list('users', { where: { email }, limit: 1 });
		const resetToken = await signResetToken(usersCollection, rows[0], authOptions.forgotPassword.expiration, flexicms.config);

		const reset = await flexicms.resetPassword({ collection: 'users', token: resetToken, password: `${password}x2` });
		expect(typeof reset.token).toBe('string');
		expect(reset.user.id).toBe(userId);
		expect('password' in reset.user).toBe(false);

		const relogin = await flexicms.login({ collection: 'users', email, password: `${password}x2` });
		expect(relogin.user.id).toBe(userId);
	});
});

describe('local API: select, depth y populate', () => {
	it('select:{} devuelve solo id y select incluye siempre id', async () => {
		const page = track(
			'pages',
			(await flexicms.create({ collection: 'pages', data: pageData({ title: `Select A ${randomUUID()}`, body: 'hola' }) })) as {
				id: string;
				title: string;
			},
		);

		const onlyId = (await flexicms.find({ collection: 'pages', where: { id: { equals: page.id } }, select: {} })) as {
			docs: Record<string, unknown>[];
		};
		expect(onlyId.docs.length).toBe(1);
		expect(Object.keys(onlyId.docs[0])).toEqual(['id']);

		const picked = await flexicms.findByID({ collection: 'pages', id: page.id, select: { title: true } });
		expect(Object.keys(picked ?? {}).sort().join(',')).toBe('id,title');

		const excluded = (await flexicms.find({
			collection: 'pages',
			where: { id: { equals: page.id } },
			select: { body: false },
		})) as { docs: Record<string, unknown>[] };
		expect('body' in excluded.docs[0]).toBe(false);
		expect('title' in excluded.docs[0]).toBe(true);
	});

	it('ordena en base de datos con SortKey[] de una y varias claves', async () => {
		const p1 = track(
			'pages',
			(await flexicms.create({ collection: 'pages', data: pageData({ title: `Sort A ${randomUUID()}` }) })) as {
				id: string;
				title: string;
			},
		);
		const p2 = track(
			'pages',
			(await flexicms.create({ collection: 'pages', data: pageData({ title: `Sort B ${randomUUID()}` }) })) as {
				id: string;
				title: string;
			},
		);
		const where = { or: [{ id: { equals: p1.id } }, { id: { equals: p2.id } }] };

		const desc = (await flexicms.find({
			collection: 'pages',
			where,
			sort: [{ field: 'title', direction: 'desc' }],
			select: { title: true },
		})) as { docs: Array<{ title: string }> };
		expect(desc.docs.map((doc) => doc.title)).toEqual([p2.title, p1.title]);

		const multi = (await flexicms.find({
			collection: 'pages',
			where,
			sort: [
				{ field: 'title', direction: 'asc' },
				{ field: 'id', direction: 'desc' },
			],
			select: { title: true },
		})) as { docs: Array<{ title: string }> };
		expect(multi.docs.map((doc) => doc.title)).toEqual([p1.title, p2.title]);
	});

	it('respeta depth 0/1 y el populate override sobre relaciones hasMany', async () => {
		const user = track(
			'users',
			(await flexicms.create({
				collection: 'users',
				data: {
					name: 'Populate Target',
					email: `populate-${randomUUID()}@example.com`,
					username: `pop-${randomUUID()}`,
					password: 'FlexiTest-2026!',
				},
				disableVerificationEmail: true,
				showHiddenFields: true,
			})) as { id: string },
		);
		const post = track(
			'posts',
			(await flexicms.create({
				collection: 'posts',
				data: postData({ title: `Populate ${randomUUID()}`, author: [user.id] }),
			})) as { id: string },
		);

		const deep0 = await flexicms.findByID({ collection: 'posts', id: post.id, depth: 0 });
		expect(deep0?.author).toEqual([user.id]);

		const deep1 = await flexicms.findByID({ collection: 'posts', id: post.id, depth: 1 });
		const author = (deep1?.author as Record<string, unknown>[] | undefined)?.[0];
		expect((deep1?.author as unknown[] | undefined)?.length).toBe(1);
		expect(author?.id).toBe(user.id);
		expect('password' in (author ?? {})).toBe(false);
		expect('_verificationToken' in (author ?? {})).toBe(false);
		expect('loginAttempts' in (author ?? {})).toBe(false);

		const popped = (await flexicms.find({
			collection: 'posts',
			where: { id: { equals: post.id } },
			depth: 1,
			populate: { users: { name: true } },
		})) as { docs: Record<string, unknown>[] };
		const overridden = (popped.docs[0]?.author as Record<string, unknown>[] | undefined)?.[0];
		expect(Object.keys(overridden ?? {}).sort().join(',')).toBe('id,name');
	});

	it('findGlobal acepta select', async () => {
		const selected = await flexicms.findGlobal({ slug: 'site_settings', select: { company_name: true } });
		expect(Object.keys(selected ?? {}).sort().join(',')).toBe('company_name,id');
	});
});

describe('local API: select anidado en contenedores', () => {
	let nestedId: string;

	beforeAll(async () => {
		const post = track(
			'posts',
			(await flexicms.create({
				collection: 'posts',
				data: postData({
					title: `Nested ${randomUUID()}`,
					address: { street: 'Calle 1', city: 'Madrid', zip: '28001' },
					gallery: [
						{ url: 'https://example.test/1.jpg', alt: 'a1', caption: 'c1' },
						{ url: 'https://example.test/2.jpg', alt: 'a2' },
					],
					layout: [
						{ blockType: 'quote', text: 'cita', author: 'autor' },
						{ blockType: 'cta', title: 'CTA', button_label: 'Ver' },
					],
					metadata: { secret: 's', other: 'o' },
				}),
			})) as { id: string },
		);
		nestedId = post.id;
	});

	it('group include deja solo la sub-clave pedida', async () => {
		const selected = (await flexicms.findByID({
			collection: 'posts',
			id: nestedId,
			select: { address: { city: true } },
		})) as Record<string, unknown>;
		expect(Object.keys((selected.address ?? {}) as Record<string, unknown>).join(',')).toBe('city');
		expect('title' in selected).toBe(false);
		expect('gallery' in selected).toBe(false);
		expect('layout' in selected).toBe(false);
	});

	it('group mixto combina include top-level y anidado', async () => {
		const selected = (await flexicms.findByID({
			collection: 'posts',
			id: nestedId,
			select: { title: true, address: { city: true } },
		})) as Record<string, unknown>;
		expect(selected.title).toBeDefined();
		expect(Object.keys((selected.address ?? {}) as Record<string, unknown>).join(',')).toBe('city');
	});

	it('group exclude quita la sub-clave y conserva el resto', async () => {
		const selected = (await flexicms.find({
			collection: 'posts',
			where: { id: { equals: nestedId } },
			select: { address: { city: false } },
		})) as { docs: Record<string, unknown>[] };
		const address = selected.docs[0]?.address as Record<string, unknown>;
		expect('city' in address).toBe(false);
		expect(address.street).toBe('Calle 1');
		expect(address.zip).toBe('28001');
		expect('title' in (selected.docs[0] ?? {})).toBe(true);
	});

	it('group con todo excluido se omite', async () => {
		const selected = (await flexicms.findByID({
			collection: 'posts',
			id: nestedId,
			select: { address: { street: false, city: false, zip: false } },
		})) as Record<string, unknown>;
		expect('address' in selected).toBe(false);
	});

	it('array include proyecta cada fila y exclude quita la sub-clave', async () => {
		const included = (await flexicms.findByID({
			collection: 'posts',
			id: nestedId,
			select: { gallery: { alt: true } },
		})) as Record<string, unknown>;
		const rows = included.gallery as Array<Record<string, unknown>>;
		expect(Array.isArray(rows)).toBe(true);
		expect(rows.length).toBe(2);
		expect(rows.every((row) => Object.keys(row).sort().join(',') === 'alt,id' && String(row.alt).startsWith('a') && typeof row.id === 'string')).toBe(true);

		const excluded = (await flexicms.findByID({
			collection: 'posts',
			id: nestedId,
			select: { gallery: { caption: false } },
		})) as Record<string, unknown>;
		const excludedRows = excluded.gallery as Array<Record<string, unknown>>;
		expect(excludedRows.every((row) => !('caption' in row) && row.url !== undefined && row.alt !== undefined && typeof row.id === 'string')).toBe(true);
	});

	it('blocks conserva id, blockType y solo los campos pedidos del bloque', async () => {
		const selected = (await flexicms.findByID({
			collection: 'posts',
			id: nestedId,
			select: { layout: { text: true } },
		})) as Record<string, unknown>;
		const blocks = selected.layout as Array<Record<string, unknown>>;
		expect(blocks.length).toBe(2);
		expect(typeof blocks[0]?.id).toBe('string');
		expect(typeof blocks[1]?.id).toBe('string');
		expect(blocks[0]?.blockType).toBe('quote');
		expect(blocks[0]?.text).toBe('cita');
		expect('author' in (blocks[0] ?? {})).toBe(false);
		expect(blocks[1]?.blockType).toBe('cta');
		expect('title' in (blocks[1] ?? {})).toBe(false);
	});

	it('json es hoja y no se recorta con select anidado', async () => {
		const selected = (await flexicms.findByID({
			collection: 'posts',
			id: nestedId,
			select: { metadata: { secret: true } },
		})) as Record<string, unknown>;
		expect(Object.keys((selected.metadata ?? {}) as Record<string, unknown>).sort().join(',')).toBe('other,secret');
	});

	it('find (list) proyecta igual que findByID', async () => {
		const selected = (await flexicms.find({
			collection: 'posts',
			where: { id: { equals: nestedId } },
			select: { address: { city: true } },
		})) as { docs: Record<string, unknown>[] };
		expect(Object.keys((selected.docs[0]?.address ?? {}) as Record<string, unknown>).join(',')).toBe('city');
	});
});

describe('local API: select anidado en populate', () => {
	it('recorta el array del documento poblado y deja solo id + campo anidado', async () => {
		const user = track(
			'users',
			(await flexicms.create({
				collection: 'users',
				data: {
					name: 'Populate Nested',
					email: `populate-nested-${randomUUID()}@example.com`,
					username: `pn-${randomUUID()}`,
					password: 'FlexiTest-2026!',
					addresses: [{ addressLine1: '1 Main St', city: 'Madrid', postalCode: '28000', country: 'ES' }],
				},
				disableVerificationEmail: true,
				showHiddenFields: true,
			})) as { id: string },
		);
		const settingsBefore = await flexicms.config.db.get('site_settings', 'site_settings');
		const featuredBefore = (settingsBefore?.featured_user ?? null) as string | null;

		try {
			await flexicms.updateGlobal({ slug: 'site_settings', data: { featured_user: user.id } });
			const populated = (await flexicms.findGlobal({
				slug: 'site_settings',
				depth: 1,
				populate: { users: { addresses: { city: true } } },
			})) as Record<string, unknown>;
			const populatedUser = populated.featured_user as Record<string, unknown>;
			const addresses = populatedUser?.addresses as Array<Record<string, unknown>>;

			expect(Array.isArray(addresses)).toBe(true);
			expect(Object.keys(addresses[0] ?? {}).sort().join(',')).toBe('city,id');
			expect(Object.keys(populatedUser ?? {}).sort().join(',')).toBe('addresses,id');
		} finally {
			await flexicms.updateGlobal({
				slug: 'site_settings',
				data: { featured_user: featuredBefore ?? null },
			});
		}
	});
});

describe('local API: join field', () => {
	let userId: string;
	let articleIds: string[];
	let verificationToken: string;

	beforeAll(async () => {
		const user = track(
			'users',
			(await flexicms.create({
				collection: 'users',
				data: {
					name: 'Join Owner',
					email: `join-owner-${randomUUID()}@example.com`,
					username: `jo-${randomUUID()}`,
					password: 'FlexiTest-2026!',
				},
				showHiddenFields: true,
			})) as { id: string; _verificationToken?: string },
		);
		userId = user.id;
		verificationToken = user._verificationToken as string;
		await flexicms.verifyEmail({ collection: 'users', token: verificationToken });
		articleIds = [];
		for (const title of ['C1', 'C2']) {
			// `defaultSort: '-createdAt'` necesita timestamps distintos: la escritura en
			// memoria comparte milisegundo y el orden quedaría indefinido.
			if (articleIds.length > 0) await new Promise((resolve) => setTimeout(resolve, 5));
			const article = track(
				'articles',
				(await flexicms.create({ collection: 'articles', data: { title, body: title, author: userId } })) as {
					id: string;
				},
			);
			articleIds.push(article.id);
		}
	});

	it('resuelve los documentos que apuntan al doc con defaultSort y hasNextPage', async () => {
		const joinUser = await flexicms.findByID({ collection: 'users', id: userId });
		const join = joinUser?.user_articles as { docs: Array<{ id: string }>; hasNextPage: boolean; totalDocs?: unknown };
		expect(join.docs.length).toBe(2);
		expect(join.docs.every((doc) => articleIds.includes(doc.id))).toBe(true);
		expect(join.hasNextPage).toBe(false);
		expect(join.docs[0]?.id).toBe(articleIds[1]);
		expect(join.totalDocs).toBeUndefined();
	});

	it('aplica joins.limit, joins.count, joins.sort y joins.where', async () => {
		const limited = (await flexicms.findByID({
			collection: 'users',
			id: userId,
			joins: { user_articles: { limit: 1 } },
		})) as Record<string, unknown>;
		const limitedJoin = limited.user_articles as { docs: unknown[]; hasNextPage: boolean; totalDocs?: number };
		expect(limitedJoin.docs.length).toBe(1);
		expect(limitedJoin.hasNextPage).toBe(true);
		expect(limitedJoin.totalDocs).toBeUndefined();

		const counted = (await flexicms.findByID({
			collection: 'users',
			id: userId,
			joins: { user_articles: { count: true } },
		})) as Record<string, unknown>;
		const countedJoin = counted.user_articles as { docs: unknown[]; totalDocs?: number };
		expect(countedJoin.totalDocs).toBe(2);
		expect(countedJoin.docs.length).toBe(2);

		const sorted = (await flexicms.findByID({
			collection: 'users',
			id: userId,
			joins: { user_articles: { sort: 'createdAt' } },
		})) as Record<string, unknown>;
		expect((sorted.user_articles as { docs: Array<{ id: string }> }).docs[0]?.id).toBe(articleIds[0]);

		const filtered = (await flexicms.findByID({
			collection: 'users',
			id: userId,
			joins: { user_articles: { where: { title: { equals: 'C1' } } } },
		})) as Record<string, unknown>;
		const filteredDocs = (filtered.user_articles as { docs: Array<{ id: string }> }).docs;
		expect(filteredDocs.length).toBe(1);
		expect(filteredDocs[0]?.id).toBe(articleIds[0]);

		const unlimited = (await flexicms.findByID({
			collection: 'users',
			id: userId,
			joins: { user_articles: { limit: 0 } },
		})) as Record<string, unknown>;
		expect((unlimited.user_articles as { docs: unknown[] }).docs.length).toBe(2);
	});

	it('joins:false no resuelve el join', async () => {
		const off = (await flexicms.findByID({ collection: 'users', id: userId, joins: false })) as Record<string, unknown>;
		expect(off.user_articles).toBeUndefined();
	});

	it('respeta select include/exclude alrededor del join', async () => {
		const includeJoin = (await flexicms.findByID({
			collection: 'users',
			id: userId,
			select: { id: true, user_articles: true },
		})) as Record<string, unknown>;
		expect((includeJoin.user_articles as { docs: unknown[] }).docs.length).toBe(2);

		const includeOnlyId = (await flexicms.findByID({
			collection: 'users',
			id: userId,
			select: { id: true },
		})) as Record<string, unknown>;
		expect(includeOnlyId.user_articles).toBeUndefined();

		const excludeJoin = (await flexicms.findByID({
			collection: 'users',
			id: userId,
			select: { user_articles: false },
		})) as Record<string, unknown>;
		expect(excludeJoin.user_articles).toBeUndefined();
	});

	it('resuelve el join con un usuario autenticado y overrideAccess:false', async () => {
		const rows = await flexicms.config.db.list('users', { where: { id: { equals: userId } }, limit: 1 });
		const email = rows[0]?.email as string;
		const login = await flexicms.login({ collection: 'users', email, password: 'FlexiTest-2026!' });
		const joined = await flexicms.findByID({
			collection: 'users',
			id: userId,
			overrideAccess: false,
			user: login.user,
		});
		expect(((joined?.user_articles ?? {}) as { docs: unknown[] }).docs.length).toBe(2);
	});

	it('select:{} no proyecta el join', async () => {
		const list = (await flexicms.find({ collection: 'articles', where: { id: { in: articleIds } }, select: {} })) as {
			docs: Record<string, unknown>[];
		};
		expect(list.docs.every((doc) => Object.keys(doc).length === 1 && 'id' in doc)).toBe(true);
	});
});
