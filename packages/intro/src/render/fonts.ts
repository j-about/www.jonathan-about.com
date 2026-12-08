/**
 * Loads the three faces before glyphs are rasterised.
 *
 * When the page declares the faces (the website includes
 * `@jonathan-about/fonts/fonts.css`), `document.fonts.load` loads them. When
 * it does not, the face is registered from the package's file URL with the
 * FontFace API. A face that cannot be loaded is reported as a fallback: the
 * glyphs are then drawn with the next family of its stack.
 */
import type { FontRoleDefinition } from '@jonathan-about/fonts';
import { rainFont, terminalFont, traceFont } from '@jonathan-about/fonts';

export type FaceStatus = 'loaded' | 'fallback';

export interface FaceLoadResult {
	readonly terminal: FaceStatus;
	readonly rain: FaceStatus;
	readonly trace: FaceStatus;
}

/** Size used only to select the face; loading does not depend on it. */
const PROBE_SIZE_PX = 32;

function fontSpec(font: FontRoleDefinition): string {
	return `400 ${PROBE_SIZE_PX}px ${font.stack}`;
}

async function registerFromPackage(fontSet: FontFaceSet, font: FontRoleDefinition): Promise<void> {
	const file = font.files[0];
	if (file === undefined || typeof FontFace !== 'function') {
		throw new Error(`No file to load for ${font.family}.`);
	}
	const face = new FontFace(font.family, `url(${JSON.stringify(file.url)}) format("woff2")`, {
		weight: String(file.weight),
		style: file.style,
		display: font.display,
		unicodeRange: font.unicodeRange,
	});
	await face.load();
	fontSet.add(face);
}

async function loadFace(
	fontSet: FontFaceSet,
	font: FontRoleDefinition,
	sample: string,
): Promise<FaceStatus> {
	try {
		const faces = await fontSet.load(fontSpec(font), sample);
		if (faces.some((face) => face.family.replace(/["']/g, '') === font.family)) {
			return 'loaded';
		}
		await registerFromPackage(fontSet, font);
		return 'loaded';
	} catch {
		return 'fallback';
	}
}

/** Loads the faces with the characters the intro draws. */
export async function loadIntroFaces(
	doc: Document,
	samples: { readonly terminal: string; readonly rain: string; readonly trace: string },
): Promise<FaceLoadResult> {
	const fontSet = doc.fonts;
	const [terminal, rain, trace] = await Promise.all([
		loadFace(fontSet, terminalFont, samples.terminal),
		loadFace(fontSet, rainFont, samples.rain),
		loadFace(fontSet, traceFont, samples.trace),
	]);
	return { terminal, rain, trace };
}
