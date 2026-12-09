/**
 * Check of an `intro_settings` create or update payload: the repeaters it
 * carries must follow the rules of `@jonathan-about/shared/intro`. A field
 * the payload leaves out keeps its stored value and is not checked; a null
 * value is left to the `required` rule of the field.
 */

import {
	bootMessagesProblems,
	phase6CutsProblems,
	type RepeaterProblem,
	type RepeaterRule,
} from '@jonathan-about/shared/intro';
import type { FailedValidationExtensions, ValidationType } from './failed-validation.ts';

/** Repeater fields of `intro_settings` and the check of each. */
const REPEATERS: Readonly<Record<string, (value: unknown) => RepeaterProblem[]>> = {
	boot_messages: bootMessagesProblems,
	phase6_cuts: phase6CutsProblems,
};

const TYPES: Readonly<Record<RepeaterRule, ValidationType>> = {
	empty: 'nempty',
	missing: 'required',
	format: 'regex',
	below: 'gte',
	above: 'lte',
};

/**
 * Directus accepts a JSON field as a JSON string too (`cast-json`), and
 * parses it after the filter hooks; the check reads it the same way.
 */
function parsed(value: unknown): unknown {
	if (typeof value !== 'string') {
		return value;
	}
	try {
		return JSON.parse(value);
	} catch {
		return value;
	}
}

function toExtensions(field: string, problem: RepeaterProblem): FailedValidationExtensions {
	const type = TYPES[problem.rule];
	return problem.limit === undefined
		? { field, path: problem.path, type }
		: { field, path: problem.path, type, valid: problem.limit };
}

/** One failure per repeater of the payload that breaks a rule: its first problem. */
export function introSettingsFailures(payload: unknown): FailedValidationExtensions[] {
	if (typeof payload !== 'object' || payload === null) {
		return [];
	}
	return Object.entries(REPEATERS).flatMap(([field, problems]) => {
		if (!Object.hasOwn(payload, field)) {
			return [];
		}
		const value = parsed(Reflect.get(payload, field));
		if (value === null || value === undefined) {
			return [];
		}
		const [first] = problems(value);
		return first === undefined ? [] : [toExtensions(field, first)];
	});
}
