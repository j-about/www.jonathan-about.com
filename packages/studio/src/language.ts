/**
 * Language of the Studio interface, as seen by an extension.
 *
 * The Studio installs its vue-i18n instance on the app before it registers
 * extensions, and the Extensions SDK leaves `vue-i18n` external, so the global
 * composer returned here is the Studio's own: its locale is the language the
 * Studio currently shows (the user's language, or the project default).
 */
import { type ComputedRef, computed } from 'vue';
import { useI18n } from 'vue-i18n';

/** Languages the extensions provide strings for. */
export type StudioLanguage = 'en' | 'fr';

/** Strings of an extension in every language it supports. */
export type Catalogue<Messages> = Readonly<Record<StudioLanguage, Messages>>;

/** Maps a Studio locale (`fr-FR`, `en-US`, `de-DE`, …) to a supported language, English by default. */
export function studioLanguageOf(locale: string): StudioLanguage {
	return /^fr(?:-|$)/i.test(locale) ? 'fr' : 'en';
}

export interface StudioMessages<Messages> {
	/** Strings in the language the Studio shows. */
	readonly messages: ComputedRef<Messages>;
	/** Locale of the Studio, for `Intl` formatting. */
	readonly locale: ComputedRef<string>;
}

/** Strings of `catalogue` that follow the Studio language. Call it during `setup`. */
export function useStudioMessages<Messages>(
	catalogue: Catalogue<Messages>,
): StudioMessages<Messages> {
	const { locale } = useI18n({ useScope: 'global' });
	return {
		messages: computed(() => catalogue[studioLanguageOf(locale.value)]),
		locale: computed(() => locale.value),
	};
}
