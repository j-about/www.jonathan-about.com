/** Reason why the intro content cannot be played. */
export type IntroContentErrorCode =
	| 'invalid-timing'
	| 'empty-title'
	| 'no-digit'
	| 'dive-digit-out-of-range'
	| 'invalid-seed';

/**
 * Thrown by `startIntro` when the content resolved by the website cannot
 * produce a coherent sequence. The website then shows the page without the
 * intro.
 */
export class IntroContentError extends Error {
	override readonly name = 'IntroContentError';
	readonly code: IntroContentErrorCode;

	constructor(code: IntroContentErrorCode, message: string, options?: ErrorOptions) {
		super(message, options);
		this.code = code;
	}
}
