import type { ResolvedContent } from '../content.ts';
import type { RingGeometry } from '../sequencer/trace.ts';
import type { DisplayList } from './display-list.ts';

/** Rasteriser of display lists into a canvas. */
export interface FrameRenderer {
	readonly kind: 'webgl' | 'canvas2d';
	readonly canvas: HTMLCanvasElement;
	/** Whether `prepare` has run; until then frames are black. */
	readonly ready: boolean;
	/**
	 * Rasterises the glyphs once the faces are loaded. Returns the measured
	 * ring of the dive digit when the renderer draws the dive, otherwise null.
	 */
	prepare(doc: Document, resolved: ResolvedContent): RingGeometry | null;
	/** Sets the size in CSS pixels, the rendering resolution and the most instances per frame. */
	resize(width: number, height: number, pixelRatio: number, capacity: number): void;
	render(list: DisplayList): void;
	/** Releases every GPU or canvas resource. */
	dispose(): void;
}
