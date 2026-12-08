/**
 * Stand-ins for browser APIs that the unit-test DOM (happy-dom) lacks or
 * does not let a test drive, for the tests of the Studio extensions.
 */
import { REDUCED_MOTION_QUERY } from './reduced-motion.ts';

/** Face created through the fake `FontFace` constructor. */
export interface FakeFontFace {
	readonly family: string;
	readonly source: ArrayBuffer | string;
	readonly descriptors: FontFaceDescriptors;
	readonly loaded: Promise<FakeFontFace>;
	load(): Promise<FakeFontFace>;
}

export interface FakeFontLoading {
	/** Faces added to `document.fonts`, in order. */
	readonly faces: readonly FakeFontFace[];
	/** Puts back the `FontFace` and `document.fonts` found at installation. */
	restore(): void;
}

/**
 * Installs a `FontFace` constructor and a `document.fonts` set whose faces
 * load at once, so that components registering the terminal face can mount.
 */
export function installFakeFontLoading(): FakeFontLoading {
	const faces: FakeFontFace[] = [];
	const previousFontFace = Object.getOwnPropertyDescriptor(globalThis, 'FontFace');
	const previousFonts = Object.getOwnPropertyDescriptor(document, 'fonts');

	function createFace(
		family: string,
		source: ArrayBuffer | string,
		descriptors: FontFaceDescriptors = {},
	): FakeFontFace {
		const face: FakeFontFace = {
			family,
			source,
			descriptors,
			get loaded() {
				return Promise.resolve(face);
			},
			load: () => Promise.resolve(face),
		};
		return face;
	}

	Object.defineProperty(globalThis, 'FontFace', {
		configurable: true,
		writable: true,
		value: function FontFace(
			family: string,
			source: ArrayBuffer | string,
			descriptors?: FontFaceDescriptors,
		) {
			return createFace(family, source, descriptors);
		},
	});
	Object.defineProperty(document, 'fonts', {
		configurable: true,
		value: {
			add(face: FakeFontFace) {
				faces.push(face);
			},
			[Symbol.iterator]: () => faces[Symbol.iterator](),
		},
	});

	return {
		faces,
		restore() {
			if (previousFontFace === undefined) {
				Reflect.deleteProperty(globalThis, 'FontFace');
			} else {
				Object.defineProperty(globalThis, 'FontFace', previousFontFace);
			}
			if (previousFonts === undefined) {
				Reflect.deleteProperty(document, 'fonts');
			} else {
				Object.defineProperty(document, 'fonts', previousFonts);
			}
		},
	};
}

/** A media query list whose `matches` the test sets, firing `change` like a browser. */
class FakeMediaQueryList extends EventTarget implements MediaQueryList {
	onchange: MediaQueryList['onchange'] = null;
	readonly media: string;
	matches: boolean;

	constructor(media: string, matches: boolean) {
		super();
		this.media = media;
		this.matches = matches;
	}

	addListener(): void {}

	removeListener(): void {}

	update(matches: boolean): void {
		this.matches = matches;
		const event = new Event('change');
		Object.defineProperty(event, 'matches', { value: matches });
		this.dispatchEvent(event);
	}
}

export interface FakeMediaQueries {
	/** Queries passed to `matchMedia`, in order. */
	readonly queries: readonly string[];
	/** Sets whether reduced motion is requested, firing `change` on the lists already created. */
	setReducedMotion(reduced: boolean): void;
	/** Puts back the `matchMedia` found at installation. */
	restore(): void;
}

/**
 * Installs a `matchMedia` that answers the reduced-motion query with
 * `reducedMotion` and every other query with `false`.
 */
export function installFakeMediaQueries(reducedMotion: boolean): FakeMediaQueries {
	const lists: FakeMediaQueryList[] = [];
	const queries: string[] = [];
	let reduced = reducedMotion;
	const previous = Object.getOwnPropertyDescriptor(window, 'matchMedia');
	Object.defineProperty(window, 'matchMedia', {
		configurable: true,
		writable: true,
		value: (query: string): MediaQueryList => {
			queries.push(query);
			const list = new FakeMediaQueryList(query, query === REDUCED_MOTION_QUERY && reduced);
			lists.push(list);
			return list;
		},
	});
	return {
		queries,
		setReducedMotion(next) {
			reduced = next;
			for (const list of lists) {
				if (list.media === REDUCED_MOTION_QUERY) {
					list.update(next);
				}
			}
		},
		restore() {
			if (previous === undefined) {
				Reflect.deleteProperty(window, 'matchMedia');
			} else {
				Object.defineProperty(window, 'matchMedia', previous);
			}
		},
	};
}
