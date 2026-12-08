import { afterEach, describe, expect, it, vi } from 'vitest';
import { effectScope } from 'vue';
import { REDUCED_MOTION_QUERY, usePrefersReducedMotion } from '../../src/reduced-motion.ts';

/** A media query list whose `matches` the test sets, firing `change` like a browser. */
class FakeMediaQueryList extends EventTarget implements MediaQueryList {
	onchange: MediaQueryList['onchange'] = null;
	readonly media: string;
	matches: boolean;

	constructor(media: string, matches: boolean) {
		super();
		this.media = media;
		this.matches = matches;
	}

	addListener(): void {}

	removeListener(): void {}

	set(matches: boolean): void {
		this.matches = matches;
		const event = new Event('change');
		Object.defineProperty(event, 'matches', { value: matches });
		this.dispatchEvent(event);
	}
}

function stubMatchMedia(matches: boolean): FakeMediaQueryList[] {
	const lists: FakeMediaQueryList[] = [];
	vi.spyOn(window, 'matchMedia').mockImplementation((query) => {
		const list = new FakeMediaQueryList(query, matches);
		lists.push(list);
		return list;
	});
	return lists;
}

afterEach(() => {
	vi.restoreAllMocks();
});

describe('usePrefersReducedMotion', () => {
	it('reads the reduced-motion media query', () => {
		const lists = stubMatchMedia(true);
		const scope = effectScope();
		const reduced = scope.run(() => usePrefersReducedMotion());
		expect(lists.map((list) => list.media)).toEqual([REDUCED_MOTION_QUERY]);
		expect(reduced?.value).toBe(true);
		scope.stop();
	});

	it('follows changes of the preference until its scope ends', () => {
		const lists = stubMatchMedia(false);
		const scope = effectScope();
		const reduced = scope.run(() => usePrefersReducedMotion());
		const [list] = lists;
		expect(reduced?.value).toBe(false);
		list?.set(true);
		expect(reduced?.value).toBe(true);
		scope.stop();
		list?.set(false);
		expect(reduced?.value).toBe(true);
	});
});
