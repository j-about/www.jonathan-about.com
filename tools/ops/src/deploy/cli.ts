/**
 * Entry point of the CI deploy job: `node tools/ops/src/deploy/cli.ts`, run
 * from the repository root with the full history checked out.
 *
 * While a Dokploy repository setting is missing, it prints a notice and exits
 * with status 0. Otherwise it exits with status 1 when an application fails
 * to deploy. Messages use the GitHub Actions workflow command syntax, and the
 * outcome table goes to the job summary.
 */

import { appendFile } from 'node:fs/promises';
import { setTimeout as delay } from 'node:timers/promises';
import { readConfig } from './config.ts';
import { DokployClient } from './dokploy.ts';
import { GitCli } from './git.ts';
import { GitHubClient } from './github.ts';
import { deployChangedApplications, type Outcome, type Reporter } from './run.ts';

function escapeCommand(message: string): string {
	return message.replaceAll('%', '%25').replaceAll('\r', '%0D').replaceAll('\n', '%0A');
}

function write(line: string): void {
	process.stdout.write(`${line}\n`);
}

const reporter: Reporter = {
	info: (message) => write(message),
	warning: (message) => write(`::warning::${escapeCommand(message)}`),
	error: (message) => write(`::error::${escapeCommand(message)}`),
};

function summary(outcomes: readonly Outcome[]): string {
	const rows = outcomes.map(
		(outcome) =>
			`| \`${outcome.service}\` | ${outcome.result} | ${outcome.detail.replaceAll('|', '\\|')} |`,
	);
	return [
		'## Deployment',
		'',
		'| Application | Result | Detail |',
		'| --- | --- | --- |',
		...rows,
		'',
	].join('\n');
}

async function main(): Promise<number> {
	const result = readConfig(process.env);
	if (result.kind === 'skip') {
		write(
			`::notice title=Deployment skipped::${escapeCommand(
				`Dokploy is not configured; missing repository settings: ${result.missing.join(', ')}.`,
			)}`,
		);
		return 0;
	}
	const { config } = result;
	const outcomes = await deployChangedApplications(config, {
		github: new GitHubClient(config.githubApiUrl, config.repository, config.token, fetch),
		dokploy: new DokployClient(config.dokployUrl, config.dokployApiKey, fetch),
		git: new GitCli(process.cwd()),
		sleep: (milliseconds) => delay(milliseconds),
		now: () => Date.now(),
		reporter,
	});
	const summaryFile = process.env.GITHUB_STEP_SUMMARY;
	if (summaryFile !== undefined && summaryFile.length > 0) {
		await appendFile(summaryFile, summary(outcomes));
	}
	return outcomes.some((outcome) => outcome.result === 'failed') ? 1 : 0;
}

try {
	process.exitCode = await main();
} catch (error) {
	const message = error instanceof Error ? error.message : String(error);
	reporter.error(`Deployment stopped: ${message}`);
	process.exitCode = 1;
}
