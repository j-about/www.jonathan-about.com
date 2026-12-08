/**
 * GitHub deployments of the repository, through the REST API with the
 * workflow's token (`deployments: write`). Each application has its own
 * environment; its last successful deployment is the newest deployment whose
 * latest status is `success`.
 */

import { type Fetch, HttpError, isRecord, optionalString, requestJson } from './http.ts';

export type DeploymentState = 'in_progress' | 'success' | 'failure' | 'error';

export interface GitHubApi {
	lastSuccessfulSha(environment: string): Promise<string | null>;
	createDeployment(sha: string, environment: string, description: string): Promise<number>;
	setStatus(deploymentId: number, status: DeploymentStatus): Promise<void>;
}

export interface DeploymentStatus {
	readonly state: DeploymentState;
	readonly description: string;
	readonly logUrl: string;
	readonly environmentUrl: string;
}

const API_VERSION = '2026-03-10';
const STATUS_DESCRIPTION_MAX_LENGTH = 140;

function deploymentIdOf(value: unknown): number {
	if (isRecord(value) && typeof value.id === 'number' && Number.isSafeInteger(value.id)) {
		return value.id;
	}
	throw new HttpError('GitHub returned a deployment without a numeric id', 201);
}

export class GitHubClient implements GitHubApi {
	readonly #apiUrl: URL;
	readonly #repository: string;
	readonly #token: string;
	readonly #fetch: Fetch;

	constructor(apiUrl: URL, repository: string, token: string, fetch: Fetch) {
		this.#apiUrl = new URL(apiUrl.href.endsWith('/') ? apiUrl.href : `${apiUrl.href}/`);
		this.#repository = repository;
		this.#token = token;
		this.#fetch = fetch;
	}

	#url(path: string): URL {
		return new URL(`repos/${this.#repository}/${path}`, this.#apiUrl);
	}

	#headers(): Record<string, string> {
		return {
			accept: 'application/vnd.github+json',
			authorization: `Bearer ${this.#token}`,
			'content-type': 'application/json',
			'x-github-api-version': API_VERSION,
		};
	}

	async lastSuccessfulSha(environment: string): Promise<string | null> {
		const url = this.#url('deployments');
		url.searchParams.set('environment', environment);
		url.searchParams.set('per_page', '100');
		const deployments = await requestJson(this.#fetch, 'GitHub list deployments', url, {
			method: 'GET',
			headers: this.#headers(),
		});
		if (!Array.isArray(deployments)) {
			throw new HttpError('GitHub list deployments did not return a list', 200);
		}
		for (const deployment of deployments) {
			if (!isRecord(deployment)) {
				continue;
			}
			const id = deploymentIdOf(deployment);
			const sha = optionalString(deployment, 'sha');
			const statusesUrl = this.#url(`deployments/${String(id)}/statuses`);
			statusesUrl.searchParams.set('per_page', '1');
			const statuses = await requestJson(
				this.#fetch,
				'GitHub list deployment statuses',
				statusesUrl,
				{ method: 'GET', headers: this.#headers() },
			);
			const latest = Array.isArray(statuses) ? statuses[0] : undefined;
			if (sha !== null && isRecord(latest) && latest.state === 'success') {
				return sha;
			}
		}
		return null;
	}

	async createDeployment(sha: string, environment: string, description: string): Promise<number> {
		const body = await requestJson(
			this.#fetch,
			'GitHub create deployment',
			this.#url('deployments'),
			{
				method: 'POST',
				headers: this.#headers(),
				body: JSON.stringify({
					ref: sha,
					environment,
					description,
					auto_merge: false,
					required_contexts: [],
					production_environment: true,
					transient_environment: false,
				}),
			},
		);
		return deploymentIdOf(body);
	}

	async setStatus(deploymentId: number, status: DeploymentStatus): Promise<void> {
		await requestJson(
			this.#fetch,
			'GitHub create deployment status',
			this.#url(`deployments/${String(deploymentId)}/statuses`),
			{
				method: 'POST',
				headers: this.#headers(),
				body: JSON.stringify({
					state: status.state,
					description: status.description.slice(0, STATUS_DESCRIPTION_MAX_LENGTH),
					log_url: status.logUrl,
					environment_url: status.environmentUrl,
				}),
			},
		);
	}
}
