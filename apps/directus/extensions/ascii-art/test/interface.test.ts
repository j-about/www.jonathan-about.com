import { ASCII_ART_LINE_HEIGHT, drawnArt, TAB_SIZE } from '@jonathan-about/shared/terminal';
import { studioComponents } from '@jonathan-about/studio/components';
import { type FakeFontLoading, installFakeFontLoading } from '@jonathan-about/studio/testing';
import { flushPromises, mount, type VueWrapper } from '@vue/test-utils';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createI18n } from 'vue-i18n';
import AsciiArt from '../src/interface.vue';
import { SEEDED_LOGO_SHA256, seededLogo, sha256Hex } from './seed.ts';

/** Props the Studio form passes to the interface. */
type InterfaceProps = {
	value?: string | null;
	disabled?: boolean;
	fieldData?: unknown;
};

let fontLoading: FakeFontLoading;
let wrapper: VueWrapper | undefined;

function mountInterface(props: InterfaceProps, locale = 'en-US'): VueWrapper {
	wrapper = mount(AsciiArt, {
		props,
		global: {
			plugins: [createI18n({ legacy: false, locale })],
			components: studioComponents,
		},
	});
	return wrapper;
}

function editor(view: VueWrapper): HTMLTextAreaElement {
	const element = view.get('[data-testid="ascii-art-editor"]').element;
	if (!(element instanceof HTMLTextAreaElement)) {
		throw new Error('The editor is not a textarea.');
	}
	return element;
}

/** Values the interface emitted, in order. */
function emittedValues(view: VueWrapper): unknown[] {
	return (view.emitted('input') ?? []).map(([value]) => value);
}

/** Types `text` into the editor the way the browser does: the value changes, then `input` fires. */
async function type(view: VueWrapper, text: string): Promise<void> {
	editor(view).value = text;
	await view.get('[data-testid="ascii-art-editor"]').trigger('input');
}

beforeEach(() => {
	fontLoading = installFakeFontLoading();
});

afterEach(() => {
	wrapper?.unmount();
	wrapper = undefined;
	fontLoading.restore();
});

describe('ascii-art interface', () => {
	it('shows the stored drawing in the editor, and in the preview as the website draws it', async () => {
		const view = mountInterface({ value: seededLogo });
		await flushPromises();
		expect(editor(view).value).toBe(seededLogo);
		expect(view.get('[data-testid="ascii-art-preview"]').element.textContent).toBe(
			drawnArt(seededLogo).lines.join('\n'),
		);
		expect(emittedValues(view)).toEqual([]);
	});

	it('previews the drawing without whitespace at line ends and blank lines around it', () => {
		const view = mountInterface({ value: '\n \n /\\  \n\t( o )\t\n\n' });
		expect(view.get('[data-testid="ascii-art-preview"]').element.textContent).toBe(' /\\\n\t( o )');
		expect(view.get('[data-testid="ascii-art-size"]').text()).toBe(
			'13\u00a0columns × 2\u00a0rows · LF line breaks · 1\u00a0tab, each up to the next multiple of 8 columns · 3\u00a0blank lines at the start or end, not drawn · whitespace at line ends, not drawn',
		);
	});

	it('shows no drawing for blank text, as the website', () => {
		const view = mountInterface({ value: ' \n\t\n' });
		expect(view.find('[data-testid="ascii-art-preview"]').exists()).toBe(false);
		expect(view.get('[data-testid="ascii-art-screen"]').text()).toBe('No drawing yet.');
	});

	it('emits the typed text byte for byte, starting from the seeded logo', async () => {
		const view = mountInterface({ value: null });
		await type(view, seededLogo);
		const [emitted] = emittedValues(view);
		expect(emitted).toBe(seededLogo);
		expect(typeof emitted === 'string' && (await sha256Hex(emitted))).toBe(SEEDED_LOGO_SHA256);
		expect(new TextEncoder().encode(String(emitted))).toEqual(new TextEncoder().encode(seededLogo));
	});

	it('keeps tabs, leading and trailing spaces and blank lines as typed', async () => {
		const typed = '\n  \t/\\_/\\  \n\t( o.o )\t\n   > ^ <   \n\n';
		const view = mountInterface({ value: 'old' });
		await type(view, typed);
		expect(emittedValues(view)).toEqual([typed]);
	});

	it('writes CR LF line breaks back when the stored drawing uses them', async () => {
		const stored = 'ab \r\ncd\r\n';
		const view = mountInterface({ value: stored });
		expect(editor(view).value).toBe('ab \ncd\n');
		await type(view, 'ab \ncd e\n');
		expect(emittedValues(view)).toEqual(['ab \r\ncd e\r\n']);
	});

	it('previews the drawing with the row height and the tab stops of the website', () => {
		const view = mountInterface({ value: '\tab\ncd' });
		const preview = view.get('[data-testid="ascii-art-preview"]').element;
		const textarea = editor(view);
		if (!(preview instanceof HTMLElement)) {
			throw new Error('The preview is not an HTML element.');
		}
		expect(preview.style.lineHeight).toBe(String(ASCII_ART_LINE_HEIGHT));
		expect(preview.style.tabSize).toBe(String(TAB_SIZE));
		expect(textarea.style.tabSize).toBe(String(TAB_SIZE));
	});

	it('emits null when the editor is emptied', async () => {
		const view = mountInterface({ value: seededLogo });
		await type(view, '');
		expect(emittedValues(view)).toEqual([null]);
	});

	it('counts the columns and rows of the drawing', async () => {
		const view = mountInterface({ value: seededLogo });
		expect(view.get('[data-testid="ascii-art-size"]').text()).toBe(
			'34\u00a0columns × 18\u00a0rows · LF line breaks · whitespace at line ends, not drawn',
		);
		await view.setProps({ value: 'ab\tc' });
		expect(view.get('[data-testid="ascii-art-size"]').text()).toBe(
			'9\u00a0columns × 1\u00a0row · 1\u00a0tab, each up to the next multiple of 8 columns',
		);
	});

	it('does not warn for a drawing of 36 columns', () => {
		const view = mountInterface({ value: 'x'.repeat(36) });
		expect(view.find('[data-testid="ascii-art-warning"]').exists()).toBe(false);
	});

	it('does not warn for whitespace past 36 columns, which the website does not draw', () => {
		const view = mountInterface({ value: `${'x'.repeat(30)}${' '.repeat(20)}\n` });
		expect(view.find('[data-testid="ascii-art-warning"]').exists()).toBe(false);
	});

	it('names the lines over the limit as the editor numbers them', () => {
		const view = mountInterface({ value: ['', '', 'x', 'x'.repeat(37)].join('\n') });
		expect(view.get('[data-testid="ascii-art-warning"]').text()).toContain(
			'Line over the limit: 4.',
		);
	});

	it('warns when the drawing is wider than 36 columns and names the lines', () => {
		const view = mountInterface({ value: ['x'.repeat(10), 'x'.repeat(37)].join('\n') });
		const warning = view.get('[data-testid="ascii-art-warning"]');
		expect(warning.text()).toContain(
			'37 columns wide: more than the 36 columns of the smallest screen',
		);
		expect(warning.text()).toContain('On a 320 × 568 px screen');
		expect(warning.text()).toContain('Line over the limit: 2.');
		const describedBy = editor(view).getAttribute('aria-describedby') ?? '';
		expect(describedBy.split(' ')).toContain(warning.attributes('id'));
		expect(warning.element.parentElement?.getAttribute('role')).toBe('status');
	});

	it('speaks French in the French Studio', () => {
		const view = mountInterface({ value: 'x'.repeat(40) }, 'fr-FR');
		expect(view.get('[data-testid="ascii-art-size"]').text()).toBe(
			'40\u00a0colonnes × 1\u00a0ligne',
		);
		const trimmed = mountInterface({ value: '\nab \n\n' }, 'fr-FR');
		expect(trimmed.get('[data-testid="ascii-art-size"]').text()).toBe(
			'2\u00a0colonnes × 1\u00a0ligne · sauts de ligne LF · 2\u00a0lignes vides au début ou à la fin, non dessinées · blancs en fin de ligne, non dessinés',
		);
		expect(view.get('[data-testid="ascii-art-warning"]').text()).toContain(
			'plus que les 36 colonnes du plus petit écran',
		);
	});

	it('labels the editor with the field name the form shows', () => {
		const view = mountInterface({ value: null, fieldData: { name: 'Logo ASCII' } });
		expect(editor(view).getAttribute('aria-label')).toBe('Logo ASCII');
	});

	it('disables the editor when the field is read-only', () => {
		const view = mountInterface({ value: seededLogo, disabled: true });
		expect(editor(view).disabled).toBe(true);
	});

	it('registers the terminal face once for the preview', async () => {
		mountInterface({ value: seededLogo });
		await flushPromises();
		expect(fontLoading.faces.map((face) => face.family)).toEqual(['Courier Prime']);
		const [face] = fontLoading.faces;
		expect(face?.descriptors.display).toBe('swap');
		const source = face?.source;
		expect(source instanceof ArrayBuffer && new TextDecoder().decode(source.slice(0, 4))).toBe(
			'wOF2',
		);
	});

	it('makes the preview a keyboard-scrollable region named by its caption', () => {
		const view = mountInterface({ value: seededLogo });
		const screen = view.get('[data-testid="ascii-art-screen"]');
		expect(screen.attributes('tabindex')).toBe('0');
		expect(screen.element.tagName).toBe('SECTION');
		const caption = view.get(`#${CSS.escape(screen.attributes('aria-labelledby') ?? '')}`);
		expect(caption.text()).toBe('Preview at the size of the website (16 px)');
	});
});
