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
	showTitle: boolean;
	/** Number of messages shown (the first ones). */
	messagesShown: number;
	done: boolean;
}

/** Time at which message `index` of `count` appears. */
export function reducedMessageTime(index: number, count: number): number {
	const span = REDUCED_MOTION_DURATION_MS - REDUCED_MOTION_TITLE_MS;
	return REDUCED_MOTION_TITLE_MS + (index * span) / (count + 0.5);
}

export function createReducedMotionState(): ReducedMotionState {
	return { showTitle: true, messagesShown: 0, done: false };
}

/** Writes the state of the still version at `timeMs` into `out`. */
export function writeReducedMotionState(
	messageCount: number,
	timeMs: number,
	out: ReducedMotionState,
): void {
	if (timeMs >= REDUCED_MOTION_DURATION_MS) {
		out.showTitle = false;
		out.messagesShown = messageCount;
		out.done = true;
		return;
	}
	out.done = false;
	if (timeMs < REDUCED_MOTION_TITLE_MS || messageCount === 0) {
		out.showTitle = true;
		out.messagesShown = 0;
		return;
	}
	let shown = 0;
	while (shown < messageCount && reducedMessageTime(shown, messageCount) <= timeMs) {
		shown += 1;
	}
	out.showTitle = false;
	out.messagesShown = shown;
}

export function reducedMotionStateAt(messageCount: number, timeMs: number): ReducedMotionState {
	const state = createReducedMotionState();
	writeReducedMotionState(messageCount, timeMs, state);
	return state;
}
