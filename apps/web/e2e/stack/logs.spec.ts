import { randomBytes } from 'node:crypto';
import { request as httpRequest } from 'node:http';
import { expect, test } from '../support/fixtures.ts';
import {
	containerLogs,
	DIRECTUS_SERVICE,
	stackEnvironment,
	WEB_SERVICE,
} from '../support/stack.ts';

/**
 * The logs of both containers, after every other test has run against them:
 * one JSON object per line on standard output, nothing on standard error, and
 * none of the personal data or secrets that requests carry. The website writes
 * a request record for the pages but none for its health checks, and never
 * the preview token, wherever a path puts it and however it spells it, nor
 * anything on standard error for a path that does not percent-decode.
 */

/** A client address (TEST-NET-3) and a browser user agent that only the probe requests carry. */
const PROBE = {
	ip: `203.0.113.${String(randomBytes(1)[0] ?? 0)}`,
	userAgent: `Mozilla/5.0 (X11; Linux x86_64) LogProbe/${randomBytes(6).toString('hex')}`,
};

/** The headers a visitor's request carries behind Traefik. */
function probeHeaders(headers: Readonly<Record<string, string>> = {}): Record<string, string> {
	return {
		'user-agent': PROBE.userAgent,
		'x-forwarded-for': PROBE.ip,
		'x-real-ip': PROBE.ip,
		forwarded: `for=${PROBE.ip};proto=https`,
		...headers,
	};
}

type LogRecord = Readonly<Record<string, unknown>>;

function isRecord(value: unknown): value is LogRecord {
	return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** The value of a JSON line, `undefined` when it is not JSON. */
function parseLine(line: string): unknown {
	try {
		const value: unknown = JSON.parse(line);
		return value;
	} catch {
		return undefined;
	}
}

function outputLines(output: string): string[] {
	return output.split('\n').filter((line) => line !== '');
}

function linesThatAreNotJsonObjects(output: string): string[] {
	return outputLines(output).filter((line) => !isRecord(parseLine(line)));
}

/** The `path` of every request record of the website. */
function requestPaths(output: string): unknown[] {
	return outputLines(output)
		.map(parseLine)
		.filter(isRecord)
		.filter((record) => record.msg === 'Request')
		.map((record) => record.path);
}

/**
 * Sends `GET path` to the website with the path exactly as given, like
 * `curl --path-as-is`: dot segments are not resolved and nothing is encoded.
 * Resolves to the status.
 */
function getRawPath(path: string): Promise<number> {
	const { hostname, port } = new URL(stackEnvironment().webUrl);
	return new Promise((resolve, reject) => {
		const outgoing = httpRequest(
			{ hostname, port, path, method: 'GET', headers: probeHeaders() },
			(incoming) => {
				incoming.resume();
				incoming.once('end', () => {
					resolve(incoming.statusCode ?? 0);
				});
			},
		);
		outgoing.once('error', reject);
		outgoing.end();
	});
}

/** Every character of `text` percent-encoded. */
function percentEncoded(text: string): string {
	return [...text].map((character) => `%${character.charCodeAt(0).toString(16)}`).join('');
}

test('the website logs every path that carries the preview token, or does not decode, as JSON without the token', async () => {
	const { previewToken } = stackEnvironment();
	const encodedToken = percentEncoded(previewToken);
	const requests: ReadonlyArray<readonly [string, number, string]> = [
		[`/_data/api/preview/${previewToken}/x`, 404, '/_data/api/preview/[token]'],
		[`/api/preview/${previewToken}/../../x`, 404, '/api/preview/[token]'],
		[`/api/preview/${previewToken}/%2e%2e/%2e%2e//evil`, 404, '/api/preview/[token]'],
		[`/api/x/../preview/${previewToken}/skills`, 302, '/api/x/../preview/[token]'],
		[`/API/Preview/${encodedToken}/skills`, 302, '/API/Preview/[token]'],
		[
			`/${previewToken}/../api/preview/${previewToken}/skills`,
			302,
			'/[token]/../api/preview/[token]',
		],
		[
			`/api/${previewToken}/../preview/${previewToken}/skills`,
			302,
			'/api/[token]/../preview/[token]',
		],
		[`/api/preview/${previewToken}/${previewToken}`, 302, '/api/preview/[token]'],
		[`/${previewToken}`, 404, '/[token]'],
		[`/api/previews/${encodedToken}`, 404, '/api/previews/[token]'],
		[`/api/preview/${previewToken}/%`, 404, '/api/preview/[token]'],
		[`/api/preview/${previewToken}%`, 404, '/api/preview/[token]'],
		['/%', 404, '/%'],
		['/skills%zz', 404, '/skills%zz'],
		['/_data/%E0%A4%A', 404, '/_data/%E0%A4%A'],
		['/media/%/x', 404, '/media/%/x'],
	];
	for (const [path, status] of requests) {
		expect(await getRawPath(path), path.replaceAll(previewToken, '<token>')).toBe(status);
	}

	const { stdout, stderr } = await containerLogs(WEB_SERVICE);
	expect(stderr, 'standard error of the website').toBe('');
	expect(linesThatAreNotJsonObjects(stdout), 'lines of the website that are not JSON').toEqual([]);
	const logged = stdout.toLowerCase();
	for (const form of [previewToken, encodedToken.toLowerCase()]) {
		expect(logged.includes(form), 'the preview token appears in the logs of the website').toBe(
			false,
		);
	}
	const paths = requestPaths(stdout);
	for (const [, , path] of requests) {
		expect(paths, 'paths of the request records of the website').toContain(path);
	}
});

test('both containers log JSON lines without client addresses, user agents or e-mail addresses', async ({
	request,
}) => {
	const { directusUrl, adminEmail } = stackEnvironment();
	const encodedEmail = encodeURIComponent(adminEmail);

	for (const path of [
		'/',
		`/skills?from=${encodedEmail}`,
		'/no-such-page',
		'/healthz',
		'/readyz',
	]) {
		const response = await request.get(path, { headers: probeHeaders() });
		expect(response.status(), path).toBeLessThan(500);
	}
	const preview = await request.get('/api/preview/not-the-token/', {
		headers: probeHeaders(),
		maxRedirects: 0,
	});
	expect(preview.status()).toBe(404);
	const revalidate = await request.post('/api/revalidate', {
		headers: probeHeaders({ authorization: 'Bearer not-the-token' }),
		data: { collection: 'pages' },
	});
	expect(revalidate.status()).toBe(401);

	const ping = await request.get(`${directusUrl}/server/ping`, { headers: probeHeaders() });
	expect(await ping.text()).toBe('pong');
	const login = await request.post(`${directusUrl}/auth/login`, {
		headers: probeHeaders(),
		data: { email: adminEmail, password: 'not-the-password' },
	});
	expect(login.status()).toBe(401);
	const reset = await request.post(`${directusUrl}/auth/password/request`, {
		headers: probeHeaders(),
		data: { email: adminEmail },
	});
	expect(reset.status()).toBe(204);
	const search = await request.get(
		`${directusUrl}/users?filter=${encodeURIComponent(JSON.stringify({ email: { _eq: adminEmail } }))}`,
		{ headers: probeHeaders() },
	);
	expect(search.status()).toBe(403);

	const personalData = {
		'probe IP address': PROBE.ip,
		'probe user agent': PROBE.userAgent,
		'administrator e-mail': adminEmail,
		'URL-encoded administrator e-mail': encodedEmail,
	};
	const webPaths = requestPaths((await containerLogs(WEB_SERVICE)).stdout);
	expect(webPaths, 'paths of the request records of the website').toContain('/skills');
	expect(
		webPaths.filter((path) => path === '/healthz' || path === '/readyz'),
		'request records of the health checks, which the website logs at debug level',
	).toEqual([]);

	for (const service of [WEB_SERVICE, DIRECTUS_SERVICE]) {
		const { stdout, stderr } = await containerLogs(service);
		expect(stdout, `standard output of ${service}`).not.toBe('');
		expect.soft(stderr, `standard error of ${service}`).toBe('');
		expect
			.soft(linesThatAreNotJsonObjects(stdout), `lines of ${service} that are not JSON`)
			.toEqual([]);
		for (const [name, value] of Object.entries(personalData)) {
			expect
				.soft(stdout.includes(value), `the ${name} appears in the logs of ${service}`)
				.toBe(false);
		}
	}
});
