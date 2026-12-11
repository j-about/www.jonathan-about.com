/** Strings of the intro-preview interface, in the languages of the Studio. */
import {
	INTRO_TITLE_MAX_CHARACTERS,
	type IntroTimingProblem,
	type IntroTimingValue,
} from '@jonathan-about/shared/intro';
import { NARROW_FONT_SIZE_PX, SMALLEST_VIEWPORT } from '@jonathan-about/shared/terminal';
import type { Catalogue } from '@jonathan-about/studio';
import {
	type BootMessageKey,
	type FormIssue,
	OFFSET_FIELDS,
	PHASE_DURATION_FIELDS,
	type TimingNumberField,
} from './form.ts';

type IssueField = Extract<FormIssue, { kind: 'missing' }>['field'];

/** Where the previewed title comes from: the Title field, or the profile name when it is empty. */
export type TitleSource = 'field' | 'profile';

export interface IntroPreviewMessages {
	readonly caption: string;
	readonly play: string;
	readonly resume: string;
	readonly pause: string;
	readonly stop: string;
	readonly replay: string;
	/** Position in the preview, with times already formatted. */
	readonly progress: (elapsed: string, duration: string) => string;
	readonly scene: {
		readonly ready: string;
		readonly title: string;
		readonly cursor: string;
		readonly message: (number: number, count: number) => string;
		readonly paused: string;
		readonly ended: string;
	};
	readonly reducedMotionTitle: string;
	readonly reducedMotionBody: string;
	readonly invalidTitle: string;
	readonly issue: (issue: FormIssue) => string;
	readonly timingErrorTitle: string;
	/** Why the timings cannot make an intro and how to fix them, with `ms` formatting durations. */
	readonly timingProblem: (problem: IntroTimingProblem, ms: (value: number) => string) => string;
	readonly profileLoading: string;
	readonly profileFailedTitle: string;
	readonly profileFailedBody: string;
	readonly titleLabel: string;
	readonly titleTooLongTitle: string;
	/** Why a title of `length` characters is too long for the smallest phones, and how to shorten it. */
	readonly titleTooLong: (source: TitleSource, length: number) => string;
	readonly fontError: string;
	readonly titleFromField: string;
	readonly titleFromProfile: string;
	readonly summaryCaption: string;
	readonly summaryPhase: string;
	readonly summaryStart: string;
	readonly summaryDuration: string;
	readonly phaseName: { readonly 3: string; readonly 4: string; readonly 5: string };
	readonly messageRow: (number: number, typing: string, hold: string) => string;
	readonly wholeIntro: string;
}

const NBSP = '\u00a0';
const MAX = INTRO_TITLE_MAX_CHARACTERS;
const LETTER_PX = NARROW_FONT_SIZE_PX;
const PHONE_WIDTH_PX = SMALLEST_VIEWPORT.width;

const englishFields: Readonly<Record<IssueField, string>> = {
	phase1_duration_ms: 'Phase 1 duration',
	phase2_duration_ms: 'Phase 2 duration',
	phase3_duration_ms: 'Phase 3 duration',
	phase3_trail_fade_end_ms: 'Trails faded at',
	phase3_letters_in_start_ms: 'First letter appears at',
	phase3_letters_in_end_ms: 'Last letter appears at',
	phase3_letters_out_start_ms: 'Letters start dropping out at',
	phase4_duration_ms: 'Phase 4 duration',
	cursor_blink_half_period_ms: 'Cursor blink half period',
	boot_messages: 'Boot messages',
	phase6_duration_ms: 'Phase 6 duration',
	phase6_cuts: 'Phase 6 cuts',
	phase6_first_lock_ms: 'First digit locks at',
	phase6_last_lock_ms: 'Last digit locks at',
	phase7_duration_ms: 'Phase 7 duration',
	phase8_duration_ms: 'Phase 8 duration',
	phase8_peak_ms: 'Tunnel peak at',
	phase9_duration_ms: 'Phase 9 duration',
	phase10_duration_ms: 'Phase 10 duration',
	phase10_terminal_fade_start_ms: 'Terminal fades in from',
} satisfies Record<TimingNumberField | 'boot_messages' | 'phase6_cuts', string>;

const frenchFields: Readonly<Record<IssueField, string>> = {
	phase1_duration_ms: 'Durée de la phase 1',
	phase2_duration_ms: 'Durée de la phase 2',
	phase3_duration_ms: 'Durée de la phase 3',
	phase3_trail_fade_end_ms: 'Traînées effacées à',
	phase3_letters_in_start_ms: 'Première lettre à',
	phase3_letters_in_end_ms: 'Dernière lettre à',
	phase3_letters_out_start_ms: 'Début de la disparition à',
	phase4_duration_ms: 'Durée de la phase 4',
	cursor_blink_half_period_ms: 'Demi-période du clignotement',
	boot_messages: 'Messages de démarrage',
	phase6_duration_ms: 'Durée de la phase 6',
	phase6_cuts: 'Coupes de la phase 6',
	phase6_first_lock_ms: 'Premier chiffre trouvé à',
	phase6_last_lock_ms: 'Dernier chiffre trouvé à',
	phase7_duration_ms: 'Durée de la phase 7',
	phase8_duration_ms: 'Durée de la phase 8',
	phase8_peak_ms: 'Pic du tunnel à',
	phase9_duration_ms: 'Durée de la phase 9',
	phase10_duration_ms: 'Durée de la phase 10',
	phase10_terminal_fade_start_ms: 'Apparition du terminal à',
};

const englishBootKeys: Readonly<Record<BootMessageKey, string>> = {
	text: 'Text',
	char_interval_ms: 'Interval per character (ms)',
	hold_ms: 'Hold (ms)',
};

const frenchBootKeys: Readonly<Record<BootMessageKey, string>> = {
	text: 'Texte',
	char_interval_ms: 'Intervalle par caractère (ms)',
	hold_ms: 'Maintien (ms)',
};

/** Form field of a boot message number of the timing settings. */
const BOOT_MESSAGE_KEYS: Readonly<Record<'charIntervalMs' | 'holdMs', BootMessageKey>> = {
	charIntervalMs: 'char_interval_ms',
	holdMs: 'hold_ms',
};

const englishValue = (value: IntroTimingValue): string => {
	switch (value.kind) {
		case 'phase-duration':
			return englishFields[PHASE_DURATION_FIELDS[value.phase]];
		case 'offset':
			return englishFields[OFFSET_FIELDS[value.setting]];
		case 'phase6-cut':
			return `Phase 6 cut ${value.index + 1}`;
		case 'cursor-blink-half-period':
			return englishFields.cursor_blink_half_period_ms;
		case 'boot-message':
			return `Boot message ${value.index + 1}, ${englishBootKeys[BOOT_MESSAGE_KEYS[value.property]]}`;
	}
};

const frenchValue = (value: IntroTimingValue): string => {
	switch (value.kind) {
		case 'phase-duration':
			return frenchFields[PHASE_DURATION_FIELDS[value.phase]];
		case 'offset':
			return frenchFields[OFFSET_FIELDS[value.setting]];
		case 'phase6-cut':
			return `Coupe ${value.index + 1} de la phase 6`;
		case 'cursor-blink-half-period':
			return frenchFields.cursor_blink_half_period_ms;
		case 'boot-message':
			return `Message de démarrage ${value.index + 1}, ${frenchBootKeys[BOOT_MESSAGE_KEYS[value.property]]}`;
	}
};

const english: IntroPreviewMessages = {
	caption: 'Phases 3 to 5 of the intro, with the values of this form before saving.',
	play: 'Play',
	resume: 'Resume',
	pause: 'Pause',
	stop: 'Stop',
	replay: 'Replay',
	progress: (elapsed, duration) => `${elapsed} of ${duration}`,
	scene: {
		ready: 'Ready to play.',
		title: 'Phase 3: title.',
		cursor: 'Phase 4: blinking cursor.',
		message: (number, count) => `Phase 5: boot message ${number} of ${count}.`,
		paused: 'Paused.',
		ended: 'Finished.',
	},
	reducedMotionTitle: 'Reduced motion is on',
	reducedMotionBody:
		'Your system asks for reduced motion, so the preview shows the title and every boot message at once, without animation.',
	invalidTitle: 'The preview cannot play these values',
	issue: (issue) => {
		switch (issue.kind) {
			case 'missing':
				return `${englishFields[issue.field]}: no value.`;
			case 'no-boot-messages':
				return 'Boot messages: add at least one message.';
			case 'boot-message':
				return `Boot message ${issue.index + 1}: ${englishBootKeys[issue.key]} has no value.`;
			case 'cut':
				return `Phase 6 cuts: cut ${issue.index + 1} has no offset.`;
		}
	},
	timingErrorTitle: 'These timings do not form a valid intro',
	timingProblem: (problem, ms) => {
		switch (problem.kind) {
			case 'not-whole-milliseconds':
				return `${englishValue(problem.value)}: enter a whole number of milliseconds, ${problem.minimumMs} or more.`;
			case 'after-phase-end':
				return `${englishValue(problem.value)} (${ms(problem.offsetMs)}) comes after the end of phase ${problem.phase}, which lasts ${ms(problem.phaseDurationMs)}: enter at most ${ms(problem.phaseDurationMs)}, or lengthen phase ${problem.phase}.`;
			case 'out-of-order':
				return `${englishValue(problem.earlier)} (${ms(problem.earlierMs)}) comes after ${englishValue(problem.later)} (${ms(problem.laterMs)}): lower the first value or raise the second.`;
		}
	},
	profileLoading: 'Reading the profile name…',
	profileFailedTitle: 'The profile name could not be read',
	profileFailedBody: 'Enter a title in the Title field to preview it.',
	titleLabel: 'Title:',
	titleTooLongTitle: 'The title is too long for the smallest phones',
	titleTooLong: (source, length) => {
		const reason = `The intro shows it on a single line, so beyond ${MAX} characters, spaces included, its letters are smaller than ${LETTER_PX} px on a phone ${PHONE_WIDTH_PX} px wide.`;
		return source === 'field'
			? `The title has ${length} characters. ${reason} Shorten it to ${MAX} characters at most.`
			: `The title is the profile name in capitals, which has ${length} characters. ${reason} Enter a title of ${MAX} characters at most in the Title field.`;
	},
	fontError:
		'The terminal face could not be loaded, so the preview uses a fallback monospace face.',
	titleFromField: 'from the Title field',
	titleFromProfile: 'profile name in capitals, as the Title field is empty',
	summaryCaption: 'Timing of the previewed phases',
	summaryPhase: 'Phase',
	summaryStart: 'Starts at',
	summaryDuration: 'Duration',
	phaseName: { 3: '3: title', 4: '4: cursor', 5: '5: boot messages' },
	messageRow: (number, typing, hold) => `Message ${number}: typed in ${typing}, held ${hold}`,
	wholeIntro: 'Whole intro',
};

const french: IntroPreviewMessages = {
	caption: 'Phases 3 à 5 de l’intro, avec les valeurs de ce formulaire avant enregistrement.',
	play: 'Lire',
	resume: 'Reprendre',
	pause: 'Pause',
	stop: 'Arrêter',
	replay: 'Rejouer',
	progress: (elapsed, duration) => `${elapsed} sur ${duration}`,
	scene: {
		ready: 'Prêt à lire.',
		title: `Phase 3${NBSP}: titre.`,
		cursor: `Phase 4${NBSP}: curseur clignotant.`,
		message: (number, count) => `Phase 5${NBSP}: message de démarrage ${number} sur ${count}.`,
		paused: 'En pause.',
		ended: 'Terminé.',
	},
	reducedMotionTitle: 'Animations réduites',
	reducedMotionBody: `Votre système demande de réduire les animations${NBSP}: l’aperçu montre donc le titre et tous les messages de démarrage d’un coup, sans animation.`,
	invalidTitle: 'L’aperçu ne peut pas lire ces valeurs',
	issue: (issue) => {
		switch (issue.kind) {
			case 'missing':
				return `${frenchFields[issue.field]}${NBSP}: aucune valeur.`;
			case 'no-boot-messages':
				return `Messages de démarrage${NBSP}: ajoutez au moins un message.`;
			case 'boot-message':
				return `Message de démarrage ${issue.index + 1}${NBSP}: ${frenchBootKeys[issue.key]} sans valeur.`;
			case 'cut':
				return `Coupes de la phase 6${NBSP}: la coupe ${issue.index + 1} n’a pas de décalage.`;
		}
	},
	timingErrorTitle: 'Ces durées ne forment pas une intro valide',
	timingProblem: (problem, ms) => {
		switch (problem.kind) {
			case 'not-whole-milliseconds':
				return `${frenchValue(problem.value)}${NBSP}: saisissez un nombre entier de millisecondes, ${problem.minimumMs} ou plus.`;
			case 'after-phase-end':
				return `${frenchValue(problem.value)} (${ms(problem.offsetMs)}) dépasse la fin de la phase ${problem.phase}, qui dure ${ms(problem.phaseDurationMs)}${NBSP}: saisissez au plus ${ms(problem.phaseDurationMs)}, ou allongez la phase ${problem.phase}.`;
			case 'out-of-order':
				return `${frenchValue(problem.earlier)} (${ms(problem.earlierMs)}) vient après ${frenchValue(problem.later)} (${ms(problem.laterMs)})${NBSP}: diminuez la première valeur ou augmentez la seconde.`;
		}
	},
	profileLoading: 'Lecture du nom du profil…',
	profileFailedTitle: 'Le nom du profil n’a pas pu être lu',
	profileFailedBody: 'Saisissez un titre dans le champ Titre pour le prévisualiser.',
	titleLabel: `Titre${NBSP}:`,
	titleTooLongTitle: 'Le titre est trop long pour les plus petits téléphones',
	titleTooLong: (source, length) => {
		const reason = `L’intro l’affiche sur une seule ligne${NBSP}: au-delà de ${MAX} caractères, espaces compris, ses lettres font moins de ${LETTER_PX} px sur un téléphone de ${PHONE_WIDTH_PX} px de large.`;
		return source === 'field'
			? `Le titre compte ${length} caractères. ${reason} Raccourcissez-le à ${MAX} caractères au plus.`
			: `Le titre est le nom du profil en capitales, qui compte ${length} caractères. ${reason} Saisissez un titre de ${MAX} caractères au plus dans le champ Titre.`;
	},
	fontError: `La police du terminal n’a pas pu être chargée${NBSP}: l’aperçu utilise une police à chasse fixe de secours.`,
	titleFromField: 'du champ Titre',
	titleFromProfile: 'nom du profil en capitales, le champ Titre étant vide',
	summaryCaption: 'Durées des phases prévisualisées',
	summaryPhase: 'Phase',
	summaryStart: 'Début',
	summaryDuration: 'Durée',
	phaseName: { 3: `3${NBSP}: titre`, 4: `4${NBSP}: curseur`, 5: `5${NBSP}: messages de démarrage` },
	messageRow: (number, typing, hold) =>
		`Message ${number}${NBSP}: tapé en ${typing}, maintenu ${hold}`,
	wholeIntro: 'Intro complète',
};

export const catalogue: Catalogue<IntroPreviewMessages> = { en: english, fr: french };
