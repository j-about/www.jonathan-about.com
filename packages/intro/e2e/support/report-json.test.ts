import { describe, expect, it } from 'vitest';
import { reportJson } from './report-json.ts';

function lines(...text: string[]): string {
	return `${text.join('\n')}\n`;
}

describe('report JSON', () => {
	it('puts one member per line in objects and short arrays on one line', () => {
		expect(
			reportJson({ name: 'run', durations: [32, null, 16], tasks: [], nested: { empty: {} } }),
		).toBe(
			lines(
				'{',
				'\t"name": "run",',
				'\t"durations": [32, null, 16],',
				'\t"tasks": [],',
				'\t"nested": {',
				'\t\t"empty": {}',
				'\t}',
				'}',
			),
		);
	});

	it('keeps an array on one line when it ends within 100 columns, its comma included', () => {
		const text = 'x'.repeat(89);
		expect(reportJson({ k: [text] })).toBe(lines('{', `\t"k": ["${text}"]`, '}'));
		expect(reportJson({ k: [text], z: 1 })).toBe(
			lines('{', '\t"k": [', `\t\t"${text}"`, '\t],', '\t"z": 1', '}'),
		);
	});

	it('fills the lines of an array of numbers that does not fit on one line', () => {
		const long = Array.from({ length: 10 }, () => 1234567).join(', ');
		expect(reportJson({ k: [...Array(10).fill(1234567), 12345, 1, 2] })).toBe(
			lines('{', '\t"k": [', `\t\t${long}, 12345,`, '\t\t1, 2', '\t]', '}'),
		);
		expect(reportJson({ k: [...Array(10).fill(1234567), 123456, 1] })).toBe(
			lines('{', '\t"k": [', `\t\t${long},`, '\t\t123456, 1', '\t]', '}'),
		);
	});

	it('puts one element per line in other arrays that do not fit on one line', () => {
		const durations = Array.from({ length: 20 }, (_, index) => (index % 2 === 0 ? 16 : null));
		expect(reportJson({ durations })).toBe(
			lines(
				'{',
				'\t"durations": [',
				durations.map((duration) => `\t\t${duration}`).join(',\n'),
				'\t]',
				'}',
			),
		);
	});

	it('breaks the arrays that hold a non-empty object', () => {
		expect(
			reportJson({
				runs: [{ ms: 1 }],
				pairs: [[1, 2], [3]],
			}),
		).toBe(
			lines(
				'{',
				'\t"runs": [',
				'\t\t{',
				'\t\t\t"ms": 1',
				'\t\t}',
				'\t],',
				'\t"pairs": [[1, 2], [3]]',
				'}',
			),
		);
	});

	it('serialises values as JSON.stringify does, with exponents without a sign', () => {
		expect(
			reportJson({
				missing: undefined,
				notANumber: Number.NaN,
				large: 1e21,
				small: 1.5e-7,
				date: new Date(0),
			}),
		).toBe(
			lines(
				'{',
				'\t"notANumber": null,',
				'\t"large": 1e21,',
				'\t"small": 1.5e-7,',
				'\t"date": "1970-01-01T00:00:00.000Z"',
				'}',
			),
		);
		expect(reportJson([1, 2])).toBe(lines('[1, 2]'));
		expect(reportJson('text')).toBe(lines('"text"'));
	});

	it('rejects a value that has no JSON representation', () => {
		expect(() => reportJson(undefined)).toThrow(TypeError);
	});
});
