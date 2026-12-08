import { describe, expect, it } from 'vitest';
import {
	type BlockBox,
	clampScreen,
	parsePageParameter,
	planScreens,
	screenOf,
	withPageParameter,
} from '../app/lib/screens.ts';
import { typingDuration } from '../app/lib/typing.ts';

/** Blocks of `height` pixels separated by `gap` pixels. */
function stack(heights: readonly number[], gap = 24, keep: readonly number[] = []): BlockBox[] {
	let top = 0;
	return heights.map((height, index) => {
		const box = { top, bottom: top + height, keepWithNext: keep.includes(index) };
		top += height + gap;
		return box;
	});
}

describe('planScreens', () => {
	it('keeps everything on one screen when it fits', () => {
		expect(planScreens(stack([24, 24, 24]), 200)).toEqual({
			mode: 'fit',
			screens: [{ start: 0, end: 3 }],
		});
		expect(planScreens([], 200)).toEqual({ mode: 'fit', screens: [{ start: 0, end: 0 }] });
	});

	it('starts a new screen with the first block that does not fit', () => {
		// Tops: 0, 48, 96, 144, 192; each block 24 high.
		expect(planScreens(stack([24, 24, 24, 24, 24]), 120)).toEqual({
			mode: 'fit',
			screens: [
				{ start: 0, end: 3 },
				{ start: 3, end: 5 },
			],
		});
	});

	it('keeps a heading with the block after it', () => {
		// The heading (index 2) would fit on the first screen, its block would not.
		expect(planScreens(stack([24, 24, 24, 24], 24, [2]), 130)).toEqual({
			mode: 'fit',
			screens: [
				{ start: 0, end: 2 },
				{ start: 2, end: 4 },
			],
		});
	});

	it('keeps blocks of the same row together', () => {
		const blocks: BlockBox[] = [
			{ top: 0, bottom: 24, keepWithNext: false },
			{ top: 48, bottom: 72, keepWithNext: false },
			{ top: 48, bottom: 96, keepWithNext: false },
			{ top: 120, bottom: 144, keepWithNext: false },
		];
		expect(planScreens(blocks, 80)).toEqual({
			mode: 'fit',
			screens: [
				{ start: 0, end: 1 },
				{ start: 1, end: 3 },
				{ start: 3, end: 4 },
			],
		});
	});

	it('counts the bottom margin of the last block of a screen', () => {
		const blocks: BlockBox[] = [
			{ top: 0, bottom: 40, marginBoxBottom: 40, keepWithNext: false },
			{ top: 48, bottom: 88, marginBoxBottom: 120, keepWithNext: false },
			{ top: 120, bottom: 160, marginBoxBottom: 160, keepWithNext: false },
		];
		expect(planScreens(blocks, 115)).toEqual({
			mode: 'fit',
			screens: [
				{ start: 0, end: 1 },
				{ start: 1, end: 3 },
			],
		});
		expect(planScreens(blocks.slice(1, 2), 60)).toEqual({ mode: 'scroll' });
	});

	it('scrolls when a group is taller than a screen', () => {
		expect(planScreens(stack([24, 300, 24]), 200)).toEqual({ mode: 'scroll' });
		expect(planScreens(stack([150, 150], 24, [0]), 200)).toEqual({ mode: 'scroll' });
	});

	it('finds the screen of a block', () => {
		const plan = planScreens(stack([24, 24, 24, 24, 24]), 120);
		expect(screenOf(plan, 0)).toBe(0);
		expect(screenOf(plan, 4)).toBe(1);
		expect(screenOf(plan, 9)).toBe(-1);
		expect(screenOf({ mode: 'scroll' }, 0)).toBe(-1);
	});
});

describe('page parameter', () => {
	it('reads positive integers only', () => {
		expect(parsePageParameter(null)).toBe(1);
		expect(parsePageParameter('3')).toBe(3);
		expect(parsePageParameter('0')).toBe(1);
		expect(parsePageParameter('-2')).toBe(1);
		expect(parsePageParameter('2.5')).toBe(1);
		expect(parsePageParameter('abc')).toBe(1);
	});

	it('clamps to the available screens', () => {
		expect(clampScreen(5, 3)).toBe(2);
		expect(clampScreen(-1, 3)).toBe(0);
		expect(clampScreen(1, 0)).toBe(0);
	});

	it('is absent on the first screen and keeps other parameters', () => {
		expect(withPageParameter('', 1)).toBe('');
		expect(withPageParameter('?page=3', 1)).toBe('');
		expect(withPageParameter('', 2)).toBe('?page=2');
		expect(withPageParameter('?fps&page=2', 4)).toBe('?fps=&page=4');
	});
});

describe('typingDuration', () => {
	it('types 20 ms per character, at most 200 ms', () => {
		expect(typingDuration(0)).toBe(0);
		expect(typingDuration(6)).toBe(120);
		expect(typingDuration(40)).toBe(200);
	});
});
