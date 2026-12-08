/**
 * Play, pause and stop of a preview of `durationMs`, advanced once per
 * animation frame against `performance.now()`, so that the preview keeps the
 * timing of the intro whatever the frame rate.
 */
import { onScopeDispose, type Ref, readonly, ref, watch } from 'vue';

export type PlaybackState = 'stopped' | 'playing' | 'paused' | 'ended';

export interface Playback {
	readonly state: Readonly<Ref<PlaybackState>>;
	/** Time played since the start of the preview, in milliseconds. */
	readonly elapsedMs: Readonly<Ref<number>>;
	/** Starts, resumes after a pause, or starts again once ended. */
	play(): void;
	pause(): void;
	/** Stops and goes back to the start. */
	stop(): void;
	/** Starts again from the start. */
	replay(): void;
}

/** Playback of a preview whose length can change while it plays. Call it during `setup`. */
export function usePlayback(durationMs: Readonly<Ref<number>>): Playback {
	const state = ref<PlaybackState>('stopped');
	const elapsedMs = ref(0);
	let frame: number | undefined;
	let startedAt = 0;

	const cancelFrame = (): void => {
		if (frame !== undefined) {
			cancelAnimationFrame(frame);
			frame = undefined;
		}
	};

	const tick = (): void => {
		frame = undefined;
		if (state.value !== 'playing') {
			return;
		}
		const elapsed = performance.now() - startedAt;
		if (elapsed >= durationMs.value) {
			elapsedMs.value = durationMs.value;
			state.value = 'ended';
			return;
		}
		elapsedMs.value = elapsed;
		frame = requestAnimationFrame(tick);
	};

	const playFrom = (elapsed: number): void => {
		cancelFrame();
		elapsedMs.value = elapsed;
		startedAt = performance.now() - elapsed;
		state.value = 'playing';
		frame = requestAnimationFrame(tick);
	};

	const play = (): void => {
		if (state.value === 'playing') {
			return;
		}
		playFrom(state.value === 'paused' ? elapsedMs.value : 0);
	};

	const pause = (): void => {
		if (state.value !== 'playing') {
			return;
		}
		cancelFrame();
		elapsedMs.value = Math.min(performance.now() - startedAt, durationMs.value);
		state.value = 'paused';
	};

	const stop = (): void => {
		cancelFrame();
		elapsedMs.value = 0;
		state.value = 'stopped';
	};

	const replay = (): void => {
		playFrom(0);
	};

	watch(durationMs, (duration) => {
		if (state.value !== 'playing' && elapsedMs.value > duration) {
			elapsedMs.value = duration;
		}
	});

	onScopeDispose(cancelFrame);

	return { state: readonly(state), elapsedMs: readonly(elapsedMs), play, pause, stop, replay };
}
