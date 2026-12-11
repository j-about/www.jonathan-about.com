import {
	lineColumns,
	NARROW_FONT_SIZE_PX,
	NARROW_GUTTER_PX,
	SMALLEST_VIEWPORT,
	SMALLEST_VIEWPORT_COLUMNS,
} from '@jonathan-about/shared/terminal';
import type { Page } from '@playwright/test';
import { expect, test } from './support/fixtures.ts';
import { SEED } from './support/seed.ts';
import {
	announcer,
	CONTENT_PATHS,
	commandInput,
	expectWholePlaceholder,
	nextFrames,
	pagerPosition,
	runCommand,
	statusBar,
	TEXT_SPACING_CSS,
	waitForTerminal,
} from './support/terminal.ts';

interface ScreenSize {
	readonly name: string;
	readonly viewport: { readonly width: number; readonly height: number };
	readonly deviceScaleFactor: number;
}

/** Window sizes in CSS pixels; 200 % zoom of a 1280x800 window is 640x400 at scale 2. */
const SIZES: readonly ScreenSize[] = [
	{ name: '320x568', viewport: { width: 320, height: 568 }, deviceScaleFactor: 1 },
	{ name: '390x844', viewport: { width: 390, height: 844 }, deviceScaleFactor: 1 },
	{ name: '768x1024', viewport: { width: 768, height: 1024 }, deviceScaleFactor: 1 },
	{ name: '1280x800', viewport: { width: 1280, height: 800 }, deviceScaleFactor: 1 },
	{ name: '1920x1080', viewport: { width: 1920, height: 1080 }, deviceScaleFactor: 1 },
	{ name: '1280x800 at 200 %', viewport: { width: 640, height: 400 }, deviceScaleFactor: 2 },
];

const PATHS = [...CONTENT_PATHS, '/nope'];

declare global {
	interface Window {
		/** Values of the layout shifts of the page, where the browser reports them. */
		layoutShifts?: number[];
	}
}

interface ScreenLayout {
	readonly mode: string | null;
	readonly position: number;
	readonly count: number;
	readonly page: string | null;
	readonly visibleBlocks: number;
	/** Visible blocks that are not entirely inside the output area. */
	readonly clipped: readonly string[];
	/**
	 * By how many pixels the content shown passes the bottom of the output
	 * area, fractions included: the lowest bottom margin of its elements.
	 */
	readonly outputOverflow: number;
	/** By how many pixels the output scrolls, where the browser tells (`scrollTopMax`, Firefox). */
	readonly outputScrollRange: number | null;
	readonly documentOverflowX: number;
	readonly documentOverflowY: number;
	readonly hiddenBlocks: number;
}

async function screenLayout(page: Page): Promise<ScreenLayout> {
	return page.evaluate(() => {
		const terminal = document.querySelector('.terminal');
		const output = document.querySelector<HTMLElement>('main > .output');
		const pager = document.querySelector('[data-pager-position]')?.textContent ?? '1/1';
		const [position = 1, count = 1] = pager.split('/').map(Number);
		if (output === null) {
			throw new Error('the page has no output');
		}
		const area = output.getBoundingClientRect();
		const blocks = [...output.querySelectorAll<HTMLElement>('[data-block]')];
		const visible = blocks.filter((block) => block.closest('[data-screen-hidden]') === null);
		const clipped = visible
			.filter((block) => {
				const box = block.getBoundingClientRect();
				return box.top < area.top || box.bottom > area.bottom;
			})
			.map((block) => (block.textContent ?? '').slice(0, 40));
		const shown = [...output.querySelectorAll('*')].filter(
			(element) =>
				element.closest('[data-screen-hidden]') === null && element.getClientRects().length > 0,
		);
		const contentEnd = Math.max(
			area.top,
			...shown.map((element) => {
				const style = getComputedStyle(element);
				const margin = style.display === 'inline' ? 0 : Number.parseFloat(style.marginBottom);
				return element.getBoundingClientRect().bottom + Math.max(0, margin);
			}),
		);
		const outputStyle = getComputedStyle(output);
		const end =
			area.bottom -
			Number.parseFloat(outputStyle.borderBottomWidth) -
			Number.parseFloat(outputStyle.paddingBottom);
		const scrollRange: unknown = Reflect.get(output, 'scrollTopMax');
		const root = document.documentElement;
		return {
			mode: terminal?.getAttribute('data-screens') ?? null,
			position,
			count,
			page: new URL(window.location.href).searchParams.get('page'),
			visibleBlocks: visible.length,
			clipped,
			outputOverflow: Math.max(contentEnd - end, output.scrollHeight - output.clientHeight),
			outputScrollRange: typeof scrollRange === 'number' ? scrollRange : null,
			documentOverflowX: root.scrollWidth - root.clientWidth,
			documentOverflowY: root.scrollHeight - root.clientHeight,
			hiddenBlocks: blocks.length - visible.length,
		};
	});
}

/** Checks every screen of the page: nothing clipped, nothing scrolls, `?page` follows. */
async function expectScreens(page: Page, path: string): Promise<number> {
	const first = await screenLayout(page);
	expect(first.documentOverflowX, `${path}: no horizontal scrolling`).toBeLessThanOrEqual(0);
	if (first.mode === 'scroll') {
		expect(first.hiddenBlocks, `${path}: scroll mode shows every block`).toBe(0);
		expect(first.page, `${path}: scroll mode has no ?page`).toBeNull();
		return 0;
	}
	expect(first.mode, path).toBe('fit');
	const next = statusBar(page).getByRole('button', { name: SEED.labels.next });
	for (let screen = 1; screen <= first.count; screen += 1) {
		if (screen > 1) {
			await next.click();
			await expect(pagerPosition(page)).toHaveText(`${screen}/${first.count}`);
		}
		await expectScreen(page, `${path} screen ${screen}/${first.count}`);
	}
	await expect(next).toBeDisabled();
	return first.count;
}

/** Checks the screen shown: blocks shown, nothing clipped, nothing scrolls, `?page` follows. */
async function expectScreen(page: Page, label: string): Promise<void> {
	const layout = await screenLayout(page);
	expect(layout.mode, `${label}: split`).toBe('fit');
	expect(layout.page, `${label}: ?page`).toBe(
		layout.position === 1 ? null : String(layout.position),
	);
	expect(layout.visibleBlocks, `${label}: shows blocks`).toBeGreaterThan(0);
	expect(layout.clipped, `${label}: clipped blocks`).toEqual([]);
	expect(layout.outputOverflow, `${label}: the output does not scroll`).toBeLessThanOrEqual(0);
	if (layout.outputScrollRange !== null) {
		expect(layout.outputScrollRange, `${label}: the output scrolls by nothing`).toBe(0);
	}
	expect(layout.documentOverflowY, `${label}: the page does not scroll`).toBeLessThanOrEqual(0);
}

/** Holds the website's style sheet until `release` is called: the script runs first. */
async function holdStylesheet(page: Page): Promise<() => void> {
	let release = (): void => {};
	const released = new Promise<void>((resolve) => {
		release = resolve;
	});
	await page.route(/\/assets\/[^/]+\.css$/, async (route) => {
		await released;
		await route.continue();
	});
	return release;
}

/** Loads `path` with the style sheet held until the client has started. */
async function gotoBeforeStylesheet(page: Page, path: string): Promise<void> {
	const release = await holdStylesheet(page);
	await page.goto(path, { waitUntil: 'domcontentloaded' });
	await expect(page.locator('.terminal'), 'the client runs before the style sheet').toHaveAttribute(
		'data-screens',
	);
	release();
	await waitForTerminal(page);
}

for (const size of SIZES) {
	test.describe(`screens at ${size.name}`, () => {
		test.use({ viewport: size.viewport, deviceScaleFactor: size.deviceScaleFactor });

		test('every page fits its screens without clipping', async ({ page }) => {
			test.slow();
			const counts = new Map<string, number>();
			for (const path of PATHS) {
				await page.goto(path);
				await waitForTerminal(page);
				counts.set(path, await expectScreens(page, path));
			}
			test.info().annotations.push({
				type: 'screens',
				description: [...counts].map(([path, count]) => `${path}: ${count || 'scroll'}`).join(', '),
			});
			if (size.viewport.width === 320) {
				expect(counts.get('/skills'), 'the skills page is split at 320x568').toBeGreaterThan(1);
			}
		});
	});
}

for (const size of SIZES) {
	test.describe(`text spacing after load at ${size.name}`, () => {
		test.use({ viewport: size.viewport, deviceScaleFactor: size.deviceScaleFactor });

		test('every page is split again to fit, or scrolls', async ({ page }) => {
			test.slow();
			for (const path of PATHS) {
				await page.goto(path);
				await waitForTerminal(page);
				await page.addStyleTag({ content: TEXT_SPACING_CSS });
				await nextFrames(page);
				await expectScreens(page, `${path} with text spacing added after load`);
			}
		});
	});
}

for (const size of SIZES) {
	test.describe(`command line at ${size.name}`, () => {
		test.use({ viewport: size.viewport, deviceScaleFactor: size.deviceScaleFactor });

		test('the field shows its whole placeholder and the help button, with and without text spacing', async ({
			page,
		}) => {
			await page.goto('/');
			await waitForTerminal(page);
			const help = statusBar(page).getByRole('button', { name: SEED.labels.help, exact: true });
			for (const spacing of [false, true]) {
				const label = spacing ? 'with text spacing' : 'without text spacing';
				if (spacing) {
					await page.addStyleTag({ content: TEXT_SPACING_CSS });
					await nextFrames(page);
				}
				await expectWholePlaceholder(page, label);
				const box = await help.boundingBox();
				if (box === null) {
					throw new Error(`the help button is not laid out ${label}`);
				}
				expect(box.x, `left of the help button ${label}`).toBeGreaterThanOrEqual(0);
				expect(box.x + box.width, `right of the help button ${label}`).toBeLessThanOrEqual(
					size.viewport.width,
				);
			}
		});
	});
}

test.describe('screens', () => {
	test.use({ viewport: { width: 320, height: 568 } });

	test('?page=n is clamped, absent on the first screen and not canonical', async ({ page }) => {
		await page.goto('/skills?page=99');
		await waitForTerminal(page);
		const count = Number((await pagerPosition(page).textContent())?.split('/')[1]);
		expect(count).toBeGreaterThan(1);
		await expect(page).toHaveURL(`/skills?page=${count}`);
		await expect(pagerPosition(page)).toHaveText(`${count}/${count}`);
		const canonical = await page.locator('link[rel="canonical"]').getAttribute('href');
		expect(canonical).not.toContain('page=');

		await page.goto('/skills?page=1');
		await waitForTerminal(page);
		await expect(page).toHaveURL('/skills');
		await page.goto('/skills?page=abc');
		await waitForTerminal(page);
		await expect(page).toHaveURL('/skills');
		await expect(pagerPosition(page)).toHaveText(`1/${count}`);
	});

	test('the sitemap lists no ?page addresses', async ({ request }) => {
		const sitemap = await (await request.get('/sitemap.xml')).text();
		expect(sitemap).toContain('<loc>');
		expect(sitemap).not.toContain('page=');
	});

	test('Page Down, Page Up and the arrows change screens outside the command line', async ({
		page,
	}) => {
		await page.goto('/skills');
		await waitForTerminal(page);
		const count = Number((await pagerPosition(page).textContent())?.split('/')[1]);
		expect(count).toBeGreaterThan(1);

		await page.keyboard.press('PageDown');
		await expect(pagerPosition(page)).toHaveText(`2/${count}`);
		await expect(page).toHaveURL('/skills?page=2');
		await expect(announcer(page)).toHaveText(
			SEED.labels.screenAnnouncement
				.replaceAll('{position}', '2')
				.replaceAll('{count}', String(count)),
		);
		await page.keyboard.press('PageUp');
		await expect(pagerPosition(page)).toHaveText(`1/${count}`);
		await page.keyboard.press('ArrowDown');
		await expect(pagerPosition(page)).toHaveText(`2/${count}`);
		await page.keyboard.press('ArrowLeft');
		await expect(pagerPosition(page)).toHaveText(`1/${count}`);
		await page.keyboard.press('ArrowRight');
		await expect(pagerPosition(page)).toHaveText(`2/${count}`);
		await page.keyboard.press('ArrowUp');
		await expect(pagerPosition(page)).toHaveText(`1/${count}`);

		await commandInput(page).focus();
		await page.keyboard.press('ArrowDown');
		await page.keyboard.press('ArrowRight');
		await expect(pagerPosition(page)).toHaveText(`1/${count}`);
		await page.keyboard.press('PageDown');
		await expect(pagerPosition(page)).toHaveText(`2/${count}`);
		await expect(commandInput(page)).toBeFocused();
	});

	test('focus on a block of another screen shows that screen', async ({ page }) => {
		await page.goto('/legal');
		await waitForTerminal(page);
		await expect(pagerPosition(page)).toHaveText(/^1\//);
		const lastLink = page.locator('main > .output a').last();
		await lastLink.focus();
		await expect(lastLink).toBeInViewport();
		await expect(pagerPosition(page)).not.toHaveText(/^1\//);
	});

	test('a fragment opens the screen that holds its target', async ({ page }) => {
		const section = SEED.legalSections.at(-1);
		if (section === undefined) {
			throw new Error('the seed has no legal section');
		}
		await page.goto(`/legal#${section.slug}`);
		await waitForTerminal(page);
		await expect(page.locator(`section#${section.slug} h2`)).toBeInViewport();
		await expect(pagerPosition(page)).not.toHaveText(/^1\//);
	});

	test('the screen of the address opens when the style sheet applies after the script', async ({
		page,
	}) => {
		const section = SEED.legalSections.at(-1);
		if (section === undefined) {
			throw new Error('the seed has no legal section');
		}
		await gotoBeforeStylesheet(page, `/legal#${section.slug}`);
		await expect(page.locator(`section#${section.slug} h2`)).toBeInViewport();
		await expect(pagerPosition(page)).not.toHaveText(/^1\//);
		await expectScreen(page, `/legal#${section.slug}`);

		await gotoBeforeStylesheet(page, '/skills?page=2');
		await expect(pagerPosition(page)).toHaveText(/^2\//);
		await expect(page).toHaveURL('/skills?page=2');
		await expectScreen(page, '/skills?page=2');
	});

	test('a command prints on screens that each fit', async ({ page }) => {
		for (const viewport of [
			{ width: 320, height: 568 },
			{ width: 1280, height: 800 },
		]) {
			await page.setViewportSize(viewport);
			await page.goto('/');
			await waitForTerminal(page);
			for (const command of ['ls', 'skils', 'help', 'cat', 'foo', 'sound', 'sound', 'ls']) {
				await runCommand(page, command);
			}
			const layout = await screenLayout(page);
			expect(
				layout.count,
				`the commands need several screens at ${viewport.width}`,
			).toBeGreaterThan(1);
			expect(layout.position).toBe(layout.count);
			const previous = statusBar(page).getByRole('button', { name: SEED.labels.previous });
			for (let screen = layout.count; screen >= 1; screen -= 1) {
				if (screen < layout.count) {
					await previous.click();
					await expect(pagerPosition(page)).toHaveText(`${screen}/${layout.count}`);
				}
				await expectScreen(page, `commands at ${viewport.width}, screen ${screen}/${layout.count}`);
			}
		}
	});

	test('resizing the window splits the output again', async ({ page }) => {
		await page.goto('/skills');
		await waitForTerminal(page);
		const narrow = Number((await pagerPosition(page).textContent())?.split('/')[1]);
		expect(narrow).toBeGreaterThan(1);
		await page.setViewportSize({ width: 1920, height: 1080 });
		await expect
			.poll(async () => Number((await pagerPosition(page).textContent())?.split('/')[1]))
			.toBeLessThan(narrow);
		await expectScreens(page, '/skills at 1920x1080');
	});

	test('command output prints on the last screen', async ({ page }) => {
		await page.goto('/skills');
		await waitForTerminal(page);
		await runCommand(page, 'help');
		const layout = await screenLayout(page);
		expect(layout.position).toBe(layout.count);
		await expect(page.getByRole('log')).toBeInViewport();
	});
});

/** More Tab stops than the main area of a page has: Tab has gone round when it reaches this many. */
const MAX_TAB_STOPS = 100;

/** What Tab reaches in the main area of the page: the output itself, and logo boxes by name. */
interface MainTabStops {
	readonly output: number;
	readonly logos: readonly string[];
}

/**
 * Presses Tab from the skip link until focus reaches the console, after the
 * main area. Focus on a block of another screen shows that screen.
 */
async function mainTabStops(page: Page): Promise<MainTabStops> {
	await page.locator('.skip-link').focus();
	let output = 0;
	const logos: string[] = [];
	for (let stops = 0; stops < MAX_TAB_STOPS; stops += 1) {
		await page.keyboard.press('Tab');
		const stop = await page.evaluate(() => {
			const active = document.activeElement;
			if (active === null || active === document.body || active.closest('.console') !== null) {
				return null;
			}
			return {
				output: active.matches('main > .output'),
				logo: active.matches('.ascii-logo') ? (active.getAttribute('aria-label') ?? '') : null,
			};
		});
		if (stop === null) {
			return { output, logos };
		}
		output += stop.output ? 1 : 0;
		if (stop.logo !== null) {
			logos.push(stop.logo);
		}
	}
	throw new Error('Tab never reached the console');
}

/** Shows screen `target` of the page with the status bar's previous and next buttons. */
async function goToScreen(page: Page, target: number): Promise<void> {
	const previous = statusBar(page).getByRole('button', { name: SEED.labels.previous });
	const next = statusBar(page).getByRole('button', { name: SEED.labels.next });
	const { count } = await screenLayout(page);
	for (let moves = 0; moves < count; moves += 1) {
		const { position } = await screenLayout(page);
		if (position === target) {
			return;
		}
		await (position < target ? next : previous).click();
		await expect(pagerPosition(page)).not.toHaveText(`${position}/${count}`);
	}
	await expect(pagerPosition(page)).toHaveText(`${target}/${count}`);
}

/** Names of the logos shown whose drawing passes their box, by any fraction of a pixel. */
async function wideLogos(page: Page): Promise<string[]> {
	return page.evaluate(() =>
		[...document.querySelectorAll<HTMLElement>('main > .output .ascii-logo')]
			.filter((box) => {
				const art = box.querySelector('pre');
				if (art === null || box.closest('[data-screen-hidden]') !== null) {
					return false;
				}
				const drawing = document.createRange();
				drawing.selectNodeContents(art);
				return drawing.getBoundingClientRect().right > art.getBoundingClientRect().right;
			})
			.map((box) => box.getAttribute('aria-label') ?? ''),
	);
}

/*
 * Layout places boxes at fractions of a pixel: a screen that passes the
 * output by half a pixel, or a logo its box by a third, lets it scroll by
 * that much, and Chromium and Firefox then make it a Tab stop. Each page is
 * checked on every screen, with a mouse and on a touch screen (the projects),
 * with and without text spacing.
 */
test.describe('Tab stops at 320x568', () => {
	test.use({ viewport: SMALLEST_VIEWPORT });

	for (const spacing of [false, true]) {
		const condition = spacing ? 'with text spacing' : 'without text spacing';

		test(`Tab reaches neither the output nor a logo, ${condition}: nothing that fits overflows`, async ({
			page,
		}) => {
			test.slow();
			for (const path of PATHS) {
				const label = `${path} ${condition}`;
				await page.goto(path);
				await waitForTerminal(page);
				if (spacing) {
					await page.addStyleTag({ content: TEXT_SPACING_CSS });
					await nextFrames(page);
				}
				const { mode, count } = await screenLayout(page);
				for (let screen = 1; screen <= count; screen += 1) {
					const where = `${label}, screen ${screen}/${count}`;
					await goToScreen(page, screen);
					if (mode === 'fit') {
						await expectScreen(page, where);
					} else {
						expect(mode, `${label}: split or scrolls`).toBe('scroll');
					}
					expect(await wideLogos(page), `${where}: logos within their box`).toEqual([]);
					expect(await mainTabStops(page), `${where}: Tab stops`).toEqual({
						output: 0,
						logos: [],
					});
				}
			}
		});
	}
});

/** 1280x720 at 200 % zoom: /legal has a section too tall for a screen, in every browser. */
test.describe('screens at 200 % zoom', () => {
	test.use({ viewport: { width: 640, height: 360 }, deviceScaleFactor: 2 });

	test('a fragment scrolls its target into view when the page scrolls', async ({ page }) => {
		const section = SEED.legalSections.at(-1);
		if (section === undefined) {
			throw new Error('the seed has no legal section');
		}
		const heading = page.locator(`section#${section.slug} h2`);
		await page.goto(`/legal#${section.slug}`);
		await waitForTerminal(page);
		expect((await screenLayout(page)).mode, '/legal scrolls at 200 % zoom').toBe('scroll');
		await expect(heading).toBeInViewport();

		await page.goto('/');
		await gotoBeforeStylesheet(page, `/legal#${section.slug}`);
		expect((await screenLayout(page)).mode).toBe('scroll');
		await expect(heading).toBeInViewport();
	});

	test('a page that scrolls keeps its place when it is split again', async ({ page }) => {
		const section = SEED.legalSections.at(-1);
		if (section === undefined) {
			throw new Error('the seed has no legal section');
		}
		const heading = page.locator(`section#${section.slug} h2`);
		await page.goto('/legal');
		await waitForTerminal(page);
		expect((await screenLayout(page)).mode, '/legal scrolls at 200 % zoom').toBe('scroll');
		await heading.evaluate((element) => {
			element.scrollIntoView();
		});
		const top = (): Promise<number> =>
			heading.evaluate((element) => element.getBoundingClientRect().top);
		const before = await top();
		expect(await page.evaluate(() => window.scrollY)).toBeGreaterThan(0);
		await page.setViewportSize({ width: 640, height: 340 });
		await nextFrames(page);
		expect((await screenLayout(page)).mode).toBe('scroll');
		expect(Math.abs((await top()) - before), 'the heading stays where it was').toBeLessThanOrEqual(
			1,
		);
	});
});

test.describe('ASCII logo', () => {
	test.use({ viewport: SMALLEST_VIEWPORT });

	const projects = SEED.projects.filter((project) => project.asciiLogo !== null);

	/** By how many pixels the drawing is wider than its box: what the box clips. */
	async function artOverflow(page: Page): Promise<number> {
		return page.locator('.ascii-logo pre').evaluate((art) => art.scrollWidth - art.clientWidth);
	}

	/**
	 * How the logo is drawn: its font size, and its width in whole pixels, as
	 * the box's, without the fraction of a pixel that font sizes leave.
	 */
	interface LogoDrawing {
		readonly fontSize: number;
		readonly width: number;
		readonly boxWidth: number;
	}

	/**
	 * Replaces the art of the logo shown with one row of `line`, sized as
	 * `AsciiLogo` sizes it, and reads how it is drawn once the output is split
	 * again.
	 */
	async function drawLine(page: Page, line: string): Promise<LogoDrawing> {
		await page.locator('.ascii-logo pre').evaluate(
			(art, { text, columns }) => {
				art.textContent = text;
				art.style.setProperty('--ascii-columns', String(columns));
				art.style.setProperty('--ascii-rows', '1');
			},
			{ text: line, columns: lineColumns(line) },
		);
		await nextFrames(page);
		return page.locator('.ascii-logo').evaluate((box) => {
			const art = box.querySelector('pre');
			if (art === null) {
				throw new Error('the logo has no art');
			}
			const drawing = document.createRange();
			drawing.selectNodeContents(art);
			return {
				fontSize: Number.parseFloat(getComputedStyle(art).fontSize),
				width: Math.floor(drawing.getBoundingClientRect().width),
				boxWidth: box.clientWidth,
			};
		});
	}

	test(`draws ${SMALLEST_VIEWPORT_COLUMNS} columns at the text size at 320x568, one more smaller`, async ({
		page,
	}) => {
		const [project] = projects;
		if (project === undefined) {
			throw new Error('the seed has no project with a logo');
		}
		await page.goto(`/projects/${project.slug}`);
		await waitForTerminal(page);
		expect(
			await page.locator('body').evaluate((body) => getComputedStyle(body).fontSize),
			'the text size of the smallest viewport',
		).toBe(`${NARROW_FONT_SIZE_PX}px`);
		const widest = await drawLine(page, '#'.repeat(SMALLEST_VIEWPORT_COLUMNS));
		expect(widest.boxWidth, 'the box between the gutters, no scroll bar reserved').toBe(
			SMALLEST_VIEWPORT.width - 2 * NARROW_GUTTER_PX,
		);
		expect(widest.fontSize, `${SMALLEST_VIEWPORT_COLUMNS} columns at the text size`).toBe(
			NARROW_FONT_SIZE_PX,
		);
		expect(widest.width, 'the drawing within its box').toBeLessThanOrEqual(widest.boxWidth);
		const wider = await drawLine(page, '#'.repeat(SMALLEST_VIEWPORT_COLUMNS + 1));
		expect(wider.fontSize, 'one column more, drawn smaller').toBeLessThan(NARROW_FONT_SIZE_PX);
		expect(wider.width, 'the drawing within its box').toBeLessThanOrEqual(wider.boxWidth);
	});

	test('a project page fits its screens at 320x568, without layout shift', async ({ page }) => {
		expect(projects.length, 'the seed has a project with a logo').toBeGreaterThan(0);
		await page.addInitScript(() => {
			const shifts: number[] = [];
			window.layoutShifts = shifts;
			if (PerformanceObserver.supportedEntryTypes.includes('layout-shift')) {
				new PerformanceObserver((list) => {
					for (const entry of list.getEntries()) {
						const value: unknown = Reflect.get(entry, 'value');
						shifts.push(typeof value === 'number' ? value : Number.NaN);
					}
				}).observe({ type: 'layout-shift', buffered: true });
			}
		});
		for (const project of projects) {
			const path = `/projects/${project.slug}`;
			await page.goto(path);
			await waitForTerminal(page);
			await nextFrames(page);
			expect(await page.evaluate(() => window.layoutShifts), `${path}: layout shifts`).toEqual([]);
			await expect(page.getByRole('heading', { level: 1 })).toBeInViewport();
			await expect(page.getByRole('img', { name: project.title })).toBeInViewport();
			expect(await artOverflow(page), `${path}: the logo is not clipped`).toBeLessThanOrEqual(0);
			expect(await expectScreens(page, path), `${path}: split into screens`).toBeGreaterThan(0);
			await expect(
				page.getByRole('img', { name: project.title }),
				`${path}: no Tab stop for a logo that does not scroll`,
			).not.toHaveAttribute('tabindex');
		}
	});

	/*
	 * Under text spacing at 320x568, the 44 px targets of a touch screen make
	 * the menu, the command line and the status bar so tall that the heading
	 * and the logo, even at half the text size, do not fit the output: the
	 * page scrolls. With a mouse, the logo fits its screen.
	 */
	test('the logo stays whole under text spacing, on its screen with a mouse, on a page that scrolls on a touch screen', async ({
		page,
	}) => {
		for (const project of projects) {
			const path = `/projects/${project.slug}`;
			await page.goto(path);
			await waitForTerminal(page);
			await page.addStyleTag({ content: TEXT_SPACING_CSS });
			await nextFrames(page);
			expect(await artOverflow(page), `${path}: the logo is not clipped`).toBeLessThanOrEqual(0);
			await expect(page.getByRole('img', { name: project.title })).toBeInViewport();
			const screens = await expectScreens(page, `${path} with text spacing`);
			if (await page.evaluate(() => window.matchMedia('(pointer: coarse)').matches)) {
				expect(screens, `${path}: the page scrolls`).toBe(0);
			} else {
				expect(screens, `${path}: split into screens`).toBeGreaterThan(0);
			}
		}
	});
});
