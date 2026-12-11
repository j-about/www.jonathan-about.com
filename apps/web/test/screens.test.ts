import { describe, expect, it } from 'vitest';
import {
	type BlockBox,
	clampScreen,
	groupExtent,
	pageAddress,
	parsePageParameter,
	planScreens,
	type Screen,
	screenAnnouncement,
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

	it('gives the last group of a screen to the next when the screen overflows as laid out', () => {
		// Tops: 0, 48, 96, 144, 192; the first screen would hold three blocks.
		const blocks = stack([24, 24, 24, 24, 24]);
		const checked: Screen[] = [];
		const plan = planScreens(blocks, 120, (screen) => {
			checked.push(screen);
			// A margin no box shows pushes the third block 10 px down.
			return screen.start === 0 && screen.end === 3 ? 10 : 0;
		});
		expect(plan).toEqual({
			mode: 'fit',
			screens: [
				{ start: 0, end: 2 },
				{ start: 2, end: 5 },
			],
		});
		expect(checked).toEqual([
			{ start: 0, end: 3 },
			{ start: 0, end: 2 },
			{ start: 2, end: 5 },
		]);
	});

	it('splits for any overflow, a fraction of a pixel included', () => {
		// The second block ends at 72.5 in an area 72 high: both would read 73 once rounded.
		expect(planScreens(stack([24, 24.5]), 72)).toEqual({
			mode: 'fit',
			screens: [
				{ start: 0, end: 1 },
				{ start: 1, end: 2 },
			],
		});
		expect(planScreens(stack([24, 24]), 72)).toEqual({
			mode: 'fit',
			screens: [{ start: 0, end: 2 }],
		});
		expect(
			planScreens(stack([24, 24]), 100, (screen) => (screen.end - screen.start > 1 ? 0.5 : 0)),
		).toEqual({
			mode: 'fit',
			screens: [
				{ start: 0, end: 1 },
				{ start: 1, end: 2 },
			],
		});
	});

	it('scrolls when a group overflows on its own as laid out', () => {
		const blocks = stack([24, 24, 24], 24, [0]);
		expect(planScreens(blocks, 100, (screen) => (screen.end - screen.start > 1 ? 30 : 0))).toEqual({
			mode: 'scroll',
		});
	});

	it('finds the screen of a block', () => {
		const plan = planScreens(stack([24, 24, 24, 24, 24]), 120);
		expect(screenOf(plan, 0)).toBe(0);
		expect(screenOf(plan, 4)).toBe(1);
		expect(screenOf(plan, 9)).toBe(-1);
		expect(screenOf({ mode: 'scroll' }, 0)).toBe(-1);
	});
});

describe('groupExtent', () => {
	it('measures the group of a block from its first top to its lowest margin box', () => {
		const blocks: BlockBox[] = [
			{ top: 0, bottom: 24, keepWithNext: false },
			{ top: 48, bottom: 72, keepWithNext: true },
			{ top: 96, bottom: 300, marginBoxBottom: 310, keepWithNext: false },
			{ top: 334, bottom: 358, keepWithNext: false },
		];
		expect(groupExtent(blocks, 2)).toEqual({ group: { start: 1, end: 3 }, height: 262 });
		expect(groupExtent(blocks, 0)).toEqual({ group: { start: 0, end: 1 }, height: 24 });
		expect(groupExtent(blocks, 4)).toBeNull();
	});
});

describe('screenAnnouncement', () => {
	it('fills in the position and the count of the template from site settings', () => {
		expect(screenAnnouncement('Screen {position} of {count}', 2, 5)).toBe('Screen 2 of 5');
		expect(screenAnnouncement('{position}/{count} ({position})', 3, 4)).toBe('3/4 (3)');
		expect(screenAnnouncement('Next screen', 1, 2)).toBe('Next screen');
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

describe('pageAddress', () => {
	const skills = { pathname: '/skills', search: '', hash: '' };

	it('sets the screen in the address of the page shown, or removes it for the first', () => {
		expect(pageAddress(skills, skills, 2)).toBe('/skills?page=2');
		expect(pageAddress({ ...skills, search: '?page=2' }, skills, 1)).toBe('/skills');
		expect(pageAddress({ ...skills, search: '?page=2' }, skills, 3)).toBe('/skills?page=3');
		const legal = { pathname: '/legal', search: '?a=1', hash: '#terms' };
		expect(pageAddress(legal, legal, 3)).toBe('/legal?a=1&page=3#terms');
	});

	it('leaves an address that already shows the screen', () => {
		expect(pageAddress(skills, skills, 1)).toBeNull();
		expect(pageAddress({ ...skills, search: '?page=2' }, skills, 2)).toBeNull();
	});

	it('leaves the address of a page that is not shown yet', () => {
		expect(pageAddress(skills, { pathname: '/legal', search: '', hash: '' }, 2)).toBeNull();
		expect(
			pageAddress(
				{ pathname: '/projects', search: '?tag=a', hash: '' },
				{ pathname: '/projects', search: '?tag=b&page=2', hash: '' },
				2,
			),
		).toBeNull();
	});
});
