/**
 * Pure computation of the intro timeline from its stored settings.
 *
 * Every phase has a stored duration except phase 5, whose length is the sum of
 * its boot messages (typing time plus hold time of each message). Cues inside a
 * phase are stored as offsets from the start of that phase; this module turns
 * them into absolute times measured from the visitor's click on "connect".
 */

/** One boot message of phase 5. */
export interface BootMessage {
	readonly text: string;
	/** Average delay between two typed characters, in milliseconds. */
	readonly charIntervalMs: number;
	/** Time the complete message stays on screen before the screen clears, in milliseconds. */
	readonly holdMs: number;
}

/** Durations and cue offsets of the intro, as stored in the `intro_settings` singleton. */
export interface IntroTimingSettings {
	readonly phase1DurationMs: number;
	readonly phase2DurationMs: number;
	readonly phase3DurationMs: number;
	readonly phase4DurationMs: number;
	readonly phase6DurationMs: number;
	readonly phase7DurationMs: number;
	readonly phase8DurationMs: number;
	readonly phase9DurationMs: number;
	readonly phase10DurationMs: number;
	/** Phase 3: offset at which the rain trails have fully faded out. */
	readonly phase3TrailFadeEndMs: number;
	/** Phase 3: offset at which the first title letter starts flickering in. */
	readonly phase3LettersInStartMs: number;
	/** Phase 3: offset at which the last title letter has flickered in. */
	readonly phase3LettersInEndMs: number;
	/** Phase 3: offset at which the letters start dropping out; they are all gone at the end of the phase. */
	readonly phase3LettersOutStartMs: number;
	/** Half period of the block cursor blink (on time, equal to off time). */
	readonly cursorBlinkHalfPeriodMs: number;
	/** Phase 6: offsets of the hard cuts to closer framings, in increasing order. */
	readonly phase6CutOffsetsMs: readonly number[];
	/** Phase 6: offset at which the first digit of the traced number locks. */
	readonly phase6FirstLockMs: number;
	/** Phase 6: offset at which the last digit of the traced number locks. */
	readonly phase6LastLockMs: number;
	/** Phase 8: offset of the tunnel brightness peak. */
	readonly phase8PeakMs: number;
	/** Phase 10: offset at which the terminal starts fading in. */
	readonly phase10TerminalFadeStartMs: number;
	readonly bootMessages: readonly BootMessage[];
}

export type IntroPhaseId = 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9 | 10;

export interface PhaseSpan {
	readonly id: IntroPhaseId;
	readonly startMs: number;
	readonly endMs: number;
}

export interface MessageSpan {
	readonly index: number;
	readonly text: string;
	readonly charIntervalMs: number;
	readonly startMs: number;
	/** Absolute time at which the last character has been typed. */
	readonly typingEndMs: number;
	/** Absolute time at which the screen clears after the hold. */
	readonly endMs: number;
}

/** Absolute times of the cues, measured from the click on "connect". */
export interface IntroCues {
	readonly trailFadeEndMs: number;
	readonly lettersInStartMs: number;
	readonly lettersInEndMs: number;
	readonly lettersOutStartMs: number;
	readonly lettersOutEndMs: number;
	readonly cutsMs: readonly number[];
	readonly firstLockMs: number;
	readonly lastLockMs: number;
	readonly tunnelPeakMs: number;
	readonly terminalFadeStartMs: number;
}

export interface IntroTimeline {
	readonly phases: readonly PhaseSpan[];
	readonly messages: readonly MessageSpan[];
	readonly cues: IntroCues;
	readonly totalMs: number;
}

/** Error raised when stored settings cannot produce a coherent timeline. */
export class IntroTimingError extends Error {
	override readonly name = 'IntroTimingError';
}

const PHASE_IDS: readonly IntroPhaseId[] = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10];

function assertNonNegativeInteger(value: number, label: string): void {
	if (!Number.isInteger(value) || value < 0) {
		throw new IntroTimingError(`${label} must be a non-negative integer, received ${value}.`);
	}
}

function assertOffsetWithin(offset: number, duration: number, label: string): void {
	assertNonNegativeInteger(offset, label);
	if (offset > duration) {
		throw new IntroTimingError(
			`${label} (${offset} ms) exceeds its phase duration (${duration} ms).`,
		);
	}
}

/** Number of user-perceived characters, so that typing time matches what is drawn. */
export function countCharacters(text: string): number {
	return Array.from(text).length;
}

/** Duration of one boot message: typing time plus hold time. */
export function messageDurationMs(message: BootMessage): number {
	return countCharacters(message.text) * message.charIntervalMs + message.holdMs;
}

/** Duration of phase 5, which lasts as long as its messages. */
export function phase5DurationMs(messages: readonly BootMessage[]): number {
	return messages.reduce((total, message) => total + messageDurationMs(message), 0);
}

/**
 * Validates the settings and computes the absolute timeline.
 *
 * @throws {IntroTimingError} when a duration or an offset is invalid.
 */
export function computeIntroTimeline(settings: IntroTimingSettings): IntroTimeline {
	for (const message of settings.bootMessages) {
		assertNonNegativeInteger(message.charIntervalMs, 'Boot message character interval');
		assertNonNegativeInteger(message.holdMs, 'Boot message hold time');
	}

	const durations: Readonly<Record<IntroPhaseId, number>> = {
		1: settings.phase1DurationMs,
		2: settings.phase2DurationMs,
		3: settings.phase3DurationMs,
		4: settings.phase4DurationMs,
		5: phase5DurationMs(settings.bootMessages),
		6: settings.phase6DurationMs,
		7: settings.phase7DurationMs,
		8: settings.phase8DurationMs,
		9: settings.phase9DurationMs,
		10: settings.phase10DurationMs,
	};

	const phases: PhaseSpan[] = [];
	let cursor = 0;
	for (const id of PHASE_IDS) {
		const duration = durations[id];
		assertNonNegativeInteger(duration, `Phase ${id} duration`);
		phases.push({ id, startMs: cursor, endMs: cursor + duration });
		cursor += duration;
	}

	const start = (id: IntroPhaseId): number => {
		const span = phases[id - 1];
		if (span === undefined) {
			throw new IntroTimingError(`Phase ${id} is missing.`);
		}
		return span.startMs;
	};

	assertOffsetWithin(settings.phase3TrailFadeEndMs, durations[3], 'Phase 3 trail fade end');
	assertOffsetWithin(settings.phase3LettersInStartMs, durations[3], 'Phase 3 letters-in start');
	assertOffsetWithin(settings.phase3LettersInEndMs, durations[3], 'Phase 3 letters-in end');
	assertOffsetWithin(settings.phase3LettersOutStartMs, durations[3], 'Phase 3 letters-out start');
	if (settings.phase3LettersInStartMs > settings.phase3LettersInEndMs) {
		throw new IntroTimingError('Phase 3 letters-in start must not be after letters-in end.');
	}
	if (settings.phase3LettersInEndMs > settings.phase3LettersOutStartMs) {
		throw new IntroTimingError('Phase 3 letters-in end must not be after letters-out start.');
	}
	if (
		!Number.isInteger(settings.cursorBlinkHalfPeriodMs) ||
		settings.cursorBlinkHalfPeriodMs <= 0
	) {
		throw new IntroTimingError('Cursor blink half period must be a positive integer.');
	}
	let previousCut = 0;
	for (const cut of settings.phase6CutOffsetsMs) {
		assertOffsetWithin(cut, durations[6], 'Phase 6 cut offset');
		if (cut < previousCut) {
			throw new IntroTimingError('Phase 6 cut offsets must be in increasing order.');
		}
		previousCut = cut;
	}
	assertOffsetWithin(settings.phase6FirstLockMs, durations[6], 'Phase 6 first lock');
	assertOffsetWithin(settings.phase6LastLockMs, durations[6], 'Phase 6 last lock');
	if (settings.phase6FirstLockMs > settings.phase6LastLockMs) {
		throw new IntroTimingError('Phase 6 first lock must not be after the last lock.');
	}
	assertOffsetWithin(settings.phase8PeakMs, durations[8], 'Phase 8 peak');
	assertOffsetWithin(
		settings.phase10TerminalFadeStartMs,
		durations[10],
		'Phase 10 terminal fade start',
	);

	const messages: MessageSpan[] = [];
	let messageStart = start(5);
	settings.bootMessages.forEach((message, index) => {
		const typingEndMs = messageStart + countCharacters(message.text) * message.charIntervalMs;
		const endMs = typingEndMs + message.holdMs;
		messages.push({
			index,
			text: message.text,
			charIntervalMs: message.charIntervalMs,
			startMs: messageStart,
			typingEndMs,
			endMs,
		});
		messageStart = endMs;
	});

	const phase3 = start(3);
	const phase6 = start(6);
	const cues: IntroCues = {
		trailFadeEndMs: phase3 + settings.phase3TrailFadeEndMs,
		lettersInStartMs: phase3 + settings.phase3LettersInStartMs,
		lettersInEndMs: phase3 + settings.phase3LettersInEndMs,
		lettersOutStartMs: phase3 + settings.phase3LettersOutStartMs,
		lettersOutEndMs: phase3 + durations[3],
		cutsMs: settings.phase6CutOffsetsMs.map((offset) => phase6 + offset),
		firstLockMs: phase6 + settings.phase6FirstLockMs,
		lastLockMs: phase6 + settings.phase6LastLockMs,
		tunnelPeakMs: start(8) + settings.phase8PeakMs,
		terminalFadeStartMs: start(10) + settings.phase10TerminalFadeStartMs,
	};

	return { phases, messages, cues, totalMs: cursor };
}

/** Position of an absolute time within the timeline. */
export interface TimelinePosition {
	readonly phase: IntroPhaseId;
	/** Time elapsed since the start of that phase. */
	readonly localMs: number;
	/** Whether the intro has finished. */
	readonly done: boolean;
}

/** Finds the phase that contains `timeMs`; times past the end report the last phase as done. */
export function positionAt(timeline: IntroTimeline, timeMs: number): TimelinePosition {
	const clamped = Math.max(0, timeMs);
	for (const span of timeline.phases) {
		if (clamped < span.endMs) {
			return { phase: span.id, localMs: clamped - span.startMs, done: false };
		}
	}
	const last = timeline.phases.at(-1);
	if (last === undefined) {
		throw new IntroTimingError('The timeline has no phase.');
	}
	return { phase: last.id, localMs: last.endMs - last.startMs, done: true };
}

/** Whether the block cursor is visible at `timeMs` for a blink that starts visible at `blinkStartMs`. */
export function cursorVisibleAt(
	timeMs: number,
	blinkStartMs: number,
	halfPeriodMs: number,
): boolean {
	const elapsed = Math.max(0, timeMs - blinkStartMs);
	return Math.floor(elapsed / halfPeriodMs) % 2 === 0;
}
