/**
 * Frame-rate overlay (`?fps`): small monospace text in the top-right
 * corner, hidden from assistive technologies, refreshed twice a second.
 */
import { cssRgb, paletteRgb } from '../colors.ts';

const REFRESH_MS = 500;

export class FpsOverlay {
	readonly element: HTMLDivElement;
	#frames = 0;
	#windowStart = Number.NaN;
	#renderer: string;

	constructor(doc: Document, renderer: string) {
		this.#renderer = renderer;
		this.element = doc.createElement('div');
		this.element.setAttribute('aria-hidden', 'true');
		Object.assign(this.element.style, {
			position: 'absolute',
			top: '8px',
			right: '8px',
			zIndex: '1',
			padding: '2px 6px',
			background: 'rgb(0 0 0 / 0.6)',
			color: cssRgb(paletteRgb.terminalCore),
			font: '12px/1.4 ui-monospace, monospace',
			pointerEvents: 'none',
			whiteSpace: 'pre',
		});
		this.element.textContent = `-- fps · ${renderer}`;
	}

	setRenderer(renderer: string): void {
		this.#renderer = renderer;
	}

	/** Counts a frame drawn at `nowMs` and refreshes the text at most twice a second. */
	frame(nowMs: number): void {
		if (Number.isNaN(this.#windowStart)) {
			this.#windowStart = nowMs;
		}
		this.#frames += 1;
		const elapsed = nowMs - this.#windowStart;
		if (elapsed >= REFRESH_MS) {
			const fps = (this.#frames * 1000) / elapsed;
			this.element.textContent = `${fps.toFixed(0)} fps · ${this.#renderer}`;
			this.#frames = 0;
			this.#windowStart = nowMs;
		}
	}

	/** Restarts the measurement, for example after the tab was hidden. */
	reset(): void {
		this.#frames = 0;
		this.#windowStart = Number.NaN;
	}

	dispose(): void {
		this.element.remove();
	}
}
