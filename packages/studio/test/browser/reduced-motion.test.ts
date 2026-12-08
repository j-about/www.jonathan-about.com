import { afterEach, describe, expect, it } from 'vitest';
import { effectScope } from 'vue';
import { REDUCED_MOTION_QUERY, usePrefersReducedMotion } from '../../src/reduced-motion.ts';
import { type FakeMediaQueries, installFakeMediaQueries } from '../../src/testing.ts';

let mediaQueries: FakeMediaQueries | undefined;

afterEach(() => {
	mediaQueries?.restore();
	mediaQueries = undefined;
});

describe('usePrefersReducedMotion', () => {
	it('reads the reduced-motion media query', () => {
		mediaQueries = installFakeMediaQueries(true);
		const scope = effectScope();
		const reduced = scope.run(() => usePrefersReducedMotion());
		expect(mediaQueries.queries).toEqual([REDUCED_MOTION_QUERY]);
		expect(reduced?.value).toBe(true);
		scope.stop();
	});

	it('follows changes of the preference until its scope ends', () => {
		mediaQueries = installFakeMediaQueries(false);
		const scope = effectScope();
		const reduced = scope.run(() => usePrefersReducedMotion());
		expect(reduced?.value).toBe(false);
		mediaQueries.setReducedMotion(true);
		expect(reduced?.value).toBe(true);
		scope.stop();
		mediaQueries.setReducedMotion(false);
		expect(reduced?.value).toBe(true);
	});
});
