export type { IntroPhaseId } from '@jonathan-about/shared/intro';
export { startIntro } from './engine.ts';
export { IntroContentError, type IntroContentErrorCode } from './errors.ts';
export type {
	IntroClock,
	IntroContent,
	IntroController,
	IntroOptions,
	IntroRenderer,
} from './types.ts';
