/**
 * What the preview shows at each moment of phases 3 to 5, computed from the
 * timeline of `@jonathan-about/shared/intro`.
 *
 * Phase 3: the title letters appear one by one between the letters-in cues
 * and drop out one by one between the letters-out start cue and the end of
 * the phase, each in its own shuffled order, evenly spaced, so that the
 * first letter moves at the first cue and the last one at the last cue.
 * Phase 4: the block cursor blinks from the start of the phase.
 * Phase 5: each boot message is typed one character per interval, so that
 * its last character appears when its typing time ends; the cursor stays lit
 * while it types and blinks during the hold, then the screen clears.
 */
import {
	countCharacters,
	cursorVisibleAt,
	type IntroTimeline,
	type MessageSpan,
	type PhaseSpan,
} from '@jonathan-about/shared/intro';

/** Empty cells between two letters of a word, and between two words, of the title. */
export const TITLE_LETTER_GAP_CELLS = 1;
export const TITLE_WORD_GAP_CELLS = 3;

/** One cell of the title line: a letter, or an empty cell. */
export type TitleCell =
	| { readonly kind: 'letter'; readonly char: string; readonly letterIndex: number }
	| { readonly kind: 'gap' };

/** Cells of the title on one line: letters spaced by empty cells. */
export function titleCells(title: string): TitleCell[] {
	const words = title
		.trim()
		.split(/\s+/u)
		.filter((word) => word !== '');
	const cells: TitleCell[] = [];
	let letterIndex = 0;
	const gaps = (count: number): void => {
		for (let gap = 0; gap < count; gap += 1) {
			cells.push({ kind: 'gap' });
		}
	};
	words.forEach((word, wordIndex) => {
		if (wordIndex > 0) {
			gaps(TITLE_WORD_GAP_CELLS);
		}
		Array.from(word).forEach((char, charIndex) => {
			if (charIndex > 0) {
				gaps(TITLE_LETTER_GAP_CELLS);
			}
			cells.push({ kind: 'letter', char, letterIndex });
			letterIndex += 1;
		});
	});
	return cells;
}

/** Number of letters of the title, spaces excluded. */
export function titleLetterCount(title: string): number {
	return titleCells(title).filter((cell) => cell.kind === 'letter').length;
}

/** Pseudo-random numbers in [0, 1) from a 32-bit seed (mulberry32). */
function randomFrom(seed: number): () => number {
	let state = seed >>> 0;
	return () => {
		state = (state + 0x6d2b79f5) >>> 0;
		let value = state;
		value = Math.imul(value ^ (value >>> 15), value | 1);
		value ^= value + Math.imul(value ^ (value >>> 7), value | 61);
		return ((value ^ (value >>> 14)) >>> 0) / 0x100000000;
	};
}

/** Letter indexes `0 … count - 1` in an order shuffled by `seed`, the same for the same seed. */
export function shuffledOrder(count: number, seed: number): number[] {
	const order = Array.from({ length: count }, (_, index) => index);
	const random = randomFrom(seed);
	for (let index = count - 1; index > 0; index -= 1) {
		const other = Math.floor(random() * (index + 1));
		const current = order[index];
		const swapped = order[other];
		if (current !== undefined && swapped !== undefined) {
			order[index] = swapped;
			order[other] = current;
		}
	}
	return order;
}

/** `count` times spread evenly from `startMs` to `endMs`, both included. */
export function spreadTimes(count: number, startMs: number, endMs: number): number[] {
	if (count <= 1) {
		return count === 1 ? [startMs] : [];
	}
	const step = (endMs - startMs) / (count - 1);
	return Array.from({ length: count }, (_, index) => startMs + index * step);
}

const SEED_IN = 0x6c696e;
const SEED_OUT = 0x6c6f7574;

export interface PreviewSchedule {
	readonly phase3: PhaseSpan;
	readonly phase4: PhaseSpan;
	readonly phase5: PhaseSpan;
	/** Time each letter of the title appears, by letter index. */
	readonly letterInMs: readonly number[];
	/** Time each letter of the title drops out, by letter index. */
	readonly letterOutMs: readonly number[];
	readonly messages: readonly MessageSpan[];
	readonly blinkHalfPeriodMs: number;
	/** First and last moments the preview plays: the start of phase 3 and the end of phase 5. */
	readonly startMs: number;
	readonly endMs: number;
}

function phase(timeline: IntroTimeline, id: 3 | 4 | 5): PhaseSpan {
	const span = timeline.phases.find((candidate) => candidate.id === id);
	if (span === undefined) {
		throw new RangeError(`The timeline has no phase ${id}.`);
	}
	return span;
}

function timesByLetter(order: readonly number[], times: readonly number[]): number[] {
	const byLetter = new Array<number>(order.length).fill(0);
	order.forEach((letterIndex, position) => {
		byLetter[letterIndex] = times[position] ?? 0;
	});
	return byLetter;
}

export function previewSchedule(
	timeline: IntroTimeline,
	blinkHalfPeriodMs: number,
	letterCount: number,
): PreviewSchedule {
	const phase3 = phase(timeline, 3);
	const phase4 = phase(timeline, 4);
	const phase5 = phase(timeline, 5);
	const { cues } = timeline;
	return {
		phase3,
		phase4,
		phase5,
		letterInMs: timesByLetter(
			shuffledOrder(letterCount, SEED_IN + letterCount),
			spreadTimes(letterCount, cues.lettersInStartMs, cues.lettersInEndMs),
		),
		letterOutMs: timesByLetter(
			shuffledOrder(letterCount, SEED_OUT + letterCount),
			spreadTimes(letterCount, cues.lettersOutStartMs, cues.lettersOutEndMs),
		),
		messages: timeline.messages,
		blinkHalfPeriodMs,
		startMs: phase3.startMs,
		endMs: phase5.endMs,
	};
}

/** What the preview screen shows at one moment. */
export type PreviewFrame =
	| { readonly scene: 'title'; readonly visibleLetters: readonly boolean[] }
	| { readonly scene: 'cursor'; readonly cursorVisible: boolean }
	| {
			readonly scene: 'message';
			readonly index: number;
			readonly text: string;
			readonly typing: boolean;
			readonly cursorVisible: boolean;
	  }
	| { readonly scene: 'end' };

/** Characters of `message` on screen at `timeMs`. */
export function typedText(message: MessageSpan, timeMs: number): string {
	const characters = Array.from(message.text);
	if (timeMs >= message.typingEndMs || message.charIntervalMs === 0) {
		return message.text;
	}
	const typed = Math.floor((timeMs - message.startMs) / message.charIntervalMs);
	return characters.slice(0, Math.max(0, Math.min(characters.length, typed))).join('');
}

/** The frame at `timeMs`, measured like the timeline from the click on "connect". */
export function frameAt(schedule: PreviewSchedule, timeMs: number): PreviewFrame {
	if (timeMs < schedule.phase3.endMs) {
		return {
			scene: 'title',
			visibleLetters: schedule.letterInMs.map(
				(inMs, index) => timeMs >= inMs && timeMs < (schedule.letterOutMs[index] ?? 0),
			),
		};
	}
	if (timeMs < schedule.phase4.endMs) {
		return {
			scene: 'cursor',
			cursorVisible: cursorVisibleAt(timeMs, schedule.phase4.startMs, schedule.blinkHalfPeriodMs),
		};
	}
	const message = schedule.messages.find(
		(candidate) => timeMs >= candidate.startMs && timeMs < candidate.endMs,
	);
	if (message === undefined) {
		return { scene: 'end' };
	}
	const typing = timeMs < message.typingEndMs;
	return {
		scene: 'message',
		index: message.index,
		text: typedText(message, timeMs),
		typing,
		cursorVisible:
			typing || cursorVisibleAt(timeMs, message.typingEndMs, schedule.blinkHalfPeriodMs),
	};
}

/** Typing time of a message: its characters times its interval. */
export function typingDurationMs(message: MessageSpan): number {
	return countCharacters(message.text) * message.charIntervalMs;
}
