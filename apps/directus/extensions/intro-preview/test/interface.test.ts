import { studioComponents } from '@jonathan-about/studio/components';
import {
	type FakeFontLoading,
	type FakeMediaQueries,
	installFakeFontLoading,
	installFakeMediaQueries,
} from '@jonathan-about/studio/testing';
import { flushPromises, mount, type VueWrapper } from '@vue/test-utils';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { nextTick, type Ref, ref } from 'vue';
import { createI18n } from 'vue-i18n';
import IntroPreview from '../src/interface.vue';
import type { ProfileApi } from '../src/profile.ts';
import { SEEDED, seededFullName, seededIntroValues } from './seed.ts';

const studio = vi.hoisted(() => {
	type Get = ProfileApi['get'];
	const requests: string[] = [];
	let answer: () => ReturnType<Get> = () => Promise.reject(new Error('No answer set.'));
	const api: ProfileApi = {
		get(url) {
			requests.push(url);
			return answer();
		},
	};
	return {
		api,
		requests,
		answerWith(next: () => ReturnType<Get>) {
			answer = next;
		},
	};
});

vi.mock('@directus/extensions-sdk', () => ({
	useApi: () => studio.api,
	defineInterface: <Config>(config: Config): Config => config,
}));

/** No-break space, before French colons. */
const NBSP = '\u00a0';
/** Narrow no-break space, in French numbers and units. */
const NNBSP = '\u202f';

let fontLoading: FakeFontLoading;
let mediaQueries: FakeMediaQueries | undefined;
let wrapper: VueWrapper | undefined;

interface MountOptions {
	readonly values?: Record<string, unknown>;
	readonly locale?: string;
	readonly reducedMotion?: boolean;
}

async function mountPreview(options: MountOptions = {}): Promise<{
	view: VueWrapper;
	values: Ref<Record<string, unknown>>;
}> {
	mediaQueries = installFakeMediaQueries(options.reducedMotion ?? false);
	const values = ref(options.values ?? seededIntroValues());
	wrapper = mount(IntroPreview, {
		global: {
			plugins: [createI18n({ legacy: false, locale: options.locale ?? 'en-US' })],
			components: studioComponents,
			provide: { values },
		},
	});
	await flushPromises();
	return { view: wrapper, values };
}

function text(view: VueWrapper, testId: string): string {
	return view.get(`[data-testid="${testId}"]`).text();
}

function button(view: VueWrapper, testId: string): HTMLButtonElement {
	const element = view.get(`[data-testid="${testId}"] button`).element;
	if (!(element instanceof HTMLButtonElement)) {
		throw new Error(`${testId} has no button.`);
	}
	return element;
}

async function click(view: VueWrapper, testId: string): Promise<void> {
	await view.get(`[data-testid="${testId}"] button`).trigger('click');
}

/** Letters of the title on screen, gaps as spaces, hidden letters as `_`. */
function titleOnScreen(view: VueWrapper): string {
	return view
		.findAll('[data-testid="intro-preview-title"] .cell')
		.map((cell) => (cell.classes('hidden') ? '_' : cell.text() || ' '))
		.join('');
}

/** Moves the fake clock by `ms` and lets Vue render. */
async function advance(ms: number): Promise<void> {
	vi.advanceTimersByTime(ms);
	await nextTick();
}

beforeEach(() => {
	fontLoading = installFakeFontLoading();
	studio.requests.length = 0;
	studio.answerWith(() => Promise.resolve({ data: { data: { full_name: seededFullName } } }));
});

afterEach(() => {
	wrapper?.unmount();
	wrapper = undefined;
	vi.useRealTimers();
	mediaQueries?.restore();
	mediaQueries = undefined;
	fontLoading.restore();
});

/** Edits that make the timings invalid, with the notice text in each language. */
const TIMING_PROBLEMS: readonly {
	readonly edit: Record<string, unknown>;
	readonly english: string;
	readonly french: string;
}[] = [
	{
		edit: { phase3_letters_in_start_ms: 3000 },
		english:
			'First letter appears at (3,000 ms) comes after Last letter appears at (1,600 ms): lower the first value or raise the second.',
		french: `Première lettre à (3${NNBSP}000${NNBSP}ms) vient après Dernière lettre à (1${NNBSP}600${NNBSP}ms)${NBSP}: diminuez la première valeur ou augmentez la seconde.`,
	},
	{
		edit: { phase8_peak_ms: 9000 },
		english:
			'Tunnel peak at (9,000 ms) comes after the end of phase 8, which lasts 6,700 ms: enter at most 6,700 ms, or lengthen phase 8.',
		french: `Pic du tunnel à (9${NNBSP}000${NNBSP}ms) dépasse la fin de la phase 8, qui dure 6${NNBSP}700${NNBSP}ms${NBSP}: saisissez au plus 6${NNBSP}700${NNBSP}ms, ou allongez la phase 8.`,
	},
	{
		edit: { cursor_blink_half_period_ms: 0 },
		english: 'Cursor blink half period: enter a whole number of milliseconds, 1 or more.',
		french: `Demi-période du clignotement${NBSP}: saisissez un nombre entier de millisecondes, 1 ou plus.`,
	},
	{
		edit: { phase6_cuts: [{ offset_ms: 5400 }, { offset_ms: 7900 }, { offset_ms: 6000 }] },
		english:
			'Phase 6 cut 2 (7,900 ms) comes after Phase 6 cut 3 (6,000 ms): lower the first value or raise the second.',
		french: `Coupe 2 de la phase 6 (7${NNBSP}900${NNBSP}ms) vient après Coupe 3 de la phase 6 (6${NNBSP}000${NNBSP}ms)${NBSP}: diminuez la première valeur ou augmentez la seconde.`,
	},
	{
		edit: { boot_messages: [{ text: 'Wake up', char_interval_ms: 20, hold_ms: -5 }] },
		english: 'Boot message 1, Hold (ms): enter a whole number of milliseconds, 0 or more.',
		french: `Message de démarrage 1, Maintien (ms)${NBSP}: saisissez un nombre entier de millisecondes, 0 ou plus.`,
	},
];

describe('intro-preview interface', () => {
	it('titles the preview with the profile name in capitals when the Title field is empty', async () => {
		const { view } = await mountPreview();
		expect(studio.requests).toEqual(['/items/profile']);
		expect(text(view, 'intro-preview-title-text')).toBe('JONATHAN ABOUT');
		expect(titleOnScreen(view)).toBe('J O N A T H A N   A B O U T');
		expect(text(view, 'intro-preview-status')).toBe('Ready to play.');
	});

	it('titles the preview with the Title field, as typed and before saving', async () => {
		const { view, values } = await mountPreview();
		values.value = { ...values.value, title_text: 'Neo' };
		await nextTick();
		expect(text(view, 'intro-preview-title-text')).toBe('Neo');
		expect(titleOnScreen(view)).toBe('N e o');
	});

	it('replays phases 3 to 5 with the timings of the form', async () => {
		const { view } = await mountPreview();
		vi.useFakeTimers();
		await click(view, 'intro-preview-play');
		expect(button(view, 'intro-preview-play').textContent?.trim()).toBe('Pause');

		const toLocal = (absoluteMs: number) => absoluteMs - SEEDED.phase3StartMs;
		let elapsed = 0;
		const advanceTo = async (absoluteMs: number) => {
			await advance(toLocal(absoluteMs) - elapsed);
			elapsed = toLocal(absoluteMs);
		};

		await advanceTo(SEEDED.lettersInStartMs - 100);
		expect(titleOnScreen(view)).toBe('_ _ _ _ _ _ _ _   _ _ _ _ _');
		expect(text(view, 'intro-preview-status')).toBe('Phase 3: title.');

		await advanceTo(SEEDED.lettersInStartMs + 50);
		expect(titleOnScreen(view).replaceAll(/[^A-Z]/g, '')).toHaveLength(1);

		await advanceTo(SEEDED.lettersInEndMs + 50);
		expect(titleOnScreen(view)).toBe('J O N A T H A N   A B O U T');

		await advanceTo(SEEDED.lettersOutStartMs + 50);
		expect(titleOnScreen(view).replaceAll(/[^A-Z]/g, '')).toHaveLength(12);

		await advanceTo(SEEDED.phase4StartMs + 100);
		expect(view.find('[data-testid="intro-preview-title"]').exists()).toBe(false);
		expect(view.get('[data-testid="intro-preview-cursor"]').classes()).not.toContain('off');
		expect(text(view, 'intro-preview-status')).toBe('Phase 4: blinking cursor.');

		await advanceTo(SEEDED.phase4StartMs + 333 + 100);
		expect(view.get('[data-testid="intro-preview-cursor"]').classes()).toContain('off');

		await advanceTo(SEEDED.phase5StartMs + 519);
		const typed = text(view, 'intro-preview-terminal');
		expect('Call trans opt: received. 2-19-98 13:24:18 REC:Log>'.startsWith(typed)).toBe(true);
		expect(Array.from(typed)).toHaveLength(25);
		expect(text(view, 'intro-preview-status')).toBe('Phase 5: boot message 1 of 3.');

		await advanceTo(SEEDED.message2StartMs + 119);
		expect(text(view, 'intro-preview-terminal')).toBe('Trace');
		expect(text(view, 'intro-preview-status')).toBe('Phase 5: boot message 2 of 3.');

		await advanceTo(SEEDED.phase5EndMs + 100);
		expect(text(view, 'intro-preview-status')).toBe('Finished.');
		expect(button(view, 'intro-preview-play').textContent?.trim()).toBe('Play');
	});

	it('pauses, resumes and stops', async () => {
		const { view } = await mountPreview();
		vi.useFakeTimers();
		expect(button(view, 'intro-preview-stop').disabled).toBe(true);
		await click(view, 'intro-preview-play');
		await advance(1000);
		await click(view, 'intro-preview-play');
		expect(text(view, 'intro-preview-status')).toBe('Paused.');
		const progress = text(view, 'intro-preview-progress');
		expect(progress).toBe('1,000 ms of 18,130 ms');
		await advance(5000);
		expect(text(view, 'intro-preview-progress')).toBe(progress);
		expect(button(view, 'intro-preview-play').textContent?.trim()).toBe('Resume');
		await click(view, 'intro-preview-play');
		await advance(520);
		expect(text(view, 'intro-preview-progress')).toBe('1,500 ms of 18,130 ms');
		await click(view, 'intro-preview-stop');
		expect(text(view, 'intro-preview-status')).toBe('Ready to play.');
		expect(text(view, 'intro-preview-progress')).toBe('0 ms of 18,130 ms');
		expect(titleOnScreen(view)).toBe('J O N A T H A N   A B O U T');
	});

	it('replays from the start', async () => {
		const { view } = await mountPreview();
		vi.useFakeTimers();
		await click(view, 'intro-preview-play');
		await advance(5000);
		await click(view, 'intro-preview-replay');
		await advance(220);
		expect(text(view, 'intro-preview-progress')).toBe('200 ms of 18,130 ms');
	});

	it('lists the timing of the previewed phases', async () => {
		const { view } = await mountPreview();
		const rows = view
			.findAll('[data-testid="intro-preview-summary"] tbody tr')
			.map((row) => row.findAll('th, td').map((cell) => cell.text()));
		expect(rows).toEqual([
			['3: title', '6,800 ms', '3,800 ms'],
			['4: cursor', '10,600 ms', '7,050 ms'],
			['5: boot messages', '17,650 ms', '7,280 ms'],
			['Whole intro', '0 ms', '59,830 ms'],
		]);
		expect(text(view, 'intro-preview-messages')).toContain(
			'Message 1: typed in 1,020 ms, held 2,400 ms',
		);
	});

	it('shows the error of computeIntroTimeline instead of playing', async () => {
		const values = seededIntroValues();
		values.phase3_letters_in_start_ms = 2000;
		const { view } = await mountPreview({ values });
		const notice = view.get('[data-testid="intro-preview-timing-error"]');
		expect(notice.text()).toContain('These timings do not form a valid intro');
		expect(notice.text()).toContain(
			'First letter appears at (2,000 ms) comes after Last letter appears at (1,600 ms): lower the first value or raise the second.',
		);
		expect(notice.element.parentElement?.getAttribute('role')).toBe('status');
		expect(button(view, 'intro-preview-play').disabled).toBe(true);
		expect(button(view, 'intro-preview-replay').disabled).toBe(true);
		expect(view.find('[data-testid="intro-preview-progress"]').exists()).toBe(false);
	});

	it('names the empty fields of the form', async () => {
		const values = seededIntroValues();
		values.phase4_duration_ms = null;
		values.boot_messages = [{ text: 'Wake up', char_interval_ms: 20 }];
		const { view } = await mountPreview({ values });
		const notice = text(view, 'intro-preview-issues');
		expect(notice).toContain('Phase 4 duration: no value.');
		expect(notice).toContain('Boot message 1: Hold (ms) has no value.');
		expect(button(view, 'intro-preview-play').disabled).toBe(true);
	});

	it('stops playing when an edit makes the values invalid', async () => {
		const { view, values } = await mountPreview();
		vi.useFakeTimers();
		await click(view, 'intro-preview-play');
		await advance(500);
		values.value = { ...values.value, phase3_duration_ms: null };
		await nextTick();
		expect(button(view, 'intro-preview-play').textContent?.trim()).toBe('Play');
		expect(vi.getTimerCount()).toBe(0);
	});

	it('follows the edited timings before they are saved', async () => {
		const { view, values } = await mountPreview();
		values.value = { ...values.value, phase4_duration_ms: 1000 };
		await nextTick();
		expect(text(view, 'intro-preview-progress')).toBe('0 ms of 12,080 ms');
	});

	it('shows the final state without animation when reduced motion is requested', async () => {
		vi.useFakeTimers();
		const { view } = await mountPreview({ reducedMotion: true });
		expect(text(view, 'intro-preview-reduced-motion')).toContain('Reduced motion is on');
		const still = text(view, 'intro-preview-still');
		expect(still).toContain('J O N A T H A N   A B O U T');
		expect(still).toContain('Call trans opt: received. 2-19-98 13:24:18 REC:Log>');
		expect(still).toContain('The Matrix has you...');
		expect(view.find('[data-testid="intro-preview-play"]').exists()).toBe(false);
		expect(vi.getTimerCount()).toBe(0);
	});

	it('warns when the profile name cannot be read and the Title field is empty', async () => {
		studio.answerWith(() => Promise.reject(new Error('Forbidden')));
		const { view, values } = await mountPreview();
		expect(text(view, 'intro-preview-profile-error')).toContain(
			'The profile name could not be read',
		);
		expect(button(view, 'intro-preview-play').disabled).toBe(true);
		values.value = { ...values.value, title_text: 'NEO' };
		await nextTick();
		expect(view.find('[data-testid="intro-preview-profile-error"]').exists()).toBe(false);
		expect(button(view, 'intro-preview-play').disabled).toBe(false);
	});

	it('warns while the Title field holds more characters than one line takes on the smallest phones', async () => {
		const { view, values } = await mountPreview();
		expect(view.find('[data-testid="intro-preview-title-length"]').exists()).toBe(false);
		values.value = { ...values.value, title_text: 'JONATHAN ABOUT DEV' };
		await nextTick();
		const notice = text(view, 'intro-preview-title-length');
		expect(notice).toContain('The title is too long for the smallest phones');
		expect(notice).toContain(
			'The title has 18 characters. The intro shows it on a single line, so beyond 17 characters, spaces included, its letters are smaller than 14 px on a phone 320 px wide. Shorten it to 17 characters at most.',
		);
		expect(
			view
				.get('[data-testid="intro-preview-title-length"]')
				.element.parentElement?.getAttribute('role'),
		).toBe('status');
		values.value = { ...values.value, title_text: '  JONATHAN ABOUT D  ' };
		await nextTick();
		expect(view.find('[data-testid="intro-preview-title-length"]').exists()).toBe(false);
	});

	it('warns when the profile name in capitals stands for an empty Title field and is too long', async () => {
		studio.answerWith(() =>
			Promise.resolve({ data: { data: { full_name: 'Jean-Baptiste de La Rochefoucauld' } } }),
		);
		const { view, values } = await mountPreview();
		expect(text(view, 'intro-preview-title-text')).toBe('JEAN-BAPTISTE DE LA ROCHEFOUCAULD');
		expect(text(view, 'intro-preview-title-length')).toContain(
			'The title is the profile name in capitals, which has 33 characters. The intro shows it on a single line, so beyond 17 characters, spaces included, its letters are smaller than 14 px on a phone 320 px wide. Enter a title of 17 characters at most in the Title field.',
		);
		values.value = { ...values.value, title_text: 'J-B ROCHEFOUCAULD' };
		await nextTick();
		expect(view.find('[data-testid="intro-preview-title-length"]').exists()).toBe(false);
	});

	it('words the title length warning in French in the French Studio', async () => {
		studio.answerWith(() =>
			Promise.resolve({ data: { data: { full_name: 'Jean-Baptiste de La Rochefoucauld' } } }),
		);
		const { view, values } = await mountPreview({ locale: 'fr-FR' });
		const reason = `L’intro l’affiche sur une seule ligne${NBSP}: au-delà de 17 caractères, espaces compris, ses lettres font moins de 14 px sur un téléphone de 320 px de large.`;
		expect(text(view, 'intro-preview-title-length')).toContain(
			`Le titre est le nom du profil en capitales, qui compte 33 caractères. ${reason} Saisissez un titre de 17 caractères au plus dans le champ Titre.`,
		);
		values.value = { ...values.value, title_text: 'JEAN-BAPTISTE DE LA' };
		await nextTick();
		const notice = text(view, 'intro-preview-title-length');
		expect(notice).toContain('Le titre est trop long pour les plus petits téléphones');
		expect(notice).toContain(
			`Le titre compte 19 caractères. ${reason} Raccourcissez-le à 17 caractères au plus.`,
		);
	});

	it('speaks French in the French Studio', async () => {
		const { view } = await mountPreview({ locale: 'fr-FR' });
		expect(button(view, 'intro-preview-play').textContent?.trim()).toBe('Lire');
		expect(text(view, 'intro-preview-status')).toBe('Prêt à lire.');
		expect(text(view, 'intro-preview-progress')).toBe('0 ms sur 18 130 ms');
	});

	it.each(TIMING_PROBLEMS)(
		'words the timing problem of $edit in English',
		async ({ edit, english }) => {
			const { view } = await mountPreview({ values: { ...seededIntroValues(), ...edit } });
			expect(text(view, 'intro-preview-timing-error')).toContain(english);
		},
	);

	it.each(TIMING_PROBLEMS)(
		'words the timing problem of $edit in French',
		async ({ edit, french }) => {
			const { view } = await mountPreview({
				values: { ...seededIntroValues(), ...edit },
				locale: 'fr-FR',
			});
			const notice = text(view, 'intro-preview-timing-error');
			expect(notice).toContain('Ces durées ne forment pas une intro valide');
			expect(notice).toContain(french);
			expect(view.find('[data-testid="intro-preview-timing-error"] [lang]').exists()).toBe(false);
		},
	);

	it('registers the terminal face for the screen', async () => {
		await mountPreview();
		expect(fontLoading.faces.map((face) => face.family)).toEqual(['Courier Prime']);
	});
});
