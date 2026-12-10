import type { Page, Request } from '@playwright/test';
import { CONTENT_ID } from '../app/lib/focus.ts';
import { GATE_CLASS } from '../app/lib/gate.ts';
import { START_TIMEOUT_MS } from '../app/lib/start.ts';
import { expectNoAxeViolations } from './support/axe.ts';
import { expect, INTRO_SEEN_COOKIE, test } from './support/fixtures.ts';
import { cspViolations, recordCspViolations } from './support/intro.ts';
import { SEED } from './support/seed.ts';
import {
	CLIENT_ENTRY,
	ENTRY_ERROR,
	expectPageScrollsAsDocument,
	failClientEntry,
	IDLE_ENTRY,
	LATE_ENTRY,
	replaceClientEntry,
	startFailed,
	startLate,
	THROWING_ENTRY,
} from './support/start.ts';
import { statusBar, waitForTerminal } from './support/terminal.ts';

/**
 * Pages without the gate (the intro seen in this browser session, the
 * fixtures' default) whose application cannot start: the inline script of
 * `<head>` lays them out as without JavaScript (`app/lib/start.ts`).
 */

declare global {
	interface Window {
		/** Values the terminal's `data-screens` took, in order. */
		e2eLayouts?: (string | null)[];
		/** Elements of the gate that took focus, in order. */
		e2eGateFocus?: string[];
	}
}

const [firstSection] = SEED.legalSections;
if (firstSection === undefined) {
	throw new Error('the seed has no legal section');
}

/** Ways the client entry cannot start, with the uncaught errors each causes on the page. */
const FAILURES: Record<
	string,
	{ readonly arrange: (page: Page) => Promise<void>; readonly errors: readonly string[] }
> = {
	'fails to load': { arrange: (page) => failClientEntry(page), errors: [] },
	throws: { arrange: (page) => replaceClientEntry(page, THROWING_ENTRY), errors: [ENTRY_ERROR] },
	'never starts': { arrange: (page) => replaceClientEntry(page, IDLE_ENTRY), errors: [] },
};

/** The pages laid out: one without and one with a fragment, whose target is not the last. */
const PAGES: readonly { readonly path: string; readonly fragment: string | null }[] = [
	{ path: '/skills', fragment: null },
	{ path: `/legal#${firstSection.slug}`, fragment: firstSection.slug },
];

/** Where the document is scrolled, and how far it can be. */
interface DocumentScroll {
	readonly scrollY: number;
	readonly maxScrollY: number;
}

function documentScroll(page: Page): Promise<DocumentScroll> {
	return page.evaluate(() => ({
		scrollY: window.scrollY,
		maxScrollY: document.documentElement.scrollHeight - window.innerHeight,
	}));
}

/** Expects `selector` at the top of the window, or the document scrolled to its end. */
async function expectAtTop(page: Page, selector: string, label: string): Promise<void> {
	const scrolled = await page.locator(selector).evaluate((element) => ({
		top: element.getBoundingClientRect().top,
		scrollY: window.scrollY,
		maxScrollY: document.documentElement.scrollHeight - window.innerHeight,
	}));
	expect(scrolled.scrollY, `${label}: the document scrolled`).toBeGreaterThan(0);
	expect(
		Math.abs(scrolled.top) <= 1 || scrolled.scrollY >= scrolled.maxScrollY - 1,
		`${label} at the top, or the document at its end: ${JSON.stringify(scrolled)}`,
	).toBe(true);
}

/** Expects focus left on the document: nothing asked for it to move. */
async function expectFocusUnmoved(page: Page): Promise<void> {
	expect(
		await page.evaluate(() => document.activeElement === document.body),
		'focus left on the document',
	).toBe(true);
}

/**
 * Expects Page Down, from the main area, to scroll the document by a window,
 * as far as it goes: the output does not scroll on its own.
 */
async function expectPageDownScrollsDocument(page: Page): Promise<void> {
	await page.evaluate(
		(id) => document.getElementById(id)?.focus({ preventScroll: true }),
		CONTENT_ID,
	);
	const before = await documentScroll(page);
	await page.keyboard.press('PageDown');
	if (before.maxScrollY > before.scrollY) {
		await expect
			.poll(async () => (await documentScroll(page)).scrollY)
			.toBeGreaterThan(before.scrollY);
	} else {
		expect(before.maxScrollY, 'the whole page fits in the window').toBe(0);
	}
	expect(
		await page.locator('[data-output]').evaluate((output) => output.scrollTop),
		'the output does not scroll on its own',
	).toBe(0);
}

/** Expects the page laid out by the inline script, focus unmoved, at the target of its fragment. */
async function expectFallback(page: Page, fragment: string | null, label: string): Promise<void> {
	await expect.poll(() => startFailed(page)).toBe(true);
	await expectPageScrollsAsDocument(page);
	await expectFocusUnmoved(page);
	if (fragment === null) {
		expect((await documentScroll(page)).scrollY, 'the page at its top').toBe(0);
	} else {
		await expectAtTop(page, `[id="${fragment}"]`, 'the target of the fragment');
	}
	await expectNoAxeViolations(page, label);
	await expectPageDownScrollsDocument(page);
	expect(await cspViolations(page), 'violations of the policy').toEqual([]);
}

for (const [failure, { arrange, errors }] of Object.entries(FAILURES)) {
	test.describe(`a client entry that ${failure}`, () => {
		test.use({ pageErrors: errors });

		for (const { path, fragment } of PAGES) {
			test(`leaves ${path} laid out as without JavaScript`, async ({ page }) => {
				await recordCspViolations(page);
				await arrange(page);
				await page.goto(path);
				expect(await page.locator('html').getAttribute('data-gate')).toBeNull();
				await expectFallback(page, fragment, `${path}, its client entry that ${failure}`);
			});
		}
	});
}

test('the 404 page is laid out as without JavaScript when its client entry fails', async ({
	page,
}) => {
	await recordCspViolations(page);
	await failClientEntry(page);
	const response = await page.goto('/nowhere');
	expect(response?.status()).toBe(404);
	await expectFallback(page, null, 'the 404 page, its client entry failed');
});

test.describe('a document rendered with the gate', () => {
	test.use({ introSeen: false });

	test('is laid out without the gate, the intro seen meanwhile', async ({ page }) => {
		await recordCspViolations(page);
		// The cookie set after the request, as the gate skipped in another tab of the session sets it.
		await page.addInitScript(
			({ cookie, className }) => {
				// biome-ignore lint/suspicious/noDocumentCookie: the inline script of the page reads it.
				document.cookie = `${cookie.name}=${cookie.value}; Path=/`;
				const focused: string[] = [];
				window.e2eGateFocus = focused;
				document.addEventListener(
					'focusin',
					(event) => {
						if (event.target instanceof Element && event.target.closest(`.${className}`) !== null) {
							focused.push(event.target.outerHTML);
						}
					},
					true,
				);
			},
			{ cookie: INTRO_SEEN_COOKIE, className: GATE_CLASS },
		);
		await failClientEntry(page);
		const response = await page.goto('/skills');
		expect(await response?.text(), 'the gate rendered').toContain('jaGate');
		await expect(page.locator('html')).not.toHaveAttribute('data-gate');
		// The gate's markup, found by its class: a role query finds nothing hidden.
		const markup = page.locator(`.${GATE_CLASS}`);
		await expect(markup).toHaveCount(1);
		await expect(markup).toBeHidden();
		await expectFallback(page, null, '/skills rendered with the gate, its client entry failed');
		expect(
			await page.evaluate(() => window.e2eGateFocus ?? []),
			'focus given to the hidden gate',
		).toEqual([]);
	});
});

test('keeps the block at the top of an output scrolled before the failure at the top of the window', async ({
	page,
}) => {
	const { promise: held, resolve: fail } = Promise.withResolvers<void>();
	await failClientEntry(page, held);
	await page.goto('/legal', { waitUntil: 'domcontentloaded' });
	const output = page.locator('[data-output]');
	await expect
		.poll(() => output.evaluate((element) => getComputedStyle(element).overflowY))
		.toBe('auto');
	const index = await output.evaluate((element) => {
		element.scrollTop = Math.round((element.scrollHeight - element.clientHeight) / 2);
		const top = element.getBoundingClientRect().top;
		const blocks = Array.from(element.querySelectorAll('[data-block]'));
		return blocks.findIndex((block) => block.getBoundingClientRect().bottom > top);
	});
	expect(index, 'a block below the first at the top of the output').toBeGreaterThan(0);
	fail();
	await expect.poll(() => startFailed(page)).toBe(true);
	await expectPageScrollsAsDocument(page);
	await expectFocusUnmoved(page);
	await expectAtTop(page, `[data-output] [data-block] >> nth=${index}`, 'the block');
});

test.describe('a client entry that starts once the page is laid out without it', () => {
	// The client entry throws, so the inline script lays the page out, then imports the real one.
	test.use({ pageErrors: [ENTRY_ERROR] });

	test('takes the page over', async ({ page }) => {
		await replaceClientEntry(page, LATE_ENTRY);
		await page.goto(`/legal#${firstSection.slug}`);
		await expect.poll(() => startFailed(page)).toBe(true);
		await expectPageScrollsAsDocument(page);
		await startLate(page);
		await expect.poll(() => page.evaluate(() => window.jaStart?.started)).toBe(true);
		await expect(page.locator('.terminal')).toHaveAttribute('data-screens', 'fit');
		expect(await documentScroll(page), 'the page one window high again').toEqual({
			scrollY: 0,
			maxScrollY: 0,
		});
		await expect(page.locator(`[id="${firstSection.slug}"]`)).toBeInViewport();
		const sound = statusBar(page).getByRole('button', { name: SEED.labels.sound });
		await expect(sound).toHaveAttribute('aria-pressed', 'true');
		await sound.click();
		await expect(sound, 'the sound toggle handled by the application').toHaveAttribute(
			'aria-pressed',
			'false',
		);
	});
});

test('a normal load keeps the layout of the application, with no request of its own', async ({
	page,
}) => {
	await page.addInitScript(() => {
		const layouts: (string | null)[] = [];
		window.e2eLayouts = layouts;
		new MutationObserver((records) => {
			for (const record of records) {
				layouts.push(record.oldValue);
			}
		}).observe(document, {
			subtree: true,
			attributes: true,
			attributeFilter: ['data-screens'],
			attributeOldValue: true,
		});
	});
	const requests: Request[] = [];
	page.on('request', (request) => {
		requests.push(request);
	});
	const response = await page.goto('/skills');
	await waitForTerminal(page);
	expect(await page.evaluate(() => window.jaStart?.started)).toBe(true);
	// A delay set after the inline script's, at the load event: it ends after the script's.
	await page.evaluate(
		(delay) => new Promise((resolve) => setTimeout(resolve, delay)),
		START_TIMEOUT_MS,
	);
	expect(
		await page.evaluate(() => ({
			started: window.jaStart?.started,
			failed: window.jaStart?.failed,
		})),
	).toEqual({ started: true, failed: false });
	await expect(page.locator('.terminal')).toHaveAttribute('data-screens', 'fit');
	const layouts = [
		...(await page.evaluate(() => window.e2eLayouts ?? [])),
		await page.locator('.terminal').getAttribute('data-screens'),
	];
	expect(layouts, 'the layouts of the application only').not.toContain('scroll');
	expect(layouts[0], 'as the server renders it first').toBeNull();
	expect(layouts).toContain('measure');
	expect(layouts.at(-1)).toBe('fit');
	const html = (await response?.text()) ?? '';
	const referenced = requests
		.map((request) => new URL(request.url()))
		.filter((url) => url.href !== response?.url())
		.filter((url) => !html.includes(`"${url.pathname}"`));
	expect(referenced, 'requests for what the document does not name').toEqual([]);
	expect(
		requests.filter((request) => CLIENT_ENTRY.test(new URL(request.url()).pathname)),
	).toHaveLength(1);
});
