/**
 * Suggestions of the "command not found" answers: the commands closest to
 * what was typed, by edit distance.
 */

export interface CommandSuggestion {
	/** Command as typed at the prompt, for example `cd skills`. */
	readonly command: string;
	/** Path the command opens. */
	readonly path: string;
}

/** A command that can be suggested: its name and the command as typed. */
export interface SuggestionCandidate {
	/** Word compared with what was typed, for example `skills` or `suretbon`. */
	readonly name: string;
	/** Command as typed at the prompt, for example `cd skills`. */
	readonly command: string;
}

/**
 * Edit distance between two strings: insertions, deletions, substitutions
 * and transpositions of adjacent characters (optimal string alignment), so
 * `hepl` is one edit away from `help`.
 */
export function editDistance(left: string, right: string): number {
	if (left === right) {
		return 0;
	}
	const rows: number[][] = [Array.from({ length: right.length + 1 }, (_, index) => index)];
	for (let row = 1; row <= left.length; row += 1) {
		const previous = rows[row - 1] ?? [];
		const current = [row];
		for (let column = 1; column <= right.length; column += 1) {
			const substitution = left[row - 1] === right[column - 1] ? 0 : 1;
			let distance = Math.min(
				(previous[column] ?? 0) + 1,
				(current[column - 1] ?? 0) + 1,
				(previous[column - 1] ?? 0) + substitution,
			);
			if (
				row > 1 &&
				column > 1 &&
				left[row - 1] === right[column - 2] &&
				left[row - 2] === right[column - 1]
			) {
				distance = Math.min(distance, (rows[row - 2]?.[column - 2] ?? 0) + 1);
			}
			current.push(distance);
		}
		rows.push(current);
	}
	return rows[left.length]?.[right.length] ?? 0;
}

/** Number of suggestions shown at most. */
export const MAX_SUGGESTIONS = 3;

/**
 * Candidates whose name is close to `typed`, closest first and at most
 * `MAX_SUGGESTIONS`: within a third of the longer length, or containing it
 * (or contained in it). The typed text is compared with each candidate's
 * name and with its full command, and its first and last words (split on
 * spaces and slashes) with the name, so `skils`, `cd skils`,
 * `projects/alpah` and `ls -la` find their command.
 */
export function closestCandidates<Candidate extends SuggestionCandidate>(
	typed: string,
	candidates: readonly Candidate[],
): Candidate[] {
	const input = typed.trim().toLowerCase();
	if (input === '') {
		return [];
	}
	const words = input.split(/[\s/]+/).filter((word) => word !== '');
	const firstWord = words[0] ?? input;
	const lastWord = words.at(-1) ?? input;
	const scored = candidates.flatMap((candidate) => {
		const name = candidate.name.toLowerCase();
		const threshold = (word: string): number =>
			Math.max(1, Math.floor(Math.max(name.length, word.length) / 3));
		const distance = Math.min(
			editDistance(input, name),
			editDistance(lastWord, name),
			editDistance(input, candidate.command.toLowerCase()),
		);
		const firstWordDistance = editDistance(firstWord, name);
		const related = name.includes(lastWord) || lastWord.includes(name);
		if (distance <= threshold(lastWord) || related) {
			return [{ candidate, distance }];
		}
		return firstWordDistance <= threshold(firstWord)
			? [{ candidate, distance: firstWordDistance }]
			: [];
	});
	return scored
		.sort((left, right) => left.distance - right.distance)
		.slice(0, MAX_SUGGESTIONS)
		.map(({ candidate }) => candidate);
}

/**
 * Suggestions of the 404 page: the closest candidates (see
 * `closestCandidates`), or `fallback` when none is close.
 */
export function suggestCommands(
	typed: string,
	candidates: readonly (CommandSuggestion & SuggestionCandidate)[],
	fallback: readonly CommandSuggestion[],
): CommandSuggestion[] {
	const closest = closestCandidates(typed, candidates);
	if (closest.length === 0) {
		return [...fallback];
	}
	return closest.map(({ command, path }) => ({ command, path }));
}
