/** Plans built from the seed content, shared by the unit tests. */
import { resolveContent } from '../content.ts';
import { deviceProfile, type Viewport } from '../device.ts';
import { SEED_CONTENT, SEED_FIXTURE_SEED } from '../fixtures/seed-content.ts';
import { computeLayout } from '../layout.ts';
import type { IntroContent } from '../types.ts';
import { createIntroPlan, type IntroPlan } from './plan.ts';

export const DESKTOP: Viewport = {
	width: 1280,
	height: 720,
	devicePixelRatio: 1,
	coarsePointer: false,
	hardwareConcurrency: 8,
	deviceMemory: 8,
};

export const PHONE: Viewport = {
	width: 390,
	height: 844,
	devicePixelRatio: 3,
	coarsePointer: true,
	hardwareConcurrency: 6,
	deviceMemory: 4,
};

export function seedPlan(
	viewport: Viewport = DESKTOP,
	seed: number = SEED_FIXTURE_SEED,
	content: IntroContent = SEED_CONTENT,
): IntroPlan {
	const resolved = resolveContent(content);
	const layout = computeLayout(viewport, deviceProfile(viewport), resolved);
	return createIntroPlan(resolved, layout, seed);
}

export function phaseSpan(plan: IntroPlan, id: number): { startMs: number; endMs: number } {
	const span = plan.resolved.timeline.phases[id - 1];
	if (span === undefined) {
		throw new RangeError(`No phase ${id}.`);
	}
	return span;
}
