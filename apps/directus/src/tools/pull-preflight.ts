/**
 * Checks that `sync:pull` makes before it runs `d6s sync pull`.
 *
 * `d6s` records the URL a pull reads (`source` in `data/metadata.json`) and
 * refuses to pull from any other URL into the same files, because records
 * from two sources would mix their identities. The `local` profile therefore
 * stays at the URL the committed files record, http://127.0.0.1:8055, and the
 * local stack must publish Directus there. The checks stop the pull with a
 * message that says so when the stack's environment file publishes Directus
 * on another port, or when nothing answers `/server/ping` at the profile URL.
 */

/** Profile of `directus.config.json` that `sync:pull` reads. */
export const LOCAL_PROFILE = 'local';

/** Port Docker Compose publishes Directus on when `DIRECTUS_PORT` is unset or empty. */
export const DEFAULT_DIRECTUS_PORT = '8055';

const PING_TIMEOUT_MS = 5000;

function isRecord(value: unknown): value is Record<string, unknown> {
	return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** URL of the `local` profile of a parsed `directus.config.json`, or null when it has none. */
export function localProfileUrl(config: unknown): URL | null {
	if (!isRecord(config) || !isRecord(config.profiles)) {
		return null;
	}
	const profile = config.profiles[LOCAL_PROFILE];
	if (!isRecord(profile) || typeof profile.url !== 'string' || !URL.canParse(profile.url)) {
		return null;
	}
	return new URL(profile.url);
}

/** Port a URL is reached on, its scheme's default port included. */
export function portOf(url: URL): string {
	if (url.port !== '') {
		return url.port;
	}
	return url.protocol === 'https:' ? '443' : '80';
}

/**
 * Port the local stack publishes Directus on, from the text of its
 * environment file: the last `DIRECTUS_PORT` line, or the Compose default
 * when there is none or it is empty.
 */
export function stackDirectusPort(environmentFile: string): string {
	let port = '';
	for (const line of environmentFile.split(/\r?\n/u)) {
		const match = /^\s*DIRECTUS_PORT\s*=\s*(.*?)\s*$/u.exec(line);
		if (match !== null) {
			port = (match[1] ?? '').replace(/^(['"])(.*)\1$/u, '$2');
		}
	}
	return port === '' ? DEFAULT_DIRECTUS_PORT : port;
}

export interface LocalStack {
	/** Path of the stack's environment file, for the message. */
	readonly environmentPath: string;
	/** Text of the environment file, or null when there is none. */
	readonly environmentFile: string | null;
}

export type FetchFunction = (input: URL, init: { signal: AbortSignal }) => Promise<Response>;

/**
 * Returns why `sync:pull` cannot read the local stack at the profile URL, or
 * null when it can.
 */
export async function localStackProblem(
	profileUrl: URL,
	stack: LocalStack,
	fetchFunction: FetchFunction,
): Promise<string | null> {
	const profilePort = portOf(profileUrl);
	const setting = `DIRECTUS_PORT=${profilePort}`;
	if (stack.environmentFile !== null) {
		const stackPort = stackDirectusPort(stack.environmentFile);
		if (stackPort !== profilePort) {
			return `The local stack publishes Directus on port ${stackPort} (DIRECTUS_PORT in ${stack.environmentPath}), but sync:pull reads ${profileUrl.origin}, the URL the committed configuration was pulled from. Set ${setting} in ${stack.environmentPath} and restart the stack with scripts/stack.sh up.`;
		}
	}
	const ping = new URL('server/ping', profileUrl);
	let answered = false;
	try {
		const response = await fetchFunction(ping, { signal: AbortSignal.timeout(PING_TIMEOUT_MS) });
		answered = response.ok;
	} catch {
		answered = false;
	}
	if (!answered) {
		return `No Directus answers at ${ping.href}. sync:pull reads the local stack there, the URL the committed configuration was pulled from: start it with scripts/stack.sh up, with ${setting} in ${stack.environmentPath}.`;
	}
	return null;
}
