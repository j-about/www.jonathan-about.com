import { terminalFont } from '@jonathan-about/fonts';
import { TERMINAL_COLOURS } from '@jonathan-about/shared/terminal';
import { describe, expect, it } from 'vitest';
import { fieldLabelOf } from '../../src/field.ts';
import { terminalStyle } from '../../src/terminal-style.ts';

describe('fieldLabelOf', () => {
	it('reads the name of the field the form shows', () => {
		expect(fieldLabelOf({ field: 'ascii_logo', name: 'Logo ASCII' })).toBe('Logo ASCII');
	});

	it.each([undefined, null, 'ascii_logo', {}, { name: '' }, { name: '   ' }, { name: 42 }])(
		'gives no name for %j',
		(fieldData) => {
			expect(fieldLabelOf(fieldData)).toBeNull();
		},
	);
});

describe('terminalStyle', () => {
	it('carries the colours, face and size of the website terminal', () => {
		expect(terminalStyle()).toEqual({
			'--ja-terminal-background': TERMINAL_COLOURS.background,
			'--ja-terminal-text': TERMINAL_COLOURS.text,
			'--ja-terminal-glow': TERMINAL_COLOURS.glow,
			'--ja-terminal-cursor': TERMINAL_COLOURS.cursor,
			'--ja-terminal-font-family': terminalFont.stack,
			'--ja-terminal-font-size': '16px',
			'--ja-terminal-text-shadow': `0 0 0.3em ${TERMINAL_COLOURS.glow}`,
		});
	});
});
