import type { IntroController, IntroOptions } from '@jonathan-about/intro';
import type { IntroSettings } from '@jonathan-about/shared/content';
import { describe, expect, it, vi } from 'vitest';
import { introSeen, takeQueuedGateAction } from '../app/lib/gate.ts';
import {
	createIntroHost,
	type IntroModule,
	type IntroOutcome,
	type IntroStartOptions,
} from '../app/lib/intro-host.ts';
import { callingCodeLength, countDigits, formatPhoneForDisplay } from '../app/lib/phone.ts';
import { ignorePageParameter } from '../app/lib/revalidation.ts';
import { showsGate } from '../app/server/gate.server.ts';
import { toIntroContent } from '../app/server/intro.server.ts';
import { LAYOUT, type RecordedLog, recordingLogger } from './fixtures.ts';

const SETTINGS: IntroSettings = {
	id: 1,
	title_text: null,
	traced_number: null,
	dive_digit_index: null,
	phase1_duration_ms: 2000,
	phase2_duration_ms: 4800,
	phase3_duration_ms: 3800,
	phase3_trail_fade_end_ms: 1200,
	phase3_letters_in_start_ms: 400,
	phase3_letters_in_end_ms: 1600,
	phase3_letters_out_start_ms: 2800,
	phase4_duration_ms: 7050,
	cursor_blink_half_period_ms: 333,
	boot_messages: [
		{ text: 'First boot message', char_interval_ms: 20, hold_ms: 2400 },
		{ text: 'Second boot message', char_interval_ms: 20, hold_ms: 1500 },
	],
	phase6_duration_ms: 24400,
	phase6_cuts: [{ offset_ms: 5400 }, { offset_ms: 7900 }],
	phase6_first_lock_ms: 6900,
	phase6_last_lock_ms: 22400,
	phase7_duration_ms: 800,
	phase8_duration_ms: 6700,
	phase8_peak_ms: 2700,
	phase9_duration_ms: 1800,
	phase10_duration_ms: 1200,
	phase10_terminal_fade_start_ms: 500,
};

describe('phone numbers', () => {
	it('formats E.164 numbers in pairs after the calling code', () => {
		expect(formatPhoneForDisplay('+33183644580')).toBe('+33 1 83 64 45 80');
		expect(formatPhoneForDisplay('+33612345678')).toBe('+33 6 12 34 56 78');
		expect(formatPhoneForDisplay('+14155550123')).toBe('+1 41 55 55 01 23');
		expect(formatPhoneForDisplay('+351912345678')).toBe('+351 9 12 34 56 78');
	});

	it('rejects anything else', () => {
		expect(formatPhoneForDisplay('0183644580')).toBeNull();
		expect(formatPhoneForDisplay('+33 1 83')).toBeNull();
		expect(formatPhoneForDisplay('')).toBeNull();
	});

	it('knows the length of calling codes and counts digits', () => {
		expect(callingCodeLength('33183644580')).toBe(2);
		expect(callingCodeLength('14155550123')).toBe(1);
		expect(callingCodeLength('351912345678')).toBe(3);
		expect(countDigits('+33 1 83 64 45 80')).toBe(11);
	});
});

describe('toIntroContent', () => {
	it('derives the title, the traced number and the dive digit from the profile', () => {
		const content = toIntroContent(
			SETTINGS,
			{ ...LAYOUT.profile, fullName: 'Jane Doe', phone: '+33183644580' },
			recordingLogger(),
		);
		expect(content).toMatchObject({
			title: 'JANE DOE',
			tracedNumber: '+33 1 83 64 45 80',
			diveDigitIndex: 10,
		});
		expect(content?.timing.bootMessages).toHaveLength(2);
	});

	it('uses the stored texts and index when they are set', () => {
		const content = toIntroContent(
			{ ...SETTINGS, title_text: '  NEO  ', traced_number: '555 0199', dive_digit_index: 2 },
			LAYOUT.profile,
			recordingLogger(),
		);
		expect(content).toMatchObject({ title: 'NEO', tracedNumber: '555 0199', diveDigitIndex: 2 });
	});

	it('falls back to the last digit when the stored index is out of range', () => {
		const content = toIntroContent(
			{ ...SETTINGS, traced_number: '12 34', dive_digit_index: 9 },
			LAYOUT.profile,
			recordingLogger(),
		);
		expect(content?.diveDigitIndex).toBe(3);
	});

	it('has no intro when the timing is inconsistent or the number has no digit', () => {
		const records: RecordedLog[] = [];
		expect(
			toIntroContent(
				{ ...SETTINGS, phase3_letters_in_end_ms: 100 },
				LAYOUT.profile,
				recordingLogger(records),
			),
		).toBeNull();
		expect(
			toIntroContent(
				{ ...SETTINGS, traced_number: 'none' },
				LAYOUT.profile,
				recordingLogger(records),
			),
		).toBeNull();
		expect(records.map((record) => record.level)).toEqual(['warn', 'warn']);
	});
});

/** Engine of the intro contract, driven by the test. */
function fakeEngine(): {
	module: IntroModule;
	started: IntroOptions[];
	controllers: { skip: ReturnType<typeof vi.fn>; destroy: ReturnType<typeof vi.fn> }[];
} {
	const started: IntroOptions[] = [];
	const controllers: { skip: ReturnType<typeof vi.fn>; destroy: ReturnType<typeof vi.fn> }[] = [];
	return {
		started,
		controllers,
		module: {
			startIntro(options: IntroOptions): IntroController {
				started.push(options);
				const controller = {
					skip: vi.fn(() => options.onComplete()),
					destroy: vi.fn(),
					renderer: 'canvas2d' as const,
				};
				controllers.push(controller);
				return controller;
			},
		},
	};
}

function startOptions(onEnd: (outcome: IntroOutcome) => void): IntroStartOptions {
	const content = toIntroContent(SETTINGS, LAYOUT.profile, recordingLogger());
	return {
		container: {} as HTMLElement,
		content,
		reducedMotion: false,
		sound: null,
		showFps: false,
		onEnd,
	};
}

async function settle(): Promise<void> {
	await new Promise((resolve) => setTimeout(resolve, 0));
}

describe('createIntroHost', () => {
	it('ends at once without a loader', async () => {
		const host = createIntroHost({ loader: null });
		const onEnd = vi.fn();
		host.start(startOptions(onEnd));
		expect(host.available).toBe(false);
		await settle();
		expect(onEnd).toHaveBeenCalledExactlyOnceWith('unavailable');
	});

	it('prefetches once at idle time and starts the engine with the content', async () => {
		const engine = fakeEngine();
		const loader = vi.fn(async () => engine.module);
		const idle: (() => void)[] = [];
		const host = createIntroHost({ loader, scheduleIdle: (callback) => idle.push(callback) });
		host.prefetch();
		host.prefetch();
		expect(idle).toHaveLength(1);
		expect(loader).not.toHaveBeenCalled();
		idle[0]?.();
		expect(loader).toHaveBeenCalledTimes(1);
		const onEnd = vi.fn();
		const session = host.start({ ...startOptions(onEnd), reducedMotion: true });
		await settle();
		expect(loader).toHaveBeenCalledTimes(1);
		expect(engine.started[0]).toMatchObject({ reducedMotion: true, sound: null });
		expect(engine.started[0]?.content.title).toBe('JANE DOE');
		expect(session.renderer).toBe('canvas2d');
		engine.started[0]?.onComplete();
		expect(onEnd).toHaveBeenCalledExactlyOnceWith('completed');
		expect(session.renderer).toBeNull();
	});

	it('reports a skip once, through the engine', async () => {
		const engine = fakeEngine();
		const host = createIntroHost({ loader: async () => engine.module });
		const onEnd = vi.fn();
		const session = host.start(startOptions(onEnd));
		await settle();
		session.skip();
		session.skip();
		expect(engine.controllers[0]?.skip).toHaveBeenCalledTimes(1);
		expect(onEnd).toHaveBeenCalledExactlyOnceWith('skipped');
	});

	it('ends on a skip before the engine has loaded, and never starts it', async () => {
		const engine = fakeEngine();
		const host = createIntroHost({ loader: async () => engine.module });
		const onEnd = vi.fn();
		host.start(startOptions(onEnd)).skip();
		await settle();
		expect(onEnd).toHaveBeenCalledExactlyOnceWith('skipped');
		expect(engine.started).toHaveLength(0);
	});

	it('ends when loading fails and loads again on the next start', async () => {
		const engine = fakeEngine();
		const loader = vi
			.fn<() => Promise<IntroModule>>()
			.mockRejectedValueOnce(new Error('offline'))
			.mockResolvedValue(engine.module);
		const host = createIntroHost({ loader });
		const first = vi.fn();
		host.start(startOptions(first));
		await settle();
		expect(first).toHaveBeenCalledExactlyOnceWith('load-failed');
		const second = vi.fn();
		host.start(startOptions(second));
		await settle();
		expect(loader).toHaveBeenCalledTimes(2);
		expect(engine.started).toHaveLength(1);
	});

	it('ends when the engine refuses to start', async () => {
		const host = createIntroHost({
			loader: async () => ({
				startIntro: () => {
					throw new Error('no renderer');
				},
			}),
		});
		const onEnd = vi.fn();
		host.start(startOptions(onEnd));
		await settle();
		expect(onEnd).toHaveBeenCalledExactlyOnceWith('start-failed');
	});

	it('destroys the engine without reporting an end', async () => {
		const engine = fakeEngine();
		const host = createIntroHost({ loader: async () => engine.module });
		const onEnd = vi.fn();
		const session = host.start(startOptions(onEnd));
		await settle();
		session.destroy();
		expect(engine.controllers[0]?.destroy).toHaveBeenCalledTimes(1);
		expect(onEnd).not.toHaveBeenCalled();
	});
});

describe('gate', () => {
	it('reads the session marker', () => {
		expect(introSeen(null)).toBe(false);
		expect(introSeen('a=1; ja_intro=seen')).toBe(true);
		expect(introSeen('ja_intro=other')).toBe(false);
	});

	it('shows the gate to browsers on their first visit only', () => {
		const browser = 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 Chrome/140.0 Safari/537.36';
		const request = (headers: Record<string, string>) =>
			new Request('http://localhost/', { headers });
		expect(showsGate(request({ 'user-agent': browser }), false)).toBe(true);
		expect(showsGate(request({ 'user-agent': browser }), true)).toBe(false);
		expect(showsGate(request({ 'user-agent': browser, cookie: 'ja_intro=seen' }), false)).toBe(
			false,
		);
		expect(showsGate(request({ 'user-agent': 'Googlebot/2.1' }), false)).toBe(false);
		expect(showsGate(request({}), false)).toBe(false);
	});

	it('replays the last action recorded before hydration', () => {
		vi.stubGlobal('window', { jaGate: { actions: ['connect', 'skip'], ready: false } });
		expect(takeQueuedGateAction()).toBe('skip');
		expect(takeQueuedGateAction()).toBeNull();
		vi.unstubAllGlobals();
	});
});

describe('ignorePageParameter', () => {
	const args = (current: string, next: string) => ({
		currentUrl: new URL(current, 'http://localhost'),
		nextUrl: new URL(next, 'http://localhost'),
		currentParams: {},
		nextParams: {},
		defaultShouldRevalidate: true,
	});

	it('keeps the data when only the screen changes', () => {
		expect(ignorePageParameter(args('/skills', '/skills?page=2'))).toBe(false);
		expect(ignorePageParameter(args('/skills?page=2', '/skills'))).toBe(false);
	});

	it('revalidates otherwise', () => {
		expect(ignorePageParameter(args('/skills', '/projects'))).toBe(true);
		expect(ignorePageParameter(args('/skills', '/skills?fps'))).toBe(true);
	});
});
