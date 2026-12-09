import { describe, expect, it } from 'vitest';
import { resolveContent, titleCells } from './content.ts';
import { deviceProfile } from './device.ts';
import { IntroContentError } from './errors.ts';
import { SEED_CONTENT } from './fixtures/seed-content.ts';
import { layoutRain } from './layout.ts';
import { createRandom, hash32, hashUnit, shuffled } from './random.ts';
import { CUE_CRACKLE, CUE_TICK } from './sequencer/plan.ts';
import { DESKTOP, PHONE, seedPlan } from './sequencer/test-support.ts';

function codeOf(run: () => unknown): string {
	try {
		run();
	} catch (error) {
		if (error instanceof IntroContentError) {
			return error.code;
		}
		throw error;
	}
	return 'none';
}

describe('content validation', () => {
	it('accepts the seed content and derives the dive digit', () => {
		const resolved = resolveContent(SEED_CONTENT);
		expect(resolved.digitCharIndexes).toHaveLength(11);
		expect(resolved.numberChars[resolved.diveCharIndex]).toBe('0');
		expect(resolved.titleLetterCount).toBe(13);
		expect(resolved.terminalCharacters).toContain('J');
		expect(resolved.terminalCharacters).not.toContain(' ');
		expect(resolved.traceCharacters.join('')).toBe('0123456789+');
	});

	it('rejects content that cannot be played with a typed error', () => {
		expect(codeOf(() => resolveContent({ ...SEED_CONTENT, title: '  ' }))).toBe('empty-title');
		expect(codeOf(() => resolveContent({ ...SEED_CONTENT, tracedNumber: '+ -' }))).toBe('no-digit');
		expect(codeOf(() => resolveContent({ ...SEED_CONTENT, diveDigitIndex: 11 }))).toBe(
			'dive-digit-out-of-range',
		);
		expect(codeOf(() => resolveContent({ ...SEED_CONTENT, diveDigitIndex: 1.5 }))).toBe(
			'dive-digit-out-of-range',
		);
		expect(
			codeOf(() =>
				resolveContent({
					...SEED_CONTENT,
					timing: { ...SEED_CONTENT.timing, phase3LettersInEndMs: 9000 },
				}),
			),
		).toBe('invalid-timing');
	});

	it('lays the title out with one empty cell between letters and three between words', () => {
		const single = titleCells(['JONATHAN', 'ABOUT'], false);
		expect(single.lineCells).toEqual([27]);
		expect(single.cells.map((cell) => cell.cell)).toEqual([
			0, 2, 4, 6, 8, 10, 12, 14, 18, 20, 22, 24, 26,
		]);
		const stacked = titleCells(['JONATHAN', 'ABOUT'], true);
		expect(stacked.lineCells).toEqual([15, 9]);
		expect(stacked.cells[8]).toEqual({ char: 'A', letterIndex: 8, line: 1, cell: 0 });
	});
});

describe('device adaptation', () => {
	it('caps the rendering resolution: 1.5 on desktops, 1 on phones and low-end devices', () => {
		expect(deviceProfile({ ...DESKTOP, devicePixelRatio: 2 }).pixelRatio).toBe(1.5);
		expect(deviceProfile({ ...DESKTOP, devicePixelRatio: 1 }).pixelRatio).toBe(1);
		expect(deviceProfile(PHONE).pixelRatio).toBe(1);
		expect(deviceProfile(PHONE).tier).toBe('mobile');
		const low = deviceProfile({ ...DESKTOP, devicePixelRatio: 2, hardwareConcurrency: 2 });
		expect(low.tier).toBe('low');
		expect(low.pixelRatio).toBe(1);
		expect(low.rainDensity).toBeLessThan(1);
		expect(deviceProfile({ ...DESKTOP, deviceMemory: 1 }).tier).toBe('low');
	});

	it('gives a 1280 × 720 window 62 rain columns and a 390 × 844 phone 12', () => {
		expect(layoutRain(DESKTOP, deviceProfile(DESKTOP)).columns).toBe(62);
		expect(layoutRain(PHONE, deviceProfile(PHONE)).columns).toBe(12);
		const finePointer = { ...PHONE, coarsePointer: false };
		expect(layoutRain(finePointer, deviceProfile(finePointer)).columns).toBe(12);
	});

	it('keeps the rendered pixels per frame bounded on very large screens', () => {
		const profile = deviceProfile({ ...DESKTOP, width: 3840, height: 2160, devicePixelRatio: 2 });
		expect(3840 * 2160 * profile.pixelRatio ** 2).toBeLessThanOrEqual(4_200_001);
	});
});

describe('deterministic randomness', () => {
	it('hashes coordinates to the same value every time, uniformly', () => {
		expect(hash32(1, 2, 3, 4, 5)).toBe(hash32(1, 2, 3, 4, 5));
		expect(hash32(1, 2, 3, 4, 5)).not.toBe(hash32(1, 2, 3, 4, 6));
		const buckets = new Array<number>(10).fill(0);
		for (let index = 0; index < 10000; index += 1) {
			const bucket = Math.floor(hashUnit(7, index) * 10);
			buckets[bucket] = (buckets[bucket] ?? 0) + 1;
		}
		for (const count of buckets) {
			expect(count).toBeGreaterThan(900);
			expect(count).toBeLessThan(1100);
		}
	});

	it('shuffles every item exactly once', () => {
		const items = Array.from({ length: 20 }, (_, index) => index);
		const result = shuffled(items, createRandom(3));
		expect(result.slice().sort((a, b) => a - b)).toEqual(items);
		expect(result).not.toEqual(items);
	});
});

describe('sound cues', () => {
	it('crackles at the start of phase 6, at every cut and for the dive, and ticks per burst', () => {
		const plan = seedPlan();
		const { cues } = plan;
		const crackles = Array.from(cues.times).filter((_, index) => cues.kinds[index] === CUE_CRACKLE);
		const timeline = plan.resolved.timeline;
		expect(crackles).toEqual([
			timeline.phases[5]?.startMs,
			...timeline.cues.cutsMs,
			timeline.phases[6]?.startMs,
		]);
		const ticks = Array.from(cues.kinds).filter((kind) => kind === CUE_TICK).length;
		const bursts = plan.terminal.messages.reduce(
			(total, message) => total + message.bursts.length,
			0,
		);
		expect(ticks).toBe(bursts);
		for (let index = 1; index < cues.count; index += 1) {
			expect(cues.times[index] ?? 0).toBeGreaterThanOrEqual(cues.times[index - 1] ?? 0);
		}
	});
});
