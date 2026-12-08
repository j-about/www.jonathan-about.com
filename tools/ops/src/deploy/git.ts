/** Read-only questions about the repository history, answered by the git CLI. */

import { spawnSync } from 'node:child_process';

export interface GitHistory {
	/** Whether the commit is present in the local clone. */
	hasCommit(sha: string): boolean;
	/** Whether `ancestor` is reachable from `descendant` (a commit is its own ancestor). */
	isAncestor(ancestor: string, descendant: string): boolean;
	/** Whether any of the paths differs between the two commits. */
	changed(from: string, to: string, paths: readonly string[]): boolean;
}

export class GitError extends Error {
	override readonly name = 'GitError';
}

const COMMIT = /^[0-9a-f]{40}$|^[0-9a-f]{64}$/;

function assertCommit(sha: string): void {
	if (!COMMIT.test(sha)) {
		throw new GitError(`Not a full commit hash: ${sha}`);
	}
}

export class GitCli implements GitHistory {
	readonly #cwd: string;

	constructor(cwd: string) {
		this.#cwd = cwd;
	}

	#status(args: readonly string[]): number {
		const result = spawnSync('git', args, { cwd: this.#cwd, encoding: 'utf8' });
		if (result.error !== undefined) {
			throw new GitError(`git ${args[0] ?? ''} could not run`, { cause: result.error });
		}
		if (result.status === null) {
			throw new GitError(`git ${args[0] ?? ''} was stopped by a signal`);
		}
		return result.status;
	}

	#expect(args: readonly string[], allowed: readonly number[]): number {
		const status = this.#status(args);
		if (!allowed.includes(status)) {
			throw new GitError(`git ${args.join(' ')} exited with status ${String(status)}`);
		}
		return status;
	}

	hasCommit(sha: string): boolean {
		assertCommit(sha);
		return this.#expect(['cat-file', '-e', `${sha}^{commit}`], [0, 1, 128]) === 0;
	}

	isAncestor(ancestor: string, descendant: string): boolean {
		assertCommit(ancestor);
		assertCommit(descendant);
		return this.#expect(['merge-base', '--is-ancestor', ancestor, descendant], [0, 1]) === 0;
	}

	changed(from: string, to: string, paths: readonly string[]): boolean {
		assertCommit(from);
		assertCommit(to);
		return this.#expect(['diff', '--quiet', from, to, '--', ...paths], [0, 1]) === 1;
	}
}
