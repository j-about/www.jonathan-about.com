/**
 * The Dokploy release CI requires before it deploys anything.
 *
 * From 0.31.8, Dokploy deploys an application whose Swarm service has a
 * running container by updating the service and then waiting for Swarm to
 * finish the update (`mechanizeDockerContainer` calls
 * `waitForSwarmServiceUpdate`): it reports the deployment as `done` once Swarm
 * has completed the update, that is once the new container is healthy and the
 * monitor period has passed without a failure, and as `error` when Swarm
 * pauses the update, rolls it back, or has not finished it within Dokploy's
 * wait limit. Earlier releases report `done` as soon as the service is
 * updated, before the new container starts, so a website deployment that
 * follows a Directus deployment could meet a Directus that is still starting
 * or is rolled back afterwards.
 */

export interface DokployVersion {
	readonly major: number;
	readonly minor: number;
	readonly patch: number;
}

export const MINIMUM_DOKPLOY_VERSION: DokployVersion = { major: 0, minor: 31, patch: 8 };

/** `v0.31.9`, as Dokploy reports it, or `0.31.9`, with an optional pre-release or build suffix. */
const VERSION_PATTERN = /^v?(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(?:[-+][0-9A-Za-z.-]+)?$/;

/** Longest part of an unrecognised answer that a message quotes. */
const QUOTED_LENGTH = 40;

export function parseDokployVersion(text: string): DokployVersion | null {
	const match = VERSION_PATTERN.exec(text);
	if (match === null) {
		return null;
	}
	const [, major, minor, patch] = match;
	return { major: Number(major), minor: Number(minor), patch: Number(patch) };
}

export function formatDokployVersion(version: DokployVersion): string {
	return `${String(version.major)}.${String(version.minor)}.${String(version.patch)}`;
}

function isOlder(version: DokployVersion, than: DokployVersion): boolean {
	if (version.major !== than.major) {
		return version.major < than.major;
	}
	if (version.minor !== than.minor) {
		return version.minor < than.minor;
	}
	return version.patch < than.patch;
}

/**
 * Why CI must not deploy with the Dokploy release that reported `reported`,
 * or null when that release is recent enough.
 */
export function dokployVersionProblem(reported: string): string | null {
	const minimum = formatDokployVersion(MINIMUM_DOKPLOY_VERSION);
	const version = parseDokployVersion(reported);
	if (version === null) {
		return `Dokploy reported the version ${JSON.stringify(reported.slice(0, QUOTED_LENGTH))}, which is not a release number`;
	}
	if (isOlder(version, MINIMUM_DOKPLOY_VERSION)) {
		return `Dokploy ${formatDokployVersion(version)} is older than ${minimum}: it reports a deployment as done before Swarm has started the new container; update Dokploy to ${minimum} or later`;
	}
	return null;
}
