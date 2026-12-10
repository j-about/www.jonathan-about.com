/**
 * Deploys, in order, each application whose Docker build inputs changed since
 * its last successful deployment. Before the first of them, it reads the
 * Dokploy version and deploys nothing when Dokploy is older than the release
 * `dokploy-version.ts` requires. For each application, a GitHub deployment
 * records the attempt; Dokploy builds the image, updates the Swarm service
 * and waits for Swarm to finish the update; CI polls Dokploy until it reports
 * the deployment as done, failed or cancelled, or until the application's
 * timeout. Once an application fails, the following ones are not deployed.
 */

import { APPLICATIONS, type Application, POLL_INTERVAL_MS } from './applications.ts';
import type { DeployConfig } from './config.ts';
import type { DokployApi } from './dokploy.ts';
import { dokployVersionProblem } from './dokploy-version.ts';
import type { GitHistory } from './git.ts';
import type { DeploymentStatus, GitHubApi } from './github.ts';
import { HttpError } from './http.ts';

export interface Reporter {
	info(message: string): void;
	warning(message: string): void;
	error(message: string): void;
}

export interface DeployDependencies {
	readonly github: GitHubApi;
	readonly dokploy: DokployApi;
	readonly git: GitHistory;
	readonly sleep: (milliseconds: number) => Promise<void>;
	readonly now: () => number;
	readonly reporter: Reporter;
	readonly applications?: readonly Application[];
	readonly pollIntervalMs?: number;
}

export type Plan =
	| { readonly action: 'deploy'; readonly reason: string }
	| { readonly action: 'skip'; readonly reason: string };

export type Outcome =
	| { readonly service: string; readonly result: 'deployed'; readonly detail: string }
	| { readonly service: string; readonly result: 'skipped'; readonly detail: string }
	| { readonly service: string; readonly result: 'failed'; readonly detail: string }
	| { readonly service: string; readonly result: 'not attempted'; readonly detail: string };

const FINISHED_WITH_FAILURE = new Set(['error', 'cancelled']);

/** Decides whether the commit must be deployed, from the last successfully deployed commit. */
export function planDeployment(
	application: Application,
	lastSuccessfulSha: string | null,
	sha: string,
	git: GitHistory,
): Plan {
	if (lastSuccessfulSha === null) {
		return { action: 'deploy', reason: 'no successful deployment recorded' };
	}
	if (lastSuccessfulSha === sha) {
		return { action: 'skip', reason: 'this commit is already deployed' };
	}
	if (!git.hasCommit(lastSuccessfulSha)) {
		return {
			action: 'deploy',
			reason: `the last deployed commit ${lastSuccessfulSha} is not in the history`,
		};
	}
	if (git.isAncestor(sha, lastSuccessfulSha)) {
		return {
			action: 'skip',
			reason: `a newer commit, ${lastSuccessfulSha}, is already deployed`,
		};
	}
	if (git.changed(lastSuccessfulSha, sha, application.buildInputs)) {
		return { action: 'deploy', reason: `build inputs changed since ${lastSuccessfulSha}` };
	}
	return { action: 'skip', reason: `build inputs unchanged since ${lastSuccessfulSha}` };
}

type WaitResult =
	| { readonly kind: 'done'; readonly deploymentId: string }
	| { readonly kind: 'failed'; readonly deploymentId: string; readonly status: string }
	| { readonly kind: 'timeout'; readonly lastStatus: string | null };

async function waitForDokploy(
	dependencies: DeployDependencies,
	applicationId: string,
	marker: string,
	timeoutMs: number,
): Promise<WaitResult> {
	const { dokploy, now, sleep, reporter } = dependencies;
	const pollIntervalMs = dependencies.pollIntervalMs ?? POLL_INTERVAL_MS;
	const deadline = now() + timeoutMs;
	let lastStatus: string | null = null;
	for (;;) {
		try {
			const deployment = (await dokploy.deployments(applicationId)).find(
				(candidate) => candidate.description === marker,
			);
			if (deployment !== undefined) {
				if (deployment.status !== lastStatus) {
					reporter.info(`Dokploy deployment ${deployment.deploymentId}: ${deployment.status}`);
					lastStatus = deployment.status;
				}
				if (deployment.status === 'done') {
					return { kind: 'done', deploymentId: deployment.deploymentId };
				}
				if (FINISHED_WITH_FAILURE.has(deployment.status)) {
					return {
						kind: 'failed',
						deploymentId: deployment.deploymentId,
						status: deployment.status,
					};
				}
			}
		} catch (error) {
			if (!(error instanceof HttpError && error.transient)) {
				throw error;
			}
			reporter.warning(`${error.message}; retrying`);
		}
		if (now() >= deadline) {
			return { kind: 'timeout', lastStatus };
		}
		await sleep(pollIntervalMs);
	}
}

/** Why CI must not deploy with this Dokploy, or null when it may. */
async function checkDokployVersion(dependencies: DeployDependencies): Promise<string | null> {
	let version: string;
	try {
		version = await dependencies.dokploy.version();
	} catch (error) {
		const message = error instanceof Error ? error.message : String(error);
		return `Could not read the Dokploy version: ${message}`;
	}
	const problem = dokployVersionProblem(version);
	if (problem === null) {
		dependencies.reporter.info(`Dokploy ${version.replace(/^v/, '')}`);
	}
	return problem;
}

async function setStatusSafely(
	dependencies: DeployDependencies,
	deploymentId: number,
	status: DeploymentStatus,
): Promise<void> {
	try {
		await dependencies.github.setStatus(deploymentId, status);
	} catch (error) {
		const message = error instanceof Error ? error.message : String(error);
		dependencies.reporter.warning(`Could not record the deployment status: ${message}`);
	}
}

async function deployApplication(
	config: DeployConfig,
	dependencies: DeployDependencies,
	application: Application,
): Promise<Outcome> {
	const { github, dokploy, reporter } = dependencies;
	const shortSha = config.sha.slice(0, 12);
	const applicationId = config.applicationIds[application.service];
	const githubDeploymentId = await github.createDeployment(
		config.sha,
		application.environment,
		`Deploy ${shortSha} with Dokploy`,
	);
	const status = (state: DeploymentStatus['state'], description: string): DeploymentStatus => ({
		state,
		description,
		logUrl: config.runUrl,
		environmentUrl: application.environmentUrl,
	});
	await github.setStatus(githubDeploymentId, status('in_progress', 'Dokploy deployment requested'));

	try {
		await dokploy.deploy(applicationId, `GitHub Actions ${shortSha}`, config.runMarker);
		reporter.info(`${application.service}: Dokploy deployment requested`);
		const result = await waitForDokploy(
			dependencies,
			applicationId,
			config.runMarker,
			application.timeoutMs,
		);
		switch (result.kind) {
			case 'done':
				await setStatusSafely(
					dependencies,
					githubDeploymentId,
					status('success', `Dokploy deployment ${result.deploymentId} is done`),
				);
				return {
					service: application.service,
					result: 'deployed',
					detail: `Dokploy deployment ${result.deploymentId}`,
				};
			case 'failed': {
				const detail = `Dokploy deployment ${result.deploymentId} ended with status ${result.status}; its log is in Dokploy`;
				await setStatusSafely(dependencies, githubDeploymentId, status('failure', detail));
				return { service: application.service, result: 'failed', detail };
			}
			case 'timeout': {
				const minutes = String(application.timeoutMs / 60_000);
				const detail = `Dokploy reported no result within ${minutes} minutes (last status: ${result.lastStatus ?? 'none'})`;
				await setStatusSafely(dependencies, githubDeploymentId, status('error', detail));
				return { service: application.service, result: 'failed', detail };
			}
		}
	} catch (error) {
		const detail = error instanceof Error ? error.message : String(error);
		await setStatusSafely(dependencies, githubDeploymentId, status('error', detail));
		return { service: application.service, result: 'failed', detail };
	}
}

export async function deployChangedApplications(
	config: DeployConfig,
	dependencies: DeployDependencies,
): Promise<Outcome[]> {
	const outcomes: Outcome[] = [];
	let failure: string | null = null;
	let versionChecked = false;
	for (const application of dependencies.applications ?? APPLICATIONS) {
		if (failure !== null) {
			outcomes.push({
				service: application.service,
				result: 'not attempted',
				detail: `${failure} failed`,
			});
			continue;
		}
		const last = await dependencies.github.lastSuccessfulSha(application.environment);
		const plan = planDeployment(application, last, config.sha, dependencies.git);
		dependencies.reporter.info(`${application.service}: ${plan.action} (${plan.reason})`);
		if (plan.action === 'skip') {
			outcomes.push({ service: application.service, result: 'skipped', detail: plan.reason });
			continue;
		}
		const versionProblem = versionChecked ? null : await checkDokployVersion(dependencies);
		versionChecked = true;
		const outcome: Outcome =
			versionProblem === null
				? await deployApplication(config, dependencies, application)
				: { service: application.service, result: 'failed', detail: versionProblem };
		outcomes.push(outcome);
		if (outcome.result === 'failed') {
			dependencies.reporter.error(`${application.service}: ${outcome.detail}`);
			failure = application.service;
		}
	}
	return outcomes;
}
