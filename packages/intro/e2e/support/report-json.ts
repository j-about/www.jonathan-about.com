/**
 * JSON text of the measurement reports, laid out as Biome formats JSON with
 * the settings of the repository, so that a report passes `biome ci` as it is
 * written: tabs two columns wide and lines of at most 100 columns. A
 * non-empty object takes one member per line. An array stays on one line
 * when it fits there and holds no non-empty object; otherwise it takes one
 * element per line or, when it holds only numbers, fills its lines. Number
 * exponents have no `+` sign. Widths count one column per code point.
 */

type Primitive = null | boolean | number | string;
type Json = Primitive | Json[] | { [key: string]: Json };

const LINE_WIDTH = 100;
const TAB_WIDTH = 2;

/** `value` as `JSON.stringify` serialises it, in that layout, with a final newline. */
export function reportJson(value: unknown): string {
	const text = JSON.stringify(value);
	if (text === undefined) {
		throw new TypeError('The value has no JSON representation.');
	}
	return `${layOut(JSON.parse(text) as Json, 0, 0, 0)}\n`;
}

/**
 * `value` at nesting `depth`, starting at `column`, followed on its line by
 * `after` columns of punctuation.
 */
function layOut(value: Json, depth: number, column: number, after: number): string {
	if (Array.isArray(value)) {
		return layOutArray(value, depth, column, after);
	}
	if (value !== null && typeof value === 'object') {
		return layOutObject(value, depth);
	}
	return primitiveText(value);
}

function layOutObject(object: { [key: string]: Json }, depth: number): string {
	const members = Object.entries(object);
	if (members.length === 0) {
		return '{}';
	}
	const indent = '\t'.repeat(depth + 1);
	const lines = members.map(([key, member], index) => {
		const name = `${JSON.stringify(key)}: `;
		const comma = separator(index, members.length);
		const column = (depth + 1) * TAB_WIDTH + width(name);
		return `${indent}${name}${layOut(member, depth + 1, column, comma.length)}${comma}`;
	});
	return `{\n${lines.join('\n')}\n${'\t'.repeat(depth)}}`;
}

function layOutArray(elements: Json[], depth: number, column: number, after: number): string {
	const flat = flatText(elements);
	if (flat !== undefined && column + width(flat) + after <= LINE_WIDTH) {
		return flat;
	}
	const indent = '\t'.repeat(depth + 1);
	const end = `\n${'\t'.repeat(depth)}]`;
	if (elements.every((element): element is number => typeof element === 'number')) {
		const lines = fill(
			elements.map((element, index) => primitiveText(element) + separator(index, elements.length)),
			(depth + 1) * TAB_WIDTH,
		);
		return `[\n${indent}${lines.join(`\n${indent}`)}${end}`;
	}
	const lines = elements.map((element, index) => {
		const comma = separator(index, elements.length);
		return `${indent}${layOut(element, depth + 1, (depth + 1) * TAB_WIDTH, comma.length)}${comma}`;
	});
	return `[\n${lines.join('\n')}${end}`;
}

/** `value` on one line, or `undefined` when it holds a non-empty object. */
function flatText(value: Json): string | undefined {
	if (Array.isArray(value)) {
		const elements = value.map(flatText);
		return elements.every((element): element is string => element !== undefined)
			? `[${elements.join(', ')}]`
			: undefined;
	}
	if (value !== null && typeof value === 'object') {
		return Object.keys(value).length === 0 ? '{}' : undefined;
	}
	return primitiveText(value);
}

function primitiveText(value: Primitive): string {
	const text = JSON.stringify(value);
	return typeof value === 'number' ? text.replace('e+', 'e') : text;
}

/**
 * Lines of `items` separated by spaces, starting at column `indentWidth`: an
 * item goes on the line of the previous one when it ends within the width.
 */
function fill(items: readonly string[], indentWidth: number): string[] {
	const lines: string[] = [];
	let line = '';
	for (const item of items) {
		if (line === '') {
			line = item;
		} else if (indentWidth + width(line) + 1 + width(item) <= LINE_WIDTH) {
			line = `${line} ${item}`;
		} else {
			lines.push(line);
			line = item;
		}
	}
	lines.push(line);
	return lines;
}

function separator(index: number, count: number): string {
	return index < count - 1 ? ',' : '';
}

function width(text: string): number {
	return [...text].length;
}
