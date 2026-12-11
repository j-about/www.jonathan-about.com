import { describe, expect, it } from 'vitest';
import { introTitleLength } from './title.ts';

describe('introTitleLength', () => {
	it('counts the characters of the title, spaces between words included', () => {
		expect(introTitleLength('JONATHAN ABOUT')).toBe(14);
		expect(introTitleLength('ÉLODIE')).toBe(6);
	});

	it('leaves out the spaces around the title', () => {
		expect(introTitleLength('  NEO \t')).toBe(3);
		expect(introTitleLength('   ')).toBe(0);
	});

	it('counts a character outside the Basic Multilingual Plane once', () => {
		expect(introTitleLength('𝐀𝐁')).toBe(2);
	});
});
