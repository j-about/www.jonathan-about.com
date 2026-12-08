import type { ResolvedContent } from '../content.ts';
import type { RingGeometry } from '../sequencer/trace.ts';
import type { DisplayList } from './display-list.ts';

/** Rasteriser of display lists into a canvas. */
export interface FrameRenderer {
	readonly kind: 'webgl' | 'canvas2d';
	readonly canvas: HTMLCanvasElement;
	/** Whether `prepare` has completed; until then frames are black. */
	readonly ready: boolean;
	/**
	 * Rasterises the glyphs once the faces are loaded, in time slices that
	 * yield to the event loop (see `time-slicing.ts`), the first one in a
	 * later task than the call. Resolves with the measured ring of the dive
	 * digit when the renderer draws the dive, otherwise null. `dispose()`
	 * cancels a preparation in progress, whose promise then rejects with an
	 * `AbortError`.
	 */
	prepare(doc: Document, resolved: ResolvedContent): Promise<RingGeometry | null>;
	/** Sets the size in CSS pixels, the rendering resolution and the most instances per frame. */
	resize(width: number, height: number, pixelRatio: number, capacity: number): void;
	render(list: DisplayList): void;
	/** Releases every GPU or canvas resource and cancels a preparation in progress. */
	dispose(): void;
}
