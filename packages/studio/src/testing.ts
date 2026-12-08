/**
 * Stand-ins for browser APIs that the unit-test DOM (happy-dom) lacks, for
 * the tests of the Studio extensions.
 */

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
