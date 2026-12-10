/**
 * Pure computation of the intro timeline from its stored settings.
 *
 * Every phase has a stored duration except phase 5, whose length is the sum of
 * its boot messages (typing time plus hold time of each message). Cues inside a
 * phase are stored as offsets from the start of that phase; this module turns
 * them into absolute times measured from the visitor's click on "connect".
 */

import {
	type IntroOffsetSetting,
	type IntroPhaseId,
	IntroTimingError,
	type IntroTimingValue,
} from './timing-problem.ts';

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

const PHASE_IDS: readonly IntroPhaseId[] = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10];

function assertWholeMilliseconds(
	received: number,
	value: IntroTimingValue,
	minimumMs: 0 | 1,
): void {
	if (!Number.isInteger(received) || received < minimumMs) {
		throw new IntroTimingError({ kind: 'not-whole-milliseconds', value, received, minimumMs });
	}
}

function assertWithinPhase(
	offsetMs: number,
	value: IntroTimingValue,
	phase: IntroPhaseId,
	phaseDurationMs: number,
): void {
	assertWholeMilliseconds(offsetMs, value, 0);
	if (offsetMs > phaseDurationMs) {
		throw new IntroTimingError({
			kind: 'after-phase-end',
			value,
			offsetMs,
			phase,
			phaseDurationMs,
		});
	}
}

function assertOrdered(
	earlier: IntroTimingValue,
	earlierMs: number,
	later: IntroTimingValue,
	laterMs: number,
): void {
	if (earlierMs > laterMs) {
		throw new IntroTimingError({ kind: 'out-of-order', earlier, earlierMs, later, laterMs });
	}
}

function offset(setting: IntroOffsetSetting): IntroTimingValue {
	return { kind: 'offset', setting };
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
	settings.bootMessages.forEach((message, index) => {
		assertWholeMilliseconds(
			message.charIntervalMs,
			{ kind: 'boot-message', index, property: 'charIntervalMs' },
			0,
		);
		assertWholeMilliseconds(message.holdMs, { kind: 'boot-message', index, property: 'holdMs' }, 0);
	});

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
		assertWholeMilliseconds(duration, { kind: 'phase-duration', phase: id }, 0);
		phases.push({ id, startMs: cursor, endMs: cursor + duration });
		cursor += duration;
	}

	const start = (id: IntroPhaseId): number => {
		const span = phases[id - 1];
		if (span === undefined) {
			throw new RangeError(`The timeline has no phase ${id}.`);
		}
		return span.startMs;
	};

	const phase3Offsets = [
		'phase3TrailFadeEndMs',
		'phase3LettersInStartMs',
		'phase3LettersInEndMs',
		'phase3LettersOutStartMs',
	] as const;
	for (const setting of phase3Offsets) {
		assertWithinPhase(settings[setting], offset(setting), 3, durations[3]);
	}
	assertOrdered(
		offset('phase3LettersInStartMs'),
		settings.phase3LettersInStartMs,
		offset('phase3LettersInEndMs'),
		settings.phase3LettersInEndMs,
	);
	assertOrdered(
		offset('phase3LettersInEndMs'),
		settings.phase3LettersInEndMs,
		offset('phase3LettersOutStartMs'),
		settings.phase3LettersOutStartMs,
	);
	assertWholeMilliseconds(
		settings.cursorBlinkHalfPeriodMs,
		{ kind: 'cursor-blink-half-period' },
		1,
	);
	settings.phase6CutOffsetsMs.forEach((cut, index) => {
		assertWithinPhase(cut, { kind: 'phase6-cut', index }, 6, durations[6]);
		const previous = settings.phase6CutOffsetsMs[index - 1];
		if (previous !== undefined) {
			assertOrdered(
				{ kind: 'phase6-cut', index: index - 1 },
				previous,
				{ kind: 'phase6-cut', index },
				cut,
			);
		}
	});
	assertWithinPhase(settings.phase6FirstLockMs, offset('phase6FirstLockMs'), 6, durations[6]);
	assertWithinPhase(settings.phase6LastLockMs, offset('phase6LastLockMs'), 6, durations[6]);
	assertOrdered(
		offset('phase6FirstLockMs'),
		settings.phase6FirstLockMs,
		offset('phase6LastLockMs'),
		settings.phase6LastLockMs,
	);
	assertWithinPhase(settings.phase8PeakMs, offset('phase8PeakMs'), 8, durations[8]);
	assertWithinPhase(
		settings.phase10TerminalFadeStartMs,
		offset('phase10TerminalFadeStartMs'),
		10,
		durations[10],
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
		throw new RangeError('The timeline has no phase.');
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
