import { describe, expect, it } from 'vitest';
import { CURSOR_LEFT, CURSOR_TOP, wrapMessage } from '../layout.ts';
import {
	BURST_MAX_CHARS,
	BURST_MIN_CHARS,
	createTerminalState,
	typedCount,
	writeTerminalState,
} from './terminal.ts';
import { DESKTOP, PHONE, phaseSpan, seedPlan } from './test-support.ts';

describe('cursor (phase 4)', () => {
	const plan = seedPlan();
	const phase4 = phaseSpan(plan, 4);
	const half = plan.terminal.blinkHalfPeriodMs;
	const state = createTerminalState();

	it('sits near the top-left: 6 % from the left, 20 % from the top', () => {
		expect(plan.layout.terminal.originX).toBeCloseTo(DESKTOP.width * CURSOR_LEFT, 6);
		expect(plan.layout.terminal.originY).toBeCloseTo(DESKTOP.height * CURSOR_TOP, 6);
		expect(CURSOR_LEFT).toBe(0.06);
		expect(CURSOR_TOP).toBe(0.2);
	});

	it('blinks with the stored half period from the start of phase 4', () => {
		expect(half).toBe(333);
		const visible = (time: number): boolean => {
			writeTerminalState(plan.terminal, time, state);
			return state.cursorVisible;
		};
		expect(visible(phase4.startMs - 1)).toBe(false);
		expect(visible(phase4.startMs)).toBe(true);
		expect(visible(phase4.startMs + half - 1)).toBe(true);
		expect(visible(phase4.startMs + half)).toBe(false);
		expect(visible(phase4.startMs + 2 * half)).toBe(true);
		writeTerminalState(plan.terminal, phase4.startMs + 1000, state);
		expect(state.active).toBe(true);
		expect(state.message).toBe(-1);
	});
});

describe('boot messages (phase 5)', () => {
	const plan = seedPlan();
	const state = createTerminalState();

	it('types each message in bursts of one to four characters', () => {
		for (const message of plan.terminal.messages) {
			expect(message.bursts.reduce((total, size) => total + size, 0)).toBe(message.length);
			for (const size of message.bursts) {
				expect(size).toBeGreaterThanOrEqual(BURST_MIN_CHARS);
				expect(size).toBeLessThanOrEqual(BURST_MAX_CHARS);
			}
			expect(new Set(message.bursts).size).toBeGreaterThan(1);
		}
	});

	it('keeps the average interval equal to the stored character interval', () => {
		for (const message of plan.terminal.messages) {
			const last = message.revealTimes[message.length - 1] ?? 0;
			expect(last).toBe(message.span.typingEndMs);
			expect((last - message.span.startMs) / message.length).toBeCloseTo(
				message.span.charIntervalMs,
				9,
			);
			const distinct = Array.from(new Set(message.revealTimes));
			expect(distinct.length).toBe(message.bursts.length);
			for (let index = 1; index < distinct.length; index += 1) {
				expect(distinct[index] ?? 0).toBeGreaterThan(distinct[index - 1] ?? 0);
			}
			expect(distinct[0] ?? 0).toBeGreaterThan(message.span.startMs);
		}
	});

	it('types at the cursor position, then holds with the cursor blinking after the text', () => {
		const [first, second, third] = plan.terminal.messages;
		if (first === undefined || second === undefined || third === undefined) {
			throw new Error('The seed has three messages.');
		}
		const during = (first.span.startMs + first.span.typingEndMs) / 2;
		writeTerminalState(plan.terminal, during, state);
		expect(state.message).toBe(0);
		expect(state.typing).toBe(true);
		expect(state.cursorVisible).toBe(true);
		expect(state.typed).toBeGreaterThan(0);
		expect(state.typed).toBeLessThan(first.length);
		expect(state.typed).toBe(typedCount(first, during));

		writeTerminalState(plan.terminal, first.span.typingEndMs, state);
		expect(state.typed).toBe(first.length);
		expect(state.typing).toBe(false);
		expect(state.cursorVisible).toBe(true);
		writeTerminalState(
			plan.terminal,
			first.span.typingEndMs + plan.terminal.blinkHalfPeriodMs,
			state,
		);
		expect(state.cursorVisible).toBe(false);

		writeTerminalState(plan.terminal, second.span.startMs, state);
		expect(state.message).toBe(1);
		expect(state.typed).toBe(0);

		const hold = third.span.typingEndMs + 700;
		writeTerminalState(plan.terminal, hold, state);
		expect(state.message).toBe(2);
		expect(state.typed).toBe(third.length);
		expect(state.typing).toBe(false);
	});

	it('lengthens phase 5 with the third message', () => {
		const phase5 = phaseSpan(plan, 5);
		expect(phase5.endMs - phase5.startMs).toBe(7280);
		expect(plan.resolved.timeline.totalMs).toBe(59830);
	});
});

describe('message wrapping', () => {
	it('wraps at spaces when a message is longer than a line', () => {
		const layout = wrapMessage('Trace program: running', 10);
		const lines = Array.from(layout.charLine);
		expect(lines.slice(0, 5)).toEqual([0, 0, 0, 0, 0]);
		expect(layout.charLine[6]).toBe(1);
		expect(layout.charColumn[6]).toBe(0);
		expect(layout.charLine[15]).toBe(2);
		expect(layout.charColumn[15]).toBe(0);
	});

	it('breaks words longer than a line', () => {
		const layout = wrapMessage('abcdefghij', 4);
		expect(Array.from(layout.charLine)).toEqual([0, 0, 0, 0, 1, 1, 1, 1, 2, 2]);
	});

	it('keeps every message on screen on a phone', () => {
		const plan = seedPlan(PHONE);
		const terminal = plan.layout.terminal;
		expect(terminal.fontSize).toBeGreaterThanOrEqual(14);
		for (const message of terminal.messages) {
			for (const column of message.charColumn) {
				expect(terminal.originX + (column + 1) * terminal.advance).toBeLessThanOrEqual(PHONE.width);
			}
		}
	});
});
