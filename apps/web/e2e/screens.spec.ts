import type { Page } from '@playwright/test';
import { expect, test } from './support/fixtures.ts';
import { SEED } from './support/seed.ts';
import {
	announcer,
	CONTENT_PATHS,
	commandInput,
	pagerPosition,
	runCommand,
	statusBar,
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

interface ScreenLayout {
	readonly mode: string | null;
	readonly position: number;
	readonly count: number;
	readonly page: string | null;
	readonly visibleBlocks: number;
	/** Visible blocks that are not entirely inside the output area. */
	readonly clipped: readonly string[];
	readonly outputOverflow: number;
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
				return box.top < area.top - 1 || box.bottom > area.bottom + 1;
			})
			.map((block) => (block.textContent ?? '').slice(0, 40));
		const root = document.documentElement;
		return {
			mode: terminal?.getAttribute('data-screens') ?? null,
			position,
			count,
			page: new URL(window.location.href).searchParams.get('page'),
			visibleBlocks: visible.length,
			clipped,
			outputOverflow: output.scrollHeight - output.clientHeight,
			documentOverflowX: root.scrollWidth - root.clientWidth,
			documentOverflowY: root.scrollHeight - root.clientHeight,
			hiddenBlocks: blocks.length - visible.length,
		};
	});
}

/** Waits a few frames: the output is split again one frame after a size change. */
async function nextFrames(page: Page): Promise<void> {
	await page.evaluate(async () => {
		for (let frame = 0; frame < 3; frame += 1) {
			await new Promise((resolve) => requestAnimationFrame(resolve));
		}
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
		const layout = await screenLayout(page);
		const label = `${path} screen ${screen}/${first.count}`;
		expect(layout.page, `${label}: ?page`).toBe(screen === 1 ? null : String(screen));
		expect(layout.visibleBlocks, `${label}: shows blocks`).toBeGreaterThan(0);
		expect(layout.clipped, `${label}: clipped blocks`).toEqual([]);
		expect(layout.outputOverflow, `${label}: the output does not scroll`).toBeLessThanOrEqual(1);
		expect(layout.documentOverflowY, `${label}: the page does not scroll`).toBeLessThanOrEqual(1);
	}
	await expect(next).toBeDisabled();
	return first.count;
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
		await expect(announcer(page)).toHaveText(`Screen 2 of ${count}`);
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

	test('increased text spacing never clips text', async ({ page }) => {
		for (const path of ['/skills', '/legal']) {
			await page.goto(path);
			await waitForTerminal(page);
			await page.addStyleTag({
				content: `* { line-height: 1.5 !important; letter-spacing: 0.12em !important;
					word-spacing: 0.16em !important; }
				p { margin-bottom: 2em !important; }`,
			});
			await nextFrames(page);
			await expectScreens(page, `${path} with text spacing`);
		}
	});
});
