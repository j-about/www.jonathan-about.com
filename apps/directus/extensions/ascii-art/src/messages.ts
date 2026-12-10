/** Strings of the `ascii-art` interface, in the languages of the Studio. */
import type { Catalogue } from '@jonathan-about/studio';
import type { LineEnding } from './art.ts';

export interface AsciiArtMessages {
	readonly editorLabel: string;
	readonly size: (columns: number, rows: number) => string;
	readonly lineEnding: Readonly<Record<Exclude<LineEnding, 'none'>, string>>;
	readonly tabs: (count: number, tabSize: number) => string;
	readonly blankEdgeLines: (count: number) => string;
	readonly trailingWhitespace: string;
	readonly tooWideTitle: (columns: number, limit: number) => string;
	readonly tooWideBody: (width: number, height: number, lines: readonly number[]) => string;
	readonly previewCaption: (fontSizePx: number) => string;
	readonly previewRegion: string;
	readonly limitGuide: (limit: number) => string;
	readonly empty: string;
	readonly fontError: string;
}

const NBSP = '\u00a0';

function plural(count: number, one: string, other: string): string {
	return `${count}${NBSP}${count === 1 ? one : other}`;
}

export const catalogue: Catalogue<AsciiArtMessages> = {
	en: {
		editorLabel: 'ASCII art',
		size: (columns, rows) =>
			`${plural(columns, 'column', 'columns')} × ${plural(rows, 'row', 'rows')}`,
		lineEnding: {
			LF: 'LF line breaks',
			CRLF: 'CR LF line breaks',
			CR: 'CR line breaks',
			mixed: 'mixed line breaks',
		},
		tabs: (count, tabSize) =>
			`${plural(count, 'tab', 'tabs')}, each up to the next multiple of ${tabSize} columns`,
		blankEdgeLines: (count) =>
			`${plural(count, 'blank line', 'blank lines')} at the start or end, not drawn`,
		trailingWhitespace: 'whitespace at line ends, not drawn',
		tooWideTitle: (columns, limit) =>
			`${columns} columns wide: more than the ${limit} columns of the smallest screen`,
		tooWideBody: (width, height, lines) =>
			`On a ${width} × ${height} px screen the website shows the drawing smaller. ${
				lines.length === 1 ? 'Line' : 'Lines'
			} over the limit: ${lines.join(', ')}.`,
		previewCaption: (fontSizePx) => `Preview at the size of the website (${fontSizePx} px)`,
		previewRegion: 'Preview of the ASCII art',
		limitGuide: (limit) => `Limit of ${limit} columns`,
		empty: 'No drawing yet.',
		fontError: 'The terminal font could not be loaded: the preview uses a fallback face.',
	},
	fr: {
		editorLabel: 'Dessin ASCII',
		size: (columns, rows) =>
			`${plural(columns, 'colonne', 'colonnes')} × ${plural(rows, 'ligne', 'lignes')}`,
		lineEnding: {
			LF: 'sauts de ligne LF',
			CRLF: 'sauts de ligne CR LF',
			CR: 'sauts de ligne CR',
			mixed: 'sauts de ligne mélangés',
		},
		tabs: (count, tabSize) =>
			`${plural(count, 'tabulation', 'tabulations')}, chacune jusqu’au multiple de ${tabSize} colonnes suivant`,
		blankEdgeLines: (count) =>
			`${plural(count, 'ligne vide', 'lignes vides')} au début ou à la fin, non ${
				count === 1 ? 'dessinée' : 'dessinées'
			}`,
		trailingWhitespace: 'blancs en fin de ligne, non dessinés',
		tooWideTitle: (columns, limit) =>
			`${columns} colonnes de large${NBSP}: plus que les ${limit} colonnes du plus petit écran`,
		tooWideBody: (width, height, lines) =>
			`Sur un écran de ${width} × ${height} px, le site affiche le dessin en plus petit. ${
				lines.length === 1 ? 'Ligne' : 'Lignes'
			} au-delà de la limite${NBSP}: ${lines.join(', ')}.`,
		previewCaption: (fontSizePx) => `Aperçu à la taille du site (${fontSizePx} px)`,
		previewRegion: 'Aperçu du dessin ASCII',
		limitGuide: (limit) => `Limite de ${limit} colonnes`,
		empty: 'Aucun dessin pour l’instant.',
		fontError: `La police du terminal n’a pas pu être chargée${NBSP}: l’aperçu utilise une police de secours.`,
	},
};
