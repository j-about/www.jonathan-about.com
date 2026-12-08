/// <reference path="./inline-assets.d.ts" />
/**
 * Terminal face of the website (Courier Prime subset) for the previews of
 * the Studio extensions.
 *
 * The Studio serves an app extension as a single script, with no other file
 * next to it, so the WOFF2 file is bundled into the script as a `data:` URL.
 * Its bytes are decoded and registered through the CSS Font Loading API: a
 * face built from bytes makes no request, so the Studio's Content-Security-
 * Policy `font-src` directive does not apply to it.
 */
import { terminalFont } from '@jonathan-about/fonts';
import terminalFontDataUrl from '@jonathan-about/fonts/files/terminal-courier-prime-400.woff2?inline';

/** Error raised when the bundled terminal face cannot be decoded or registered. */
export class TerminalFontError extends Error {
	override readonly name = 'TerminalFontError';
}

/** The part of `FontFace` the registration uses. */
export interface LoadableFace {
	readonly family: string;
	readonly loaded: Promise<unknown>;
	load(): Promise<unknown>;
}

/** The part of `FontFaceSet` the registration uses. */
export interface FontRegistry<Face extends LoadableFace> {
	add(font: Face): unknown;
	[Symbol.iterator](): Iterator<Face>;
}

export type FontFaceFactory<Face extends LoadableFace> = (
	family: string,
	source: ArrayBuffer,
	descriptors: FontFaceDescriptors,
) => Face;

const BASE64_DATA_URL = /^data:[^,;]+;base64,([A-Za-z0-9+/]+={0,2})$/;

/** Bytes of a base64 `data:` URL. */
export function decodeDataUrl(dataUrl: string): Uint8Array<ArrayBuffer> {
	const match = BASE64_DATA_URL.exec(dataUrl);
	const payload = match?.[1];
	if (payload === undefined) {
		throw new TerminalFontError('The bundled terminal font is not a base64 data URL.');
	}
	const binary = atob(payload);
	const bytes = new Uint8Array(binary.length);
	for (let index = 0; index < binary.length; index += 1) {
		bytes[index] = binary.charCodeAt(index);
	}
	return bytes;
}

/** Descriptors of the terminal face, as `fonts.css` declares it on the website. */
export function terminalFontDescriptors(): FontFaceDescriptors {
	const [file] = terminalFont.files;
	if (file === undefined) {
		throw new TerminalFontError('The terminal font has no file.');
	}
	return {
		weight: String(file.weight),
		style: file.style,
		display: terminalFont.display,
		unicodeRange: terminalFont.unicodeRange,
	};
}

/**
 * Registers the terminal face, decoded from `dataUrl`, in `registry` once:
 * when a face of the terminal family is already there, from this bundle or
 * from another extension, it waits for that face instead. Resolves when the
 * face is ready to draw.
 */
export async function registerTerminalFontIn<Face extends LoadableFace>(
	registry: FontRegistry<Face>,
	createFace: FontFaceFactory<Face>,
	dataUrl: string,
): Promise<void> {
	const quotedFamily = `"${terminalFont.family}"`;
	let registered: Face | undefined;
	for (const face of registry) {
		if (face.family === terminalFont.family || face.family === quotedFamily) {
			registered = face;
			break;
		}
	}
	try {
		if (registered !== undefined) {
			await registered.loaded;
			return;
		}
		const face = createFace(
			terminalFont.family,
			decodeDataUrl(dataUrl).buffer,
			terminalFontDescriptors(),
		);
		registry.add(face);
		await face.load();
	} catch (cause) {
		throw cause instanceof TerminalFontError
			? cause
			: new TerminalFontError('The terminal font could not be decoded.', { cause });
	}
}

/** Registers the bundled terminal face in the document's font set. */
export function registerTerminalFont(): Promise<void> {
	return registerTerminalFontIn(
		document.fonts,
		(family, source, descriptors) => new FontFace(family, source, descriptors),
		terminalFontDataUrl,
	);
}
