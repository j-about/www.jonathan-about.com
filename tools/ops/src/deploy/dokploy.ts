/**
 * The three Dokploy API operations CI uses, authenticated with an API key in
 * the `x-api-key` header:
 * - `GET /api/settings.getDokployVersion` answers the release of Dokploy as
 *   a JSON string, such as `"v0.31.9"`.
 * - `POST /api/application.deploy` queues a deployment. Dokploy creates the
 *   deployment record when its worker starts the job, with the title and
 *   description given here.
 * - `GET /api/deployment.all?applicationId=` lists the application's
 *   deployments, newest first, each with its status: `running`, `done`,
 *   `error` or `cancelled`.
 */

import { type Fetch, HttpError, isRecord, optionalString, requestJson } from './http.ts';

export interface DokployDeployment {
	readonly deploymentId: string;
	readonly title: string | null;
	readonly description: string | null;
	readonly status: string;
	readonly errorMessage: string | null;
	readonly createdAt: string | null;
}

export interface DokployApi {
	version(): Promise<string>;
	deploy(applicationId: string, title: string, description: string): Promise<void>;
	deployments(applicationId: string): Promise<DokployDeployment[]>;
}

function parseDeployment(value: unknown): DokployDeployment {
	if (!isRecord(value)) {
		throw new HttpError('Dokploy returned a deployment that is not an object', 200);
	}
	const deploymentId = optionalString(value, 'deploymentId');
	const status = optionalString(value, 'status');
	if (deploymentId === null || status === null) {
		throw new HttpError('Dokploy returned a deployment without deploymentId or status', 200);
	}
	return {
		deploymentId,
		title: optionalString(value, 'title'),
		description: optionalString(value, 'description'),
		status,
		errorMessage: optionalString(value, 'errorMessage'),
		createdAt: optionalString(value, 'createdAt'),
	};
}

export class DokployClient implements DokployApi {
	readonly #baseUrl: URL;
	readonly #apiKey: string;
	readonly #fetch: Fetch;

	constructor(baseUrl: URL, apiKey: string, fetch: Fetch) {
		this.#baseUrl = new URL(baseUrl.href.endsWith('/') ? baseUrl.href : `${baseUrl.href}/`);
		this.#apiKey = apiKey;
		this.#fetch = fetch;
	}

	#headers(): Record<string, string> {
		return {
			accept: 'application/json',
			'content-type': 'application/json',
			'x-api-key': this.#apiKey,
		};
	}

	async version(): Promise<string> {
		const body = await requestJson(
			this.#fetch,
			'Dokploy settings.getDokployVersion',
			new URL('api/settings.getDokployVersion', this.#baseUrl),
			{ method: 'GET', headers: this.#headers() },
		);
		if (typeof body !== 'string') {
			throw new HttpError('Dokploy settings.getDokployVersion did not return a version', 200);
		}
		return body;
	}

	async deploy(applicationId: string, title: string, description: string): Promise<void> {
		await requestJson(
			this.#fetch,
			'Dokploy application.deploy',
			new URL('api/application.deploy', this.#baseUrl),
			{
				method: 'POST',
				headers: this.#headers(),
				body: JSON.stringify({ applicationId, title, description }),
			},
		);
	}

	async deployments(applicationId: string): Promise<DokployDeployment[]> {
		const url = new URL('api/deployment.all', this.#baseUrl);
		url.searchParams.set('applicationId', applicationId);
		const body = await requestJson(this.#fetch, 'Dokploy deployment.all', url, {
			method: 'GET',
			headers: this.#headers(),
		});
		if (!Array.isArray(body)) {
			throw new HttpError('Dokploy deployment.all did not return a list', 200);
		}
		return body.map(parseDeployment);
	}
}
