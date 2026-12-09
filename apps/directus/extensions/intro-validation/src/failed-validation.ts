/**
 * The error Directus raises when a field breaks its validation rule
 * (`FAILED_VALIDATION`, status 400). The Studio lists the field named in the
 * extensions, with its `validation_message`, in the notice above the form,
 * and the API answers with the extensions so that a client can find the
 * faulty value.
 *
 * Directus recognises its errors by the name `DirectusError`, a `code`, a
 * `status` and `extensions`, which is how `createError` of `@directus/errors`
 * builds them.
 */

/** Directus validation types used here, which the Studio translates in its tooltip. */
export type ValidationType = 'nempty' | 'required' | 'regex' | 'gte' | 'lte';

export interface FailedValidationExtensions {
	readonly field: string;
	/** Position inside the field value: item index, then sub-field. */
	readonly path: readonly (number | string)[];
	readonly type: ValidationType;
	/** The bound, for `gte` and `lte`. */
	readonly valid?: number;
}

const EXPECTATIONS: Readonly<Record<ValidationType, (valid: number | undefined) => string>> = {
	nempty: () => "Value can't be empty.",
	required: () => 'Value is required.',
	regex: () => "Value doesn't have the correct format.",
	gte: (valid) => `Value has to be greater than or equal to "${String(valid)}".`,
	lte: (valid) => `Value has to be less than or equal to "${String(valid)}".`,
};

/** Message in the form Directus gives its own validation errors. */
export function failedValidationMessage(extensions: FailedValidationExtensions): string {
	const at = extensions.path.length > 0 ? ` at "${extensions.path.join('.')}"` : '';
	return `Validation failed for field "${extensions.field}"${at}. ${EXPECTATIONS[extensions.type](extensions.valid)}`;
}

export class FailedValidationError extends Error {
	override readonly name = 'DirectusError';
	readonly code = 'FAILED_VALIDATION';
	readonly status = 400;
	readonly extensions: FailedValidationExtensions;

	constructor(extensions: FailedValidationExtensions) {
		super(failedValidationMessage(extensions));
		this.extensions = extensions;
	}
}
