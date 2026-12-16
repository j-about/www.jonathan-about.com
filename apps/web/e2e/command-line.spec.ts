import { SMALLEST_VIEWPORT } from '@jonathan-about/shared/terminal';
import type { Locator, Page } from '@playwright/test';
import {
	adminAuthorization,
	readSiteSettings,
	requestSiteSettingsUpdate,
	updateSiteSettings,
} from './support/directus.ts';
import { expect, test } from './support/fixtures.ts';
import { expectIntroPlaying, expectPageRevealed } from './support/intro.ts';
import { SEED } from './support/seed.ts';
import {
	commandInput,
	expectPageShown,
	expectWholePlaceholder,
	nextFrames,
	output,
	PROMPT,
	pagePrompt,
	runCommand,
	statusBar,
	TEXT_SPACING_CSS,
	waitForTerminal,
} from './support/terminal.ts';

/** Time a content change may take to reach the website. */
const PROPAGATION_TIMEOUT_MS = 10_000;

/**
 * A placeholder of 24 characters, the most the validation of
 * `ui_command_placeholder` accepts, made of short words as a hint is.
 */
const LONGEST_PLACEHOLDER = 'type ls, cd or cat, help';

/** Length of the longest slug the validation of `projects.slug` accepts (`string(64)`). */
const SLUG_MAX_LENGTH = 64;

function transcript(page: Page): Locator {
	return page.getByRole('log');
}

function firstProject(): (typeof SEED.projects)[number] {
	const project = SEED.projects[0];
	if (project === undefined) {
		throw new Error('the seed has no project');
	}
	return project;
}

test.describe('command line', () => {
	test.beforeEach(async ({ page }) => {
		await page.goto('/');
		await waitForTerminal(page);
	});

	test('sits at the bottom of the window, labelled by its placeholder', async ({ page }) => {
		const input = commandInput(page);
		await expect(input).toHaveAttribute('placeholder', SEED.labels.commandPlaceholder);
		const viewport = page.viewportSize();
		const bar = await page.locator('footer.console').boundingBox();
		expect(viewport).not.toBeNull();
		expect(bar).not.toBeNull();
		if (viewport !== null && bar !== null) {
			expect(Math.abs(bar.y + bar.height - viewport.height)).toBeLessThanOrEqual(1);
		}
	});

	test('the output goes to a log that is in the page before the first command', async ({
		page,
	}) => {
		const log = transcript(page);
		await expect(log).toHaveCount(1);
		await expect(log).toBeEmpty();
		const region = await log.elementHandle();
		await runCommand(page, 'help');
		await expect(log).toContainText(`${PROMPT} help`);
		expect(
			await region?.evaluate((element) => element.isConnected && element.getAttribute('role')),
			'the output is added to the log that was there',
		).toBe('log');

		await runCommand(page, 'clear');
		await expect(log).toHaveCount(1);
		await expect(log).toBeEmpty();
		await runCommand(page, 'cd skills');
		await expectPageShown(page, '/skills', 'cd skills');
		await expect(log).toHaveCount(1);
		await expect(log).toBeEmpty();
	});

	test('help prints every command with its description', async ({ page }) => {
		await runCommand(page, 'help');
		const log = transcript(page);
		await expect(log.locator('.prompt')).toHaveText(`${PROMPT} help`);
		await expect(log.locator('.help-command')).toHaveText([...SEED.labels.helpCommands]);
		await expect(log.locator('.help-command').last()).toBeVisible();
		await expect(commandInput(page)).toBeFocused();
		await expect(commandInput(page)).toHaveValue('');
	});

	test('the help button lists every command as a link or a button, so typing is never required', async ({
		page,
	}) => {
		const help = page
			.getByRole('contentinfo')
			.getByRole('button', { name: SEED.labels.help, exact: true });
		await expect(help).toBeVisible();
		await expect(help).toHaveText(`[ ${SEED.labels.help} ]`);
		await help.click();
		const log = transcript(page);
		await expect(log.locator('.prompt')).toHaveText(`${PROMPT} help`);
		const controls = log.locator('.help-command').locator('a, button');
		await expect(controls).toHaveText([...SEED.labels.helpCommands]);
		for (const control of await controls.all()) {
			await expect(control).toBeEnabled();
		}
		// The output of help can fill more than one screen: focus shows the screen of a control.
		const clear = log.getByRole('button', { name: 'clear', exact: true });
		await clear.focus();
		await expect(clear).toBeInViewport();
		await clear.press('Enter');
		await expect(output(page)).toBeEmpty();
		await help.click();
		const contact = log.getByRole('link', { name: 'contact', exact: true });
		await contact.focus();
		await expect(contact).toBeInViewport();
		await contact.press('Enter');
		await expect(page).toHaveURL('/contact');
	});

	test('an unknown command answers command not found with suggestions', async ({ page }) => {
		await runCommand(page, 'hepl');
		const log = transcript(page);
		await expect(log).toContainText(`hepl: ${SEED.labels.notFound}`);
		await expect(log).toContainText(SEED.labels.suggestions);
		await expect(log.getByRole('button', { name: 'help' })).toBeVisible();
		await log.getByRole('button', { name: 'help' }).click();
		await expect(log.locator('.help-command').last()).toBeVisible();
	});

	test('a command close to nothing points to help, and a known first word to its command', async ({
		page,
	}) => {
		const log = transcript(page);
		const { notFound, suggestions } = SEED.labels;
		await runCommand(page, 'foo');
		await expect(log.locator('.verbatim-line')).toHaveText([`foo: ${notFound}`, suggestions]);
		await expect(log.locator('.command-link')).toHaveText(['help']);
		await runCommand(page, 'clear');
		await runCommand(page, 'ls -la');
		await expect(log.locator('.verbatim-line')).toHaveText([`ls -la: ${notFound}`, suggestions]);
		await log.getByRole('button', { name: 'ls', exact: true }).click();
		const menu = SEED.pages.filter((entry) => entry.showInMenu).map((entry) => entry.command);
		await expect(log.locator('.command-link a')).toHaveText(menu);
	});

	test('Tab completes commands and their arguments', async ({ page }) => {
		const input = commandInput(page);
		await input.fill('wh');
		await input.press('Tab');
		await expect(input).toHaveValue('whoami');
		await input.fill('cd sk');
		await input.press('Tab');
		await expect(input).toHaveValue('cd skills');
		await input.press('Enter');
		await expect(page).toHaveURL('/skills');
		await expect(pagePrompt(page)).toHaveText(`${PROMPT} cd skills`);
		await expect(input).toBeFocused();
	});

	test('Tab lists the candidates when several match', async ({ page }) => {
		const input = commandInput(page);
		await input.fill('c');
		await input.press('Tab');
		const completions = page.locator('.completions');
		await expect(completions.getByRole('button', { name: 'cd' })).toBeVisible();
		await expect(completions.getByRole('button', { name: 'cat' })).toBeVisible();
		await expect(completions.getByRole('button', { name: 'clear' })).toBeVisible();
		await expect(completions.getByRole('button', { name: 'contact' })).toBeVisible();
	});

	test('choosing a candidate completes the command and keeps focus in the field', async ({
		page,
	}) => {
		const input = commandInput(page);
		const completions = page.locator('.completions');
		await input.fill('c');
		await input.press('Tab');
		await completions.getByRole('button', { name: 'contact' }).click();
		await expect(input).toBeFocused();
		await expect(input).toHaveValue('contact ');
		await expect(completions.getByRole('button')).toHaveCount(0);

		await input.fill('c');
		await input.press('Tab');
		await page.keyboard.press('Shift+Tab');
		await expect(completions.getByRole('button', { name: 'clear' })).toBeFocused();
		await page.keyboard.press('Enter');
		await expect(input).toBeFocused();
		await expect(input).toHaveValue('clear ');
	});

	test('Tab on an empty command line moves focus as usual', async ({ page }) => {
		const input = commandInput(page);
		await input.focus();
		await input.press('Tab');
		await expect(input).not.toBeFocused();
	});

	test('the arrows browse the history', async ({ page }) => {
		const input = commandInput(page);
		await runCommand(page, 'help');
		await runCommand(page, 'ls');
		await input.press('ArrowUp');
		await expect(input).toHaveValue('ls');
		await input.press('ArrowUp');
		await expect(input).toHaveValue('help');
		await input.press('ArrowDown');
		await expect(input).toHaveValue('ls');
		await input.press('ArrowDown');
		await expect(input).toHaveValue('');
	});

	test('ls lists the pages as links', async ({ page }) => {
		await runCommand(page, 'ls');
		const log = transcript(page);
		for (const entry of SEED.pages.filter((candidate) => candidate.showInMenu)) {
			await expect(log.getByRole('link', { name: entry.command, exact: true })).toHaveAttribute(
				'href',
				entry.route,
			);
		}
		const education = log.getByRole('link', { name: 'education', exact: true });
		await education.focus();
		await expect(education).toBeInViewport();
		await education.press('Enter');
		await expect(page).toHaveURL('/education');
	});

	test('cd, cat, whoami, contact and legal open pages', async ({ page }) => {
		const project = firstProject();
		// A command runs on the page shown: each waits until the page of the previous one is.
		await runCommand(page, `cat ${project.slug}`);
		await expectPageShown(page, `/projects/${project.slug}`, `cat ${project.slug}`);
		await runCommand(page, 'cd ..');
		await expectPageShown(page, '/projects', 'cd projects');
		await runCommand(page, 'contact');
		await expectPageShown(page, '/contact', 'contact');
		await runCommand(page, 'legal');
		await expectPageShown(page, '/legal', 'legal');
		await runCommand(page, 'cd ~');
		await expectPageShown(page, '/', 'whoami');
		await runCommand(page, 'cd education');
		await expectPageShown(page, '/education', 'cd education');
		await runCommand(page, 'whoami');
		await expectPageShown(page, '/', 'whoami');
	});

	test('cat without a project lists the projects', async ({ page }) => {
		await runCommand(page, 'cat');
		for (const project of SEED.projects) {
			await expect(
				transcript(page).getByRole('link', { name: `cat ${project.slug}` }),
			).toHaveAttribute('href', `/projects/${project.slug}`);
		}
	});

	test('clear empties the screen until the next page', async ({ page }) => {
		await runCommand(page, 'help');
		await runCommand(page, 'clear');
		await expect(pagePrompt(page)).toHaveText(PROMPT);
		await expect(output(page)).toBeEmpty();
		await runCommand(page, 'cd skills');
		await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
	});

	test('sound turns the sound off and on, with the states of site settings', async ({ page }) => {
		const { sound, soundOn, soundOff } = SEED.labels;
		const toggle = statusBar(page).getByRole('button', { name: sound });
		await expect(toggle).toHaveAttribute('aria-pressed', 'true');
		await expect(toggle).toHaveText(`[ ${sound}: ${soundOn} ]`);
		await runCommand(page, 'sound off');
		await expect(toggle).toHaveAttribute('aria-pressed', 'false');
		await expect(toggle).toHaveText(`[ ${sound}: ${soundOff} ]`);
		await expect(transcript(page)).toContainText(`${sound}: ${soundOff}`);
		await runCommand(page, 'sound');
		await expect(toggle).toHaveAttribute('aria-pressed', 'true');
		await expect(transcript(page)).toContainText(`${sound}: ${soundOn}`);
	});

	test('replay plays the intro again', async ({ page }) => {
		await runCommand(page, 'replay');
		await expectIntroPlaying(page);
		await page.keyboard.press('Escape');
		await expectPageRevealed(page);
	});

	test('controls are large enough to touch', async ({ page }) => {
		const coarse = await page.evaluate(() => window.matchMedia('(pointer: coarse)').matches);
		const minimum = coarse ? 44 : 24;
		const controls = [
			commandInput(page),
			...(await page.getByRole('navigation').getByRole('link').all()),
			...(await statusBar(page).getByRole('button').all()),
			...(await statusBar(page).getByRole('link').all()),
		];
		for (const control of controls) {
			const box = await control.boundingBox();
			const name = (await control.getAttribute('aria-label')) ?? (await control.textContent());
			expect(box?.height ?? 0, `height of ${name}`).toBeGreaterThanOrEqual(minimum);
			expect(box?.width ?? 0, `width of ${name}`).toBeGreaterThanOrEqual(minimum);
		}
	});
});

test.describe('completions at 320x568', () => {
	test.use({ viewport: SMALLEST_VIEWPORT });

	test('a candidate as long as a project slug allows stays inside the window', async ({ page }) => {
		await page.goto('/');
		await waitForTerminal(page);
		const input = commandInput(page);
		await input.fill('c');
		await input.press('Tab');
		const candidate = page.locator('.completions button').first();
		await expect(candidate).toBeVisible();
		await candidate.evaluate(
			(button, text) => {
				button.textContent = text;
			},
			`cd projects/${'a'.repeat(SLUG_MAX_LENGTH)}`,
		);
		await nextFrames(page);
		expect(
			await page.evaluate(() => document.documentElement.scrollWidth),
			'the page as wide as the window',
		).toBeLessThanOrEqual(SMALLEST_VIEWPORT.width);
		const box = await candidate.boundingBox();
		expect(box, 'the candidate laid out').not.toBeNull();
		expect(
			(box?.x ?? 0) + (box?.width ?? 0),
			'the candidate inside the window',
		).toBeLessThanOrEqual(SMALLEST_VIEWPORT.width);
	});
});

test.describe('command placeholder at 320x568', () => {
	test.use({ viewport: { width: 320, height: 568 } });

	/** Reloads the page until the command field shows `placeholder`. */
	async function waitForPlaceholder(page: Page, placeholder: string): Promise<void> {
		const field = page.locator('[data-command-input]');
		await expect
			.poll(
				async () => {
					await page.reload();
					await waitForTerminal(page);
					return field.getAttribute('placeholder');
				},
				{ timeout: PROPAGATION_TIMEOUT_MS, intervals: [250] },
			)
			.toBe(placeholder);
	}

	test('the longest placeholder Directus accepts shows whole, with and without text spacing', async ({
		page,
		request,
	}) => {
		expect(LONGEST_PLACEHOLDER).toHaveLength(24);
		const authorization = await adminAuthorization(request);
		const original = await readSiteSettings(request, authorization, ['ui_command_placeholder']);
		const longer = { ui_command_placeholder: `${LONGEST_PLACEHOLDER}!` };
		expect(await requestSiteSettingsUpdate(request, authorization, longer)).toBe(400);
		await page.goto('/');
		await waitForTerminal(page);
		try {
			await updateSiteSettings(request, authorization, {
				ui_command_placeholder: LONGEST_PLACEHOLDER,
			});
			await waitForPlaceholder(page, LONGEST_PLACEHOLDER);
			for (const spacing of [false, true]) {
				const label = spacing ? 'with text spacing' : 'without text spacing';
				if (spacing) {
					await page.addStyleTag({ content: TEXT_SPACING_CSS });
					await nextFrames(page);
				}
				await expectWholePlaceholder(page, label);
				expect(
					await page.evaluate(() => document.documentElement.scrollWidth),
					`page width ${label}`,
				).toBeLessThanOrEqual(320);
			}
		} finally {
			await updateSiteSettings(request, authorization, original);
			await waitForPlaceholder(page, SEED.labels.commandPlaceholder);
		}
	});
});
