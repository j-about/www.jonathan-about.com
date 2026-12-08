import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { type EffectScope, effectScope, ref } from 'vue';
import { type Playback, usePlayback } from '../src/playback.ts';

let scope: EffectScope;

function playbackOf(durationMs: number): { playback: Playback; duration: { value: number } } {
	const duration = ref(durationMs);
	const playback = scope.run(() => usePlayback(duration));
	if (playback === undefined) {
		throw new Error('The scope is not active.');
	}
	return { playback, duration };
}

beforeEach(() => {
	vi.useFakeTimers();
	scope = effectScope();
});

afterEach(() => {
	scope.stop();
	vi.useRealTimers();
});

describe('usePlayback', () => {
	it('advances with the clock and ends at the duration', () => {
		const { playback } = playbackOf(1000);
		expect(playback.state.value).toBe('stopped');
		playback.play();
		vi.advanceTimersByTime(480);
		expect(playback.state.value).toBe('playing');
		expect(playback.elapsedMs.value).toBeGreaterThan(450);
		expect(playback.elapsedMs.value).toBeLessThanOrEqual(480);
		vi.advanceTimersByTime(1000);
		expect(playback.state.value).toBe('ended');
		expect(playback.elapsedMs.value).toBe(1000);
	});

	it('holds its position while paused and resumes from it', () => {
		const { playback } = playbackOf(1000);
		playback.play();
		vi.advanceTimersByTime(300);
		playback.pause();
		const paused = playback.elapsedMs.value;
		expect(playback.state.value).toBe('paused');
		vi.advanceTimersByTime(5000);
		expect(playback.elapsedMs.value).toBe(paused);
		playback.play();
		vi.advanceTimersByTime(200);
		expect(playback.elapsedMs.value).toBeGreaterThan(paused + 150);
		expect(playback.elapsedMs.value).toBeLessThanOrEqual(paused + 200);
	});

	it('goes back to the start on stop and plays from the start on replay', () => {
		const { playback } = playbackOf(1000);
		playback.play();
		vi.advanceTimersByTime(600);
		playback.stop();
		expect(playback.state.value).toBe('stopped');
		expect(playback.elapsedMs.value).toBe(0);
		vi.advanceTimersByTime(600);
		expect(playback.elapsedMs.value).toBe(0);
		playback.play();
		vi.advanceTimersByTime(600);
		playback.replay();
		expect(playback.elapsedMs.value).toBe(0);
		vi.advanceTimersByTime(100);
		expect(playback.elapsedMs.value).toBeLessThanOrEqual(100);
	});

	it('starts again from the start when played once ended', () => {
		const { playback } = playbackOf(100);
		playback.play();
		vi.advanceTimersByTime(500);
		expect(playback.state.value).toBe('ended');
		playback.play();
		expect(playback.state.value).toBe('playing');
		expect(playback.elapsedMs.value).toBe(0);
	});

	it('ends early when the duration shrinks while it plays', () => {
		const { playback, duration } = playbackOf(10_000);
		playback.play();
		vi.advanceTimersByTime(2000);
		duration.value = 1000;
		vi.advanceTimersByTime(50);
		expect(playback.state.value).toBe('ended');
		expect(playback.elapsedMs.value).toBe(1000);
	});

	it('stops asking for frames when its scope ends', () => {
		const { playback } = playbackOf(10_000);
		playback.play();
		scope.stop();
		expect(vi.getTimerCount()).toBe(0);
	});
});
