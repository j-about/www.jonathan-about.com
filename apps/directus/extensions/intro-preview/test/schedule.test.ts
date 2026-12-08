import { computeIntroTimeline, introTimingFromContent } from '@jonathan-about/shared/intro';
import { describe, expect, it } from 'vitest';
import { readTimingForm } from '../src/form.ts';
import {
	frameAt,
	type PreviewFrame,
	type PreviewSchedule,
	previewSchedule,
	shuffledOrder,
	spreadTimes,
	titleCells,
	titleLetterCount,
	typedText,
} from '../src/schedule.ts';
import { SEEDED, seededIntroValues } from './seed.ts';

function seededSchedule(): PreviewSchedule {
	const reading = readTimingForm(seededIntroValues());
	if (!reading.ok) {
		throw new Error('The seeded form is not complete.');
	}
	const timeline = computeIntroTimeline(introTimingFromContent(reading.content));
	return previewSchedule(timeline, reading.content.cursor_blink_half_period_ms, SEEDED.letterCount);
}

function visibleCount(frame: PreviewFrame): number {
	return frame.scene === 'title' ? frame.visibleLetters.filter(Boolean).length : -1;
}

describe('titleCells', () => {
	it('separates letters by one empty cell and words by three', () => {
		const line = titleCells('NEO  ONE')
			.map((cell) => (cell.kind === 'letter' ? cell.char : '_'))
			.join('');
		expect(line).toBe('N_E_O___O_N_E');
	});

	it('numbers the letters, spaces excluded', () => {
		expect(titleLetterCount('JONATHAN ABOUT')).toBe(13);
		const indexes = titleCells('AB C').flatMap((cell) =>
			cell.kind === 'letter' ? [cell.letterIndex] : [],
		);
		expect(indexes).toEqual([0, 1, 2]);
	});
});

describe('shuffledOrder', () => {
	it('is a permutation, the same for the same seed', () => {
		const order = shuffledOrder(13, 42);
		expect([...order].sort((a, b) => a - b)).toEqual(Array.from({ length: 13 }, (_, i) => i));
		expect(shuffledOrder(13, 42)).toEqual(order);
		expect(order).not.toEqual(Array.from({ length: 13 }, (_, i) => i));
	});
});

describe('spreadTimes', () => {
	it('spreads times evenly, both ends included', () => {
		expect(spreadTimes(5, 400, 1600)).toEqual([400, 700, 1000, 1300, 1600]);
		expect(spreadTimes(1, 400, 1600)).toEqual([400]);
		expect(spreadTimes(0, 400, 1600)).toEqual([]);
	});
});

describe('previewSchedule', () => {
	it('plays from the start of phase 3 to the end of phase 5 of the timeline', () => {
		const schedule = seededSchedule();
		expect(schedule.startMs).toBe(SEEDED.phase3StartMs);
		expect(schedule.endMs).toBe(SEEDED.phase5EndMs);
		expect(schedule.phase4.startMs).toBe(SEEDED.phase4StartMs);
		expect(schedule.phase5.startMs).toBe(SEEDED.phase5StartMs);
	});

	it('brings letters in between the letters-in cues and out until the end of phase 3', () => {
		const schedule = seededSchedule();
		expect(Math.min(...schedule.letterInMs)).toBe(SEEDED.lettersInStartMs);
		expect(Math.max(...schedule.letterInMs)).toBe(SEEDED.lettersInEndMs);
		expect(Math.min(...schedule.letterOutMs)).toBe(SEEDED.lettersOutStartMs);
		expect(Math.max(...schedule.letterOutMs)).toBe(SEEDED.phase4StartMs);
		expect([...schedule.letterInMs].sort((a, b) => a - b)).toEqual(
			spreadTimes(SEEDED.letterCount, SEEDED.lettersInStartMs, SEEDED.lettersInEndMs),
		);
	});
});

describe('frameAt', () => {
	const schedule = seededSchedule();

	it('shows the letters as they come in and drop out', () => {
		expect(visibleCount(frameAt(schedule, SEEDED.phase3StartMs))).toBe(0);
		expect(visibleCount(frameAt(schedule, SEEDED.lettersInStartMs - 1))).toBe(0);
		expect(visibleCount(frameAt(schedule, SEEDED.lettersInStartMs))).toBe(1);
		expect(visibleCount(frameAt(schedule, SEEDED.lettersInStartMs + 100))).toBe(2);
		expect(visibleCount(frameAt(schedule, SEEDED.lettersInEndMs))).toBe(13);
		expect(visibleCount(frameAt(schedule, SEEDED.lettersOutStartMs - 1))).toBe(13);
		expect(visibleCount(frameAt(schedule, SEEDED.lettersOutStartMs))).toBe(12);
		expect(visibleCount(frameAt(schedule, SEEDED.phase4StartMs - 1))).toBe(1);
	});

	it('blinks the cursor through phase 4, starting lit', () => {
		const at = (offset: number) => frameAt(schedule, SEEDED.phase4StartMs + offset);
		expect(at(0)).toEqual({ scene: 'cursor', cursorVisible: true });
		expect(at(332)).toEqual({ scene: 'cursor', cursorVisible: true });
		expect(at(333)).toEqual({ scene: 'cursor', cursorVisible: false });
		expect(at(666)).toEqual({ scene: 'cursor', cursorVisible: true });
	});

	it('types each boot message at its interval, the cursor lit while typing', () => {
		expect(frameAt(schedule, SEEDED.phase5StartMs)).toEqual({
			scene: 'message',
			index: 0,
			text: '',
			typing: true,
			cursorVisible: true,
		});
		expect(frameAt(schedule, SEEDED.phase5StartMs + 200)).toMatchObject({
			text: 'Call trans',
			typing: true,
			cursorVisible: true,
		});
		expect(frameAt(schedule, SEEDED.message1TypingEndMs - 1)).toMatchObject({
			text: 'Call trans opt: received. 2-19-98 13:24:18 REC:Log',
			typing: true,
		});
		expect(frameAt(schedule, SEEDED.message1TypingEndMs)).toMatchObject({
			text: 'Call trans opt: received. 2-19-98 13:24:18 REC:Log>',
			typing: false,
			cursorVisible: true,
		});
	});

	it('blinks the cursor while a message holds, then clears the screen for the next one', () => {
		expect(frameAt(schedule, SEEDED.message1TypingEndMs + 333)).toMatchObject({
			typing: false,
			cursorVisible: false,
		});
		expect(frameAt(schedule, SEEDED.message2StartMs)).toMatchObject({
			index: 1,
			text: '',
			typing: true,
		});
	});

	it('ends with phase 5', () => {
		expect(frameAt(schedule, SEEDED.phase5EndMs)).toEqual({ scene: 'end' });
	});
});

describe('typedText', () => {
	it('shows a message typed with no interval at once', () => {
		const span = {
			index: 0,
			text: 'Wake up',
			charIntervalMs: 0,
			startMs: 0,
			typingEndMs: 0,
			endMs: 100,
		};
		expect(typedText(span, 0)).toBe('Wake up');
	});

	it('counts characters as the timeline does, outside the Basic Multilingual Plane included', () => {
		const span = {
			index: 0,
			text: 'a\u{1F600}b',
			charIntervalMs: 10,
			startMs: 0,
			typingEndMs: 30,
			endMs: 40,
		};
		expect(typedText(span, 20)).toBe('a\u{1F600}');
	});
});
