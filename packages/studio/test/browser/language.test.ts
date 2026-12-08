import { describe, expect, it } from 'vitest';
import { h, nextTick } from 'vue';
import { createI18n } from 'vue-i18n';
import { type Catalogue, studioLanguageOf, useStudioMessages } from '../../src/language.ts';
import { mountSetup } from './mount.ts';

describe('studioLanguageOf', () => {
	it.each([
		['fr-FR', 'fr'],
		['fr-CA', 'fr'],
		['fr', 'fr'],
		['FR-fr', 'fr'],
		['en-US', 'en'],
		['de-DE', 'en'],
		['fri', 'en'],
		['', 'en'],
	] as const)('maps %j to %s', (locale, language) => {
		expect(studioLanguageOf(locale)).toBe(language);
	});
});

describe('useStudioMessages', () => {
	const catalogue: Catalogue<{ readonly play: string }> = {
		en: { play: 'Play' },
		fr: { play: 'Lire' },
	};

	it('follows the locale of the global vue-i18n composer', async () => {
		const i18n = createI18n({ legacy: false, locale: 'en-US' });
		const view = mountSetup(() => {
			const { messages, locale } = useStudioMessages(catalogue);
			return () => h('p', `${messages.value.play} ${locale.value}`);
		}, [i18n]);
		expect(view.element.textContent).toBe('Play en-US');
		i18n.global.locale.value = 'fr-FR';
		await nextTick();
		expect(view.element.textContent).toBe('Lire fr-FR');
		view.unmount();
	});
});
