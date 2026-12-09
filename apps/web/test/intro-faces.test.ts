import { rainFont, traceFont } from '@jonathan-about/fonts';
import { describe, expect, it } from 'vitest';
import { INTRO_FACE_FAMILIES } from '../app/lib/intro-faces.ts';

describe('INTRO_FACE_FAMILIES', () => {
	it('names the rain and trace faces of the fonts package', () => {
		expect(INTRO_FACE_FAMILIES).toEqual([rainFont.family, traceFont.family]);
	});
});
