/**
 * Errors raised at the boundaries of the website server: its environment and
 * Directus. Messages name variables and collections, never values.
 */

/** One or more environment variables are missing or invalid. */
export class ConfigurationError extends Error {
	override readonly name = 'ConfigurationError';
	/** Names of the invalid variables. */
	readonly variables: readonly string[];

	constructor(message: string, variables: readonly string[]) {
		super(message);
		this.variables = variables;
	}
}

/** A request to Directus failed: network error, timeout or error status. */
export class DirectusRequestError extends Error {
	override readonly name = 'DirectusRequestError';
	/** HTTP status of the Directus response, or `null` when no response arrived. */
	readonly status: number | null;

	constructor(message: string, status: number | null, options?: ErrorOptions) {
		super(message, options);
		this.status = status;
	}
}

/**
 * Content could not be loaded and no cached copy exists. Pages answer with
 * the static 503 page.
 */
export class ContentUnavailableError extends Error {
	override readonly name = 'ContentUnavailableError';
	/** Name of the cached resource that could not be loaded. */
	readonly resource: string;

	constructor(resource: string, options?: ErrorOptions) {
		super(`Content unavailable: ${resource}`, options);
		this.resource = resource;
	}
}
