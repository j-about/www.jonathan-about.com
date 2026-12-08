/**
 * Suggestions of the "command not found" page: the commands closest to what
 * was typed, by edit distance.
 */

export interface CommandSuggestion {
	/** Command as typed at the prompt, for example `cd skills`. */
	readonly command: string;
	/** Path the command opens. */
	readonly path: string;
}

/** Levenshtein distance between two strings (insertions, deletions, substitutions). */
export function editDistance(left: string, right: string): number {
	if (left === right) {
		return 0;
	}
	let previous = Array.from({ length: right.length + 1 }, (_, index) => index);
	for (let row = 1; row <= left.length; row += 1) {
		const current = [row];
		for (let column = 1; column <= right.length; column += 1) {
			const substitution = left[row - 1] === right[column - 1] ? 0 : 1;
			current.push(
				Math.min(
					(previous[column] ?? 0) + 1,
					(current[column - 1] ?? 0) + 1,
					(previous[column - 1] ?? 0) + substitution,
				),
			);
		}
		previous = current;
	}
	return previous[right.length] ?? 0;
}

/** Number of suggestions shown at most. */
export const MAX_SUGGESTIONS = 3;

/**
 * Candidates whose name is close to `typed`: within a third of the longer
 * length, or containing it (or contained in it). The typed text is compared
 * with each candidate's name and with its full command, and its last word
 * (after a space or a slash) with the name, so `skils`, `cd skils` and
 * `projects/alpah` find their command. With no close candidate, `fallback` is
 * returned.
 */
export function suggestCommands(
	typed: string,
	candidates: readonly (CommandSuggestion & { readonly name: string })[],
	fallback: readonly CommandSuggestion[],
): CommandSuggestion[] {
	const input = typed.trim().toLowerCase();
	if (input === '') {
		return [...fallback];
	}
	const words = input.split(/[\s/]+/).filter((word) => word !== '');
	const lastWord = words.at(-1) ?? input;
	const scored = candidates.flatMap((candidate) => {
		const name = candidate.name.toLowerCase();
		const distance = Math.min(
			editDistance(input, name),
			editDistance(lastWord, name),
			editDistance(input, candidate.command.toLowerCase()),
		);
		const threshold = Math.max(1, Math.floor(Math.max(name.length, lastWord.length) / 3));
		const related = name.includes(lastWord) || lastWord.includes(name);
		return distance <= threshold || related ? [{ candidate, distance }] : [];
	});
	if (scored.length === 0) {
		return [...fallback];
	}
	return scored
		.sort((left, right) => left.distance - right.distance)
		.slice(0, MAX_SUGGESTIONS)
		.map(({ candidate }) => ({ command: candidate.command, path: candidate.path }));
}
