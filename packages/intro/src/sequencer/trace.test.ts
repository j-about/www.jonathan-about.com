import { describe, expect, it } from 'vitest';
import { SEED_CONTENT } from '../fixtures/seed-content.ts';
import { TRACE_COLUMN_PITCH, TRACE_ROW_PITCH, TRACE_START_DIGIT_HEIGHT } from '../layout.ts';
import { DESKTOP, PHONE, phaseSpan, seedPlan } from './test-support.ts';
import {
	createDiveState,
	createTraceCamera,
	cyclingDigit,
	digitHeightLogAt,
	isLocked,
	numberCharBrightness,
	shotAt,
	TRACE_END_DIGIT_HEIGHT,
	tunnelBrightness,
	writeCloseUpCamera,
	writeDive,
	writeGridCamera,
} from './trace.ts';

describe('traced number lock schedule (phase 6)', () => {
	const plan = seedPlan();
	const { cues } = plan.resolved.timeline;
	const locks = Array.from(plan.trace.lockTimes);

	it('locks the first digit at the first-lock cue and the last at the last-lock cue', () => {
		expect(locks).toHaveLength(11);
		expect(Math.min(...locks)).toBe(cues.firstLockMs);
		expect(Math.max(...locks)).toBe(cues.lastLockMs);
		expect(new Set(locks).size).toBe(locks.length);
		expect(cues.firstLockMs - phaseSpan(plan, 6).startMs).toBe(6900);
	});

	it('locks the digits in a random order that the seed determines', () => {
		const order = (seed: number): number[] => {
			const times = Array.from(seedPlan(DESKTOP, seed).trace.lockTimes);
			return times.map((_, digit) => digit).sort((a, b) => (times[a] ?? 0) - (times[b] ?? 0));
		};
		expect(order(11)).toEqual(order(11));
		expect(order(11)).not.toEqual(order(12));
		expect(order(11)).not.toEqual(Array.from({ length: 11 }, (_, digit) => digit));
	});

	it('leaves positions blank until their digit is found, each at its final position', () => {
		const chars = plan.trace.numberChars;
		expect(chars.join('')).toBe('+33 1 83 64 45 80');
		const before = cues.firstLockMs - 1;
		chars.forEach((_, index) => {
			expect(numberCharBrightness(plan.trace, index, before)).toBe(0);
		});
		const middle = (cues.firstLockMs + cues.lastLockMs) / 2;
		let found = 0;
		plan.resolved.digitCharIndexes.forEach((charIndex, digit) => {
			const brightness = numberCharBrightness(plan.trace, charIndex, middle);
			expect(brightness > 0).toBe(isLocked(plan.trace, digit, middle));
			if (brightness > 0) {
				found += 1;
			}
		});
		expect(found).toBeGreaterThan(0);
		expect(found).toBeLessThan(11);
		chars.forEach((_, index) => {
			expect(numberCharBrightness(plan.trace, index, cues.lastLockMs)).toBeGreaterThan(0);
		});
		const xs = plan.layout.trace.headerCharX;
		expect((xs[1] ?? 0) - (xs[0] ?? 0)).toBeCloseTo(plan.layout.trace.headerPitch, 9);
	});
});

describe('framing and cuts (phase 6)', () => {
	const plan = seedPlan();
	const phase6 = phaseSpan(plan, 6);
	const camera = createTraceCamera();

	it('opens on about 50 columns by 21 rows of digits 3 % of the picture high', () => {
		writeGridCamera(plan.trace, phase6.startMs, camera);
		const digitHeight = camera.scale / DESKTOP.height;
		expect(digitHeight).toBeCloseTo(TRACE_START_DIGIT_HEIGHT, 6);
		const columns = DESKTOP.width / ((TRACE_COLUMN_PITCH + camera.blockGap / 4) * camera.scale);
		const rows = DESKTOP.height / (TRACE_ROW_PITCH * camera.scale);
		expect(columns).toBeGreaterThan(44);
		expect(columns).toBeLessThan(56);
		expect(rows).toBeGreaterThan(19);
		expect(rows).toBeLessThan(23);
	});

	it('ends phase 6 with digits about 40 % of the picture high', () => {
		writeGridCamera(plan.trace, phase6.endMs - 1, camera);
		expect(camera.scale / DESKTOP.height).toBeCloseTo(TRACE_END_DIGIT_HEIGHT, 2);
	});

	it('measures the end size against a 4:3 frame on portrait screens', () => {
		const phone = seedPlan(PHONE);
		const phoneCamera = createTraceCamera();
		writeGridCamera(phone.trace, phaseSpan(phone, 6).endMs - 1, phoneCamera);
		const frameHeight = (PHONE.width * 3) / 4;
		expect(phoneCamera.scale / frameHeight).toBeCloseTo(TRACE_END_DIGIT_HEIGHT, 2);
	});

	it('tightens continuously within a shot and jumps closer at every cut', () => {
		const cuts = plan.resolved.timeline.cues.cutsMs;
		expect(cuts).toHaveLength(6);
		cuts.forEach((cut, index) => {
			expect(shotAt(plan.trace, cut - 1)).toBe(index);
			expect(shotAt(plan.trace, cut)).toBe(index + 1);
			expect(digitHeightLogAt(plan.trace, cut)).toBeGreaterThan(
				digitHeightLogAt(plan.trace, cut - 1) + 0.1,
			);
		});
		let previous = Number.NEGATIVE_INFINITY;
		for (let time = phase6.startMs; time < phase6.endMs; time += 50) {
			const log = digitHeightLogAt(plan.trace, time);
			expect(log).toBeGreaterThan(previous);
			previous = log;
		}
	});

	it('separates the columns into blocks of four as the framing tightens', () => {
		writeGridCamera(plan.trace, phase6.startMs, camera);
		const startGap = camera.blockGap;
		writeGridCamera(plan.trace, phase6.endMs - 1, camera);
		expect(camera.blockGap).toBeGreaterThan(startGap * 2);
	});

	it('cycles every grid digit fast while the digits are small', () => {
		let changes = 0;
		for (let column = 0; column < 20; column += 1) {
			const a = cyclingDigit(plan.trace, column, 3, 0, phase6.startMs + 100);
			const b = cyclingDigit(plan.trace, column, 3, 0, phase6.startMs + 160);
			if (a !== b) {
				changes += 1;
			}
		}
		expect(changes).toBeGreaterThan(10);
		expect(plan.trace.shotCyclePeriod[0]).toBeLessThanOrEqual(80);
	});
});

describe('close-up and dive (phases 7 and 8)', () => {
	const plan = seedPlan();
	const camera = createTraceCamera();
	const dive = createDiveState();

	it('selects the dive digit by its index among the digits', () => {
		expect(plan.resolved.diveCharIndex).toBe(16);
		expect(plan.trace.numberChars[plan.trace.diveCharIndex]).toBe('0');
		expect(plan.trace.numberChars[plan.trace.closeUpFirstChar]).toBe('5');
		const other = seedPlan(DESKTOP, 1, { ...SEED_CONTENT, diveDigitIndex: 3 });
		expect(other.trace.numberChars[other.trace.diveCharIndex]).toBe('8');
		expect(other.resolved.diveCharIndex).toBe(6);
	});

	it('frames the dive digit and the two digits before it in the close-up', () => {
		const phase7 = phaseSpan(plan, 7);
		writeCloseUpCamera(plan.trace, phase7.startMs, camera);
		const xs = plan.layout.trace.headerCharX;
		const toScreen = (x: number): number =>
			camera.targetX + (x - plan.layout.trace.targetX) * camera.scale;
		const first = toScreen(xs[plan.trace.closeUpFirstChar] ?? 0);
		const target = toScreen(xs[plan.trace.diveCharIndex] ?? 0);
		expect(first).toBeGreaterThan(0);
		expect(target).toBeLessThan(DESKTOP.width);
		expect(camera.scale / DESKTOP.height).toBeGreaterThan(TRACE_END_DIGIT_HEIGHT);
	});

	it('flies through the ring so that its hole covers the screen before the peak', () => {
		const { tunnelPeakMs } = plan.resolved.timeline.cues;
		writeDive(plan.trace, tunnelPeakMs, camera, dive);
		expect(dive.entry).toBe(1);
		const corner = {
			x: DESKTOP.width / 2 / dive.holeHalfWidth,
			y: DESKTOP.height / 2 / dive.holeHalfHeight,
		};
		expect(corner.x ** 2 + corner.y ** 2).toBeLessThan(1);
		expect(dive.centerX).toBeCloseTo(DESKTOP.width / 2, 6);
		expect(dive.centerY).toBeCloseTo(DESKTOP.height / 2, 6);
	});

	it('peaks in brightness at the peak cue, then opens the centre to black', () => {
		const phase8 = phaseSpan(plan, 8);
		const { tunnelPeakMs } = plan.resolved.timeline.cues;
		expect(tunnelBrightness(plan.trace, tunnelPeakMs)).toBe(1);
		let previous = -1;
		for (let time = phase8.startMs; time <= tunnelPeakMs; time += 20) {
			const value = tunnelBrightness(plan.trace, time);
			expect(value).toBeGreaterThanOrEqual(previous);
			previous = value;
		}
		for (let time = tunnelPeakMs; time < phase8.endMs; time += 20) {
			const value = tunnelBrightness(plan.trace, time);
			expect(value).toBeLessThanOrEqual(previous);
			previous = value;
		}
		writeDive(plan.trace, tunnelPeakMs, camera, dive);
		expect(dive.openRadius).toBe(0);
		writeDive(plan.trace, phase8.endMs - 1, camera, dive);
		expect(dive.openRadius).toBeGreaterThan(Math.hypot(DESKTOP.width, DESKTOP.height) / 2);
	});
});
