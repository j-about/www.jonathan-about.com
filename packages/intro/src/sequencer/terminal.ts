/**
 * Block cursor of phase 4 and boot messages of phase 5.
 *
 * Phase 4 shows the cursor alone at the cursor position, blinking from the
 * start of the phase. In phase 5 each message is typed in small bursts of
 * one to four characters: a burst that ends at character k appears at
 * `start + k × interval` (inner bursts moved by less than half an interval),
 * so the last character appears exactly when the typing time of the
 * timeline ends and the average interval equals the stored one. The cursor
 * stays lit while a message is typed and blinks after its last character
 * during the hold; the screen clears when the next message starts.
 */
import {
	cursorVisibleAt,
	type IntroTimeline,
	type MessageSpan,
} from '@jonathan-about/shared/intro';
import { createRandom, hash32 } from '../random.ts';

export const BURST_MIN_CHARS = 1;
export const BURST_MAX_CHARS = 4;
/** Largest move of an inner burst, as a fraction of the character interval. */
const BURST_JITTER = 0.45;
const SALT_TYPING = 0x74797065;

export interface MessagePlan {
	readonly span: MessageSpan;
	readonly length: number;
	/** Time at which each character appears. */
	readonly revealTimes: Float64Array;
	/** Sizes of the bursts, in typing order. */
	readonly bursts: readonly number[];
}

export interface TerminalPlan {
	readonly phase4StartMs: number;
	readonly phase5StartMs: number;
	readonly phase5EndMs: number;
	readonly blinkHalfPeriodMs: number;
	readonly messages: readonly MessagePlan[];
}

function planMessage(span: MessageSpan, seed: number): MessagePlan {
	const length = Array.from(span.text).length;
	const random = createRandom(hash32(seed, SALT_TYPING, span.index));
	const bursts: number[] = [];
	let remaining = length;
	while (remaining > 0) {
		const size = Math.min(
			remaining,
			BURST_MIN_CHARS + Math.floor(random() * (BURST_MAX_CHARS - BURST_MIN_CHARS + 1)),
		);
		bursts.push(size);
		remaining -= size;
	}
	const revealTimes = new Float64Array(length);
	let typed = 0;
	bursts.forEach((size, index) => {
		const isLast = index === bursts.length - 1;
		const jitter = isLast ? 0 : (random() * 2 - 1) * BURST_JITTER * span.charIntervalMs;
		const time = span.startMs + (typed + size) * span.charIntervalMs + jitter;
		revealTimes.fill(time, typed, typed + size);
		typed += size;
	});
	return { span, length, revealTimes, bursts };
}

export function createTerminalPlan(
	timeline: IntroTimeline,
	blinkHalfPeriodMs: number,
	seed: number,
): TerminalPlan {
	const phase4 = timeline.phases[3];
	const phase5 = timeline.phases[4];
	if (phase4 === undefined || phase5 === undefined) {
		throw new RangeError('The timeline has no phase 4 or phase 5.');
	}
	return {
		phase4StartMs: phase4.startMs,
		phase5StartMs: phase5.startMs,
		phase5EndMs: phase5.endMs,
		blinkHalfPeriodMs,
		messages: timeline.messages.map((span) => planMessage(span, seed)),
	};
}

/** State of the terminal screen; preallocated and reused. */
export interface TerminalState {
	/** Whether phases 4 or 5 are showing. */
	active: boolean;
	/** Index of the message on screen, or -1. */
	message: number;
	/** Characters of that message on screen. */
	typed: number;
	/** Whether the message is being typed (as opposed to held). */
	typing: boolean;
	cursorVisible: boolean;
}

export function createTerminalState(): TerminalState {
	return { active: false, message: -1, typed: 0, typing: false, cursorVisible: false };
}

/** Number of characters of `message` on screen at `timeMs`. */
export function typedCount(message: MessagePlan, timeMs: number): number {
	let low = 0;
	let high = message.length;
	while (low < high) {
		const middle = (low + high) >>> 1;
		if ((message.revealTimes[middle] ?? 0) <= timeMs) {
			low = middle + 1;
		} else {
			high = middle;
		}
	}
	return low;
}

export function writeTerminalState(plan: TerminalPlan, timeMs: number, out: TerminalState): void {
	out.active = timeMs >= plan.phase4StartMs && timeMs < plan.phase5EndMs;
	out.message = -1;
	out.typed = 0;
	out.typing = false;
	out.cursorVisible = false;
	if (!out.active) {
		return;
	}
	if (timeMs < plan.phase5StartMs) {
		out.cursorVisible = cursorVisibleAt(timeMs, plan.phase4StartMs, plan.blinkHalfPeriodMs);
		return;
	}
	for (let index = 0; index < plan.messages.length; index += 1) {
		const message = plan.messages[index];
		if (message === undefined || timeMs >= message.span.endMs) {
			continue;
		}
		out.message = index;
		out.typed = typedCount(message, timeMs);
		out.typing = timeMs < message.span.typingEndMs;
		out.cursorVisible = out.typing
			? true
			: cursorVisibleAt(timeMs, message.span.typingEndMs, plan.blinkHalfPeriodMs);
		return;
	}
}
