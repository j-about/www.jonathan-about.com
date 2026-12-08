/**
 * Device adaptation: how many rain columns to draw and at what resolution
 * to render, from the viewport and the hints the browser exposes.
 */

export interface Viewport {
	/** CSS pixels. */
	readonly width: number;
	readonly height: number;
	readonly devicePixelRatio: number;
	/** Whether the primary pointer is coarse (touch screens). */
	readonly coarsePointer: boolean;
	/** `navigator.hardwareConcurrency`, or null when unknown. */
	readonly hardwareConcurrency: number | null;
	/** `navigator.deviceMemory` in GiB, or null when unknown. */
	readonly deviceMemory: number | null;
}

export type DeviceTier = 'desktop' | 'mobile' | 'low';

export interface DeviceProfile {
	readonly tier: DeviceTier;
	/** Ratio of rendered pixels to CSS pixels. */
	readonly pixelRatio: number;
	/** Multiplier of the number of rain columns (1 on desktop). */
	readonly rainDensity: number;
}

/** Smallest side, in CSS pixels, below which a screen is treated as a phone. */
const SMALL_SCREEN_PX = 600;
const MAX_PIXEL_RATIO: Readonly<Record<DeviceTier, number>> = {
	desktop: 1.5,
	mobile: 1,
	low: 1,
};
const RAIN_DENSITY: Readonly<Record<DeviceTier, number>> = {
	desktop: 1,
	mobile: 0.8,
	low: 0.75,
};
/** Upper bound of rendered pixels per frame, about 2560 × 1640. */
const MAX_RENDERED_PIXELS = 4_200_000;
/** Devices with at most this many logical cores or GiB of memory get the low tier. */
const LOW_END_CORES = 2;
const LOW_END_MEMORY_GIB = 2;

export function deviceTier(viewport: Viewport): DeviceTier {
	const lowEnd =
		(viewport.hardwareConcurrency !== null && viewport.hardwareConcurrency <= LOW_END_CORES) ||
		(viewport.deviceMemory !== null && viewport.deviceMemory <= LOW_END_MEMORY_GIB);
	if (lowEnd) {
		return 'low';
	}
	if (viewport.coarsePointer || Math.min(viewport.width, viewport.height) < SMALL_SCREEN_PX) {
		return 'mobile';
	}
	return 'desktop';
}

export function deviceProfile(viewport: Viewport): DeviceProfile {
	const tier = deviceTier(viewport);
	const area = Math.max(1, viewport.width * viewport.height);
	const pixelRatio = Math.max(
		0.5,
		Math.min(
			viewport.devicePixelRatio > 0 ? viewport.devicePixelRatio : 1,
			MAX_PIXEL_RATIO[tier],
			Math.sqrt(MAX_RENDERED_PIXELS / area),
		),
	);
	return { tier, pixelRatio, rainDensity: RAIN_DENSITY[tier] };
}

interface NavigatorHints {
	readonly hardwareConcurrency?: number;
	readonly deviceMemory?: number;
}

/** Reads the viewport of a browser window. */
export function readViewport(win: Window, width: number, height: number): Viewport {
	const hints: NavigatorHints = win.navigator;
	const cores = hints.hardwareConcurrency;
	const memory = hints.deviceMemory;
	return {
		width,
		height,
		devicePixelRatio: win.devicePixelRatio,
		coarsePointer: win.matchMedia('(pointer: coarse)').matches,
		hardwareConcurrency: typeof cores === 'number' && cores > 0 ? cores : null,
		deviceMemory: typeof memory === 'number' && memory > 0 ? memory : null,
	};
}
