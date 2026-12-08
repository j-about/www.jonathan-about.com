/** Failures the sound engine reports through `onError`; its public methods never throw. */
export type SoundEngineErrorCode =
	/** The Web Audio API is missing from this browser. */
	| 'unsupported'
	/** The audio context could not be created. */
	| 'context-failed'
	/** The audio context refused to resume. */
	| 'resume-failed'
	/** The audio context refused to suspend. */
	| 'suspend-failed'
	/** Building or scheduling a voice failed. */
	| 'playback-failed';

export class SoundEngineError extends Error {
	override readonly name = 'SoundEngineError';
	readonly code: SoundEngineErrorCode;

	constructor(code: SoundEngineErrorCode, message: string, options?: ErrorOptions) {
		super(message, options);
		this.code = code;
	}
}
