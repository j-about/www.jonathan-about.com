/**
 * Rules of the two repeaters of `intro_settings`: the boot messages and the
 * phase 6 cuts. Directus field validation cannot reach the items of a JSON
 * list, so the Directus hook `intro-validation` applies these rules when an
 * item is saved, and the Studio inputs carry the same bounds.
 *
 * The rules cover each repeater on its own. Rules across fields (an offset
 * within its phase, for example) are checked by `computeIntroTimeline`.
 */

import { countCharacters } from './timeline.ts';

/** Inclusive bounds of an integer. */
export interface IntegerRange {
	readonly min: number;
	readonly max: number;
}

export const BOOT_MESSAGE_LIMITS = {
	/** Characters of a message, as `countCharacters` counts them. */
	textMaxCharacters: 60,
	charIntervalMs: { min: 0, max: 1000 },
	holdMs: { min: 0, max: 60_000 },
} as const satisfies {
	readonly textMaxCharacters: number;
	readonly charIntervalMs: IntegerRange;
	readonly holdMs: IntegerRange;
};

export const PHASE6_CUT_LIMITS = {
	offsetMs: { min: 0, max: 120_000 },
} as const satisfies { readonly offsetMs: IntegerRange };

/**
 * How a value breaks a rule: `empty` for a list without items, `missing` for
 * an absent or empty sub-field, `format` for a value of the wrong kind,
 * `below` and `above` for a value outside its bounds (`limit` is the bound).
 */
export type RepeaterRule = 'empty' | 'missing' | 'format' | 'below' | 'above';

export interface RepeaterProblem {
	/** Position of the faulty value: the item index, then the sub-field. Empty for the list itself. */
	readonly path: readonly (number | string)[];
	readonly rule: RepeaterRule;
	readonly limit?: number;
}

type Item = Readonly<Record<string, unknown>>;

function isItem(value: unknown): value is Item {
	return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function integerProblem(
	value: unknown,
	range: IntegerRange,
	path: readonly (number | string)[],
): RepeaterProblem | null {
	if (value === undefined || value === null) {
		return { path, rule: 'missing' };
	}
	if (typeof value !== 'number' || !Number.isInteger(value)) {
		return { path, rule: 'format' };
	}
	if (value < range.min) {
		return { path, rule: 'below', limit: range.min };
	}
	if (value > range.max) {
		return { path, rule: 'above', limit: range.max };
	}
	return null;
}

function textProblem(value: unknown, path: readonly (number | string)[]): RepeaterProblem | null {
	if (value === undefined || value === null || value === '') {
		return { path, rule: 'missing' };
	}
	if (typeof value !== 'string') {
		return { path, rule: 'format' };
	}
	if (countCharacters(value) > BOOT_MESSAGE_LIMITS.textMaxCharacters) {
		return { path, rule: 'above', limit: BOOT_MESSAGE_LIMITS.textMaxCharacters };
	}
	return null;
}

function present(problems: readonly (RepeaterProblem | null)[]): RepeaterProblem[] {
	return problems.filter((problem): problem is RepeaterProblem => problem !== null);
}

/** Problems of a `boot_messages` value: at least one message, each within its bounds. */
export function bootMessagesProblems(value: unknown): RepeaterProblem[] {
	if (!Array.isArray(value)) {
		return [{ path: [], rule: 'format' }];
	}
	if (value.length === 0) {
		return [{ path: [], rule: 'empty' }];
	}
	return value.flatMap((message: unknown, index) => {
		if (!isItem(message)) {
			return [{ path: [index], rule: 'format' } satisfies RepeaterProblem];
		}
		return present([
			textProblem(message.text, [index, 'text']),
			integerProblem(message.char_interval_ms, BOOT_MESSAGE_LIMITS.charIntervalMs, [
				index,
				'char_interval_ms',
			]),
			integerProblem(message.hold_ms, BOOT_MESSAGE_LIMITS.holdMs, [index, 'hold_ms']),
		]);
	});
}

/** Problems of a `phase6_cuts` value: each offset within its bounds, in increasing order. */
export function phase6CutsProblems(value: unknown): RepeaterProblem[] {
	if (!Array.isArray(value)) {
		return [{ path: [], rule: 'format' }];
	}
	const problems: RepeaterProblem[] = [];
	let previous: number | null = null;
	value.forEach((cut: unknown, index) => {
		if (!isItem(cut)) {
			problems.push({ path: [index], rule: 'format' });
			return;
		}
		const path = [index, 'offset_ms'];
		const problem = integerProblem(cut.offset_ms, PHASE6_CUT_LIMITS.offsetMs, path);
		if (problem !== null) {
			problems.push(problem);
			return;
		}
		const offset = Number(cut.offset_ms);
		if (previous !== null && offset < previous) {
			problems.push({ path, rule: 'below', limit: previous });
		}
		previous = offset;
	});
	return problems;
}
