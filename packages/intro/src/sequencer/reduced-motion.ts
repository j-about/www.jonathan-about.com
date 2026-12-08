/**
 * Still version played when the visitor prefers reduced motion: the name,
 * then the boot messages appearing one under the other, without typing,
 * blinking or any other movement, for three seconds in all.
 */

/** Total length of the still version. */
export const REDUCED_MOTION_DURATION_MS = 3000;
/** Time the name is shown before the messages. */
export const REDUCED_MOTION_TITLE_MS = 1200;

export interface ReducedMotionState {
	readonly showTitle: boolean;
	/** Number of messages shown (the first ones). */
	readonly messagesShown: number;
	readonly done: boolean;
}

/** Time at which message `index` of `count` appears. */
export function reducedMessageTime(index: number, count: number): number {
	const span = REDUCED_MOTION_DURATION_MS - REDUCED_MOTION_TITLE_MS;
	return REDUCED_MOTION_TITLE_MS + (index * span) / (count + 0.5);
}

export function reducedMotionStateAt(messageCount: number, timeMs: number): ReducedMotionState {
	if (timeMs >= REDUCED_MOTION_DURATION_MS) {
		return { showTitle: false, messagesShown: messageCount, done: true };
	}
	if (timeMs < REDUCED_MOTION_TITLE_MS || messageCount === 0) {
		return { showTitle: true, messagesShown: 0, done: false };
	}
	let shown = 0;
	while (shown < messageCount && reducedMessageTime(shown, messageCount) <= timeMs) {
		shown += 1;
	}
	return { showTitle: false, messagesShown: shown, done: false };
}
