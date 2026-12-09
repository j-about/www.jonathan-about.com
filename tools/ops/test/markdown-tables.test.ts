import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..', '..');

/** The Markdown files of the repository documentation: the root files and everything under `docs/`. */
function documentationFiles(): string[] {
	const root = readdirSync(repoRoot)
		.filter((name) => name.endsWith('.md'))
		.map((name) => join(repoRoot, name));
	const docs = readdirSync(join(repoRoot, 'docs'), { recursive: true, encoding: 'utf8' })
		.filter((name) => name.endsWith('.md'))
		.map((name) => join(repoRoot, 'docs', name));
	return [...root, ...docs].sort();
}

/**
 * Number of cells of a table row as GitHub Flavored Markdown counts them: every
 * pipe not escaped with a backslash separates two cells, inside code spans too.
 */
function cellCount(row: string): number {
	const inner = row
		.trim()
		.replace(/^\|/, '')
		.replace(/(?<!\\)\|$/, '');
	return inner.split(/(?<!\\)\|/).length;
}

interface TableProblem {
	readonly file: string;
	readonly line: number;
	readonly cells: number;
	readonly expected: number;
}

/** Rows whose cell count differs from the header row of their table, outside fenced code blocks. */
function tableProblems(file: string): TableProblem[] {
	const lines = readFileSync(file, 'utf8').split('\n');
	const problems: TableProblem[] = [];
	let fenced = false;
	let expected: number | null = null;
	lines.forEach((line, index) => {
		if (line.trimStart().startsWith('```')) {
			fenced = !fenced;
			expected = null;
			return;
		}
		if (fenced || !line.trimStart().startsWith('|')) {
			expected = null;
			return;
		}
		const cells = cellCount(line);
		if (expected === null) {
			expected = cells;
		} else if (cells !== expected) {
			problems.push({ file: relative(repoRoot, file), line: index + 1, cells, expected });
		}
	});
	return problems;
}

describe('Markdown tables of the documentation', () => {
	it('count cells as GitHub does, escaped pipes included', () => {
		expect(cellCount('| `<title>` | `seo_title` is `<title> | Jonathan About`. |')).toBe(3);
		expect(cellCount('| `<title>` | `seo_title` is `<title> \\| Jonathan About`. |')).toBe(2);
	});

	it('give every row as many cells as its header', () => {
		const files = documentationFiles();
		expect(files.length).toBeGreaterThan(0);
		expect(files.flatMap((file) => tableProblems(file))).toEqual([]);
	});
});
