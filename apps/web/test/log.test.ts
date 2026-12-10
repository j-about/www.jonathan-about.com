import { describe, expect, it } from 'vitest';
import { loggablePath } from '../app/server/log.server.ts';

const token = 'c'.repeat(64);

/** A secret of the environment, which logged paths never hold. */
const secret = 'e5'.repeat(32);

/** Every character of `text` percent-encoded. */
function percentEncoded(text: string): string {
	return [...text].map((character) => `%${character.charCodeAt(0).toString(16)}`).join('');
}

/** `text` with every valid percent-encoded byte decoded, malformed sequences kept as they are. */
function decodedLeniently(text: string): string {
	return text.replace(/%([0-9a-f]{2})/giu, (_escape, hex: string) =>
		String.fromCharCode(Number.parseInt(hex, 16)),
	);
}

/** Whether `logged` holds `value` in any letter case, plain or percent-encoded. */
function carries(logged: string, value: string): boolean {
	return decodedLeniently(logged).toLowerCase().includes(value);
}

/** `text` with the letters at even positions in capitals. */
function mixedCase(text: string): string {
	return [...text]
		.map((character, index) => (index % 2 === 0 ? character.toUpperCase() : character))
		.join('');
}

describe('loggablePath', () => {
	it('replaces everything after the prefix of the preview entry point', () => {
		expect(loggablePath(`/api/preview/${token}/projects`, [])).toBe('/api/preview/[token]');
		expect(loggablePath(`/api/preview/${token}`, [])).toBe('/api/preview/[token]');
		expect(loggablePath(`/api/preview/${token}/api/preview/${token}/x`, [])).toBe(
			'/api/preview/[token]',
		);
	});

	it('keeps every other path as it is, without its query string', () => {
		for (const path of [
			'/',
			'/skills',
			'/projects/alpha',
			'/api/previews/x',
			'/api/revalidate',
			'/preview/x',
			'/x/preview/api/y',
			'/api/preview',
			'/api/preview/',
			'/skills%zz',
			'/%E0%A4%A',
		]) {
			expect(loggablePath(path, [secret]), path).toBe(path);
		}
		expect(loggablePath('/skills?from=someone%40example.com', [secret])).toBe('/skills');
		expect(loggablePath('/skills#top', [secret])).toBe('/skills');
	});

	it('hides whatever follows the prefix wherever it appears, whatever route the path matches', () => {
		const cases: ReadonlyArray<readonly [string, string]> = [
			[`/_data/api/preview/${token}/x`, '/_data/api/preview/[token]'],
			[`/projects/api/preview/${token}`, '/projects/api/preview/[token]'],
			[`/api/preview/${token}/../../x`, '/api/preview/[token]'],
			[`/api/preview/${token}/%2e%2e/%2e%2e//evil`, '/api/preview/[token]'],
			[`/api/x/../preview/${token}/../../../y`, '/api/x/../preview/[token]'],
			[`/api/preview/x/../${token}`, '/api/preview/[token]'],
			[`/api/preview/../${token}`, '/api/preview/[token]'],
			[`/./api/preview/${token}/x`, '/./api/preview/[token]'],
			[`/%2e/api/preview/${token}/x`, '/%2e/api/preview/[token]'],
			[`/API/Preview/${token}/x`, '/API/Preview/[token]'],
			[`/%41pi/%70review/${token}`, '/%41pi/%70review/[token]'],
			[`/api/preview/${percentEncoded(token)}/x`, '/api/preview/[token]'],
			[`//api//preview//${token}`, '//api//preview/[token]'],
			[`/api\\preview\\${token}`, '/api\\preview/[token]'],
			[`/api%2Fpreview%2F${token}`, '/api%2Fpreview/[token]'],
			[`/api%5cpreview/${token}`, '/api%5cpreview/[token]'],
			[`/api/preview%2F..%2F${token}`, '/api/preview/[token]'],
			[`/api/preview/${token}/%`, '/api/preview/[token]'],
			[`/api/preview/${token}%`, '/api/preview/[token]'],
			[`/api/preview/%E0%A4%A${token}`, '/api/preview/[token]'],
			[`/api/preview/${token}?token=${token}`, '/api/preview/[token]'],
		];
		for (const [path, logged] of cases) {
			expect(loggablePath(path, []), path).toBe(logged);
		}
	});

	it('never writes what follows the prefix, for any combination of prefix, separators, encodings and suffix', () => {
		const before = ['', '/_data', '/x/..', '/%2e', '/.', '/API', '/projects'];
		const api = ['api', 'API', '%61pi', '%41%50%49'];
		const separators = ['/', '//', '\\', '%2F', '%5c', '/./', '/x/../'];
		const preview = ['preview', 'Preview', '%70review', 'PREVIEW'];
		const tokens = [
			token,
			token.toUpperCase(),
			percentEncoded(token),
			`${token}%`,
			`x/../${token}`,
		];
		const after = ['', '/', '/skills', '/%', '/../..', '/%2e%2e/x', `/api/preview/${token}`];
		for (const head of before) {
			for (const first of api) {
				for (const separator of separators) {
					for (const second of preview) {
						for (const secret of tokens) {
							for (const tail of after) {
								const path = `${head}/${first}${separator}${second}${separator}${secret}${tail}`;
								expect(carries(loggablePath(path, []), token), path).toBe(false);
							}
						}
					}
				}
			}
		}
	});

	it('replaces every segment that holds a secret, however the path spells it', () => {
		const cases: ReadonlyArray<readonly [string, string]> = [
			[`/${secret}`, '/[token]'],
			[`/${secret.toUpperCase()}/skills`, '/[token]/skills'],
			[`/x${secret}y/skills`, '/[token]/skills'],
			[`/${percentEncoded(secret)}`, '/[token]'],
			[`/api/previews/${secret}`, '/api/previews/[token]'],
			[`/${secret}/../skills`, '/[token]/../skills'],
			[`/a%2F${secret}%5Cb`, '/a%2F[token]%5Cb'],
			[`/${secret}/../api/preview/${secret}/skills`, '/[token]/../api/preview/[token]'],
			[`/api/${secret}/../preview/${secret}/skills`, '/api/[token]/../preview/[token]'],
			[`/api/${secret}/preview/x`, '/api/[token]/preview/[token]'],
			[`/${secret}?token=${secret}`, '/[token]'],
		];
		for (const [path, logged] of cases) {
			expect(loggablePath(path, ['', secret]), path).toBe(logged);
		}
		expect(loggablePath(`/${secret.slice(1)}`, [secret])).toBe(`/${secret.slice(1)}`);
		expect(loggablePath('/skills', [''])).toBe('/skills');
	});

	it('never writes a secret, wherever the path puts it and however it spells it', () => {
		const spellings = [secret, secret.toUpperCase(), mixedCase(secret), percentEncoded(secret)];
		const shapes = [
			(value: string) => `/${value}`,
			(value: string) => `/${value}/../skills`,
			(value: string) => `/${value}/%2e%2e/api/preview/x`,
			(value: string) => `/api/${value}/../preview/x`,
			(value: string) => `/api/preview/x/../${value}`,
			(value: string) => `/_data/projects/${value}`,
			(value: string) => `/media/${value}/1`,
			(value: string) => `/a%2F${value}%5Cb`,
			(value: string) => `\\${value}\\x`,
		];
		for (const spelling of spellings) {
			for (const shape of shapes) {
				const path = shape(spelling);
				expect(carries(loggablePath(path, [secret]), secret), path).toBe(false);
			}
		}
	});
});
