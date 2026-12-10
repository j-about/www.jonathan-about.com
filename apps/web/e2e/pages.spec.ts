import type { Page } from '@playwright/test';
import { expect, test } from './support/fixtures.ts';
import { SEED } from './support/seed.ts';
import { stackEnvironment } from './support/stack.ts';

const PROMPT = 'jonathan@about:~$';

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

function monthLabel(month: string): string {
	const [year = '', number = ''] = month.split('-');
	return `${MONTHS[Number(number) - 1] ?? ''} ${year}`;
}

function seedPage(route: string) {
	const page = SEED.pages.find((entry) => entry.route === route);
	if (page === undefined) {
		throw new Error(`seed has no page ${route}`);
	}
	return page;
}

async function expectTerminal(page: Page, command: string): Promise<void> {
	await expect(page.locator('html')).toHaveAttribute('lang', 'en');
	await expect(page.locator('.prompt')).toHaveText(`${PROMPT} ${command}`);
	await expect(page.getByRole('main')).toHaveCount(1);
	await expect(page.getByRole('heading', { level: 1 })).toHaveCount(1);
	const menu = page.getByRole('navigation');
	for (const entry of SEED.pages.filter((candidate) => candidate.showInMenu)) {
		await expect(menu.getByRole('link', { name: entry.command, exact: true })).toHaveAttribute(
			'href',
			entry.route,
		);
	}
	const statusBar = page.getByRole('contentinfo');
	await expect(statusBar.getByRole('button', { name: SEED.labels.previous })).toBeDisabled();
	await expect(statusBar.getByRole('link', { name: SEED.labels.legal })).toHaveAttribute(
		'href',
		'/legal',
	);
}

test.describe('pages', () => {
	test('whoami shows the name, the job title and the expertise', async ({ page }) => {
		await page.goto('/');
		await expectTerminal(page, 'whoami');
		await expect(page).toHaveTitle(seedPage('/').seoTitle);
		await expect(page.getByRole('heading', { level: 1 })).toHaveText(SEED.fullName);
		await expect(page.getByText(SEED.jobTitle, { exact: true })).toBeVisible();
		for (const label of SEED.expertise) {
			await expect(page.getByRole('listitem').filter({ hasText: label })).toBeVisible();
		}
		await expect(page.getByRole('link', { name: 'whoami', exact: true })).toHaveAttribute(
			'aria-current',
			'page',
		);
	});

	test('the skip link moves the focus to the output', async ({ page }) => {
		await page.goto('/');
		await page.keyboard.press('Tab');
		const skipLink = page.getByRole('link', { name: 'Skip to content' });
		await expect(skipLink).toBeFocused();
		await expect(skipLink).toBeVisible();
		await page.keyboard.press('Enter');
		await expect(page.getByRole('main')).toBeFocused();
	});

	test('skills lists each category with its Matrix alias and skills', async ({ page }) => {
		await page.goto('/skills');
		await expectTerminal(page, 'cd skills');
		await expect(page).toHaveTitle(seedPage('/skills').seoTitle);
		for (const group of SEED.skillGroups) {
			const heading = page.getByRole('heading', { level: 2, name: group.category });
			await expect(heading).toHaveText(`${group.category} (${group.matrixAlias})`);
			const section = page.getByRole('region', { name: group.category });
			for (const skill of group.skills) {
				await expect(section.getByRole('listitem').filter({ hasText: skill })).toHaveCount(1);
			}
		}
	});

	test('projects links every project to its page', async ({ page }) => {
		await page.goto('/projects');
		await expectTerminal(page, 'cd projects');
		for (const project of SEED.projects) {
			await expect(page.getByRole('link', { name: project.title })).toHaveAttribute(
				'href',
				`/projects/${project.slug}`,
			);
		}
	});

	for (const project of SEED.projects) {
		test(`project ${project.slug} shows its logo, description and links`, async ({ page }) => {
			await page.goto('/projects');
			await page.getByRole('link', { name: project.title }).click();
			await expect(page).toHaveURL(`/projects/${project.slug}`);
			await expectTerminal(page, `cat ${project.slug}`);
			await expect(page.getByRole('heading', { level: 1 })).toHaveText(project.title);
			const logo = page.getByRole('img', { name: project.title });
			await expect(logo.locator('pre')).toHaveAttribute('aria-hidden', 'true');
			for (const url of [project.websiteUrl, project.githubUrl]) {
				if (url !== null) {
					await expect(page.locator(`a[href^="${url}"]`)).toHaveCount(1);
				}
			}
		});
	}

	test('education lists the entries, most recent first', async ({ page }) => {
		await page.goto('/education');
		await expectTerminal(page, 'cd education');
		const entries = page.locator('ul.entries > li');
		const expected = [...SEED.education].sort((left, right) =>
			left.startMonth < right.startMonth ? 1 : -1,
		);
		await expect(entries).toHaveCount(expected.length);
		for (const [index, entry] of expected.entries()) {
			const item = entries.nth(index);
			await expect(item).toContainText(monthLabel(entry.startMonth));
			await expect(item).toContainText(
				entry.endMonth === null ? SEED.labels.ongoing : monthLabel(entry.endMonth),
			);
			await expect(item).toContainText(entry.fieldOfStudy);
			await expect(item).toContainText(`${entry.degree}, ${entry.school}`);
		}
	});

	test('contact lists every link', async ({ page }) => {
		await page.goto('/contact');
		await expectTerminal(page, 'contact');
		for (const link of SEED.contactLinks) {
			await expect(page.getByRole('link', { name: link.label, exact: true })).toHaveAttribute(
				'href',
				link.url,
			);
		}
	});

	test('legal has the three anchored sections', async ({ page }) => {
		await page.goto('/legal');
		await expectTerminal(page, 'legal');
		for (const section of SEED.legalSections) {
			await expect(page.locator(`section#${section.slug} h2`)).toHaveText(section.title);
			await expect(page.getByRole('link', { name: section.title, exact: true })).toHaveAttribute(
				'href',
				`#${section.slug}`,
			);
		}
	});

	test('the menu navigates in the browser without reloading the document', async ({ page }) => {
		await page.goto('/', { waitUntil: 'networkidle' });
		await page.evaluate(() => {
			Object.assign(window, { documentMarker: 'kept' });
		});
		await page.getByRole('link', { name: 'skills', exact: true }).click();
		await expect(page).toHaveURL('/skills');
		await expect(page.locator('.prompt')).toHaveText(`${PROMPT} cd skills`);
		expect(await page.evaluate(() => Reflect.get(window, 'documentMarker'))).toBe('kept');
	});
});

test.describe('not found', () => {
	for (const path of ['/nope', '/projects/nope']) {
		test(`${path} answers 404 command not found with suggestions`, async ({ page }) => {
			const response = await page.goto(path);
			expect(response?.status()).toBe(404);
			const command = path.slice(1);
			await expect(page.locator('.prompt')).toHaveText(`${PROMPT} ${command}`);
			await expect(page.getByRole('heading', { level: 1 })).toHaveText(
				`${command}: ${SEED.labels.notFound}`,
			);
			await expect(page.locator('ul.suggestions a').first()).toBeVisible();
			await expect(page.locator('meta[name="robots"]')).toHaveAttribute('content', /noindex/);
		});
	}

	test('a path that starts with two slashes answers 404 command not found', async ({ page }) => {
		const response = await page.goto(`${stackEnvironment().webUrl}//skills`);
		expect(response?.status()).toBe(404);
		await expect(page.getByRole('heading', { level: 1 })).toHaveText(
			`skills: ${SEED.labels.notFound}`,
		);
		await expect(page).toHaveTitle(`skills: ${SEED.labels.notFound} | ${SEED.siteName}`);
		await expect(page.locator('ul.suggestions a').first()).toHaveText('cd skills');
	});

	test('a path that does not percent-decode answers 404 command not found, without a warning', async ({
		page,
	}) => {
		const warnings: string[] = [];
		page.on('console', (message) => {
			if (message.type() === 'warning') {
				warnings.push(message.text());
			}
		});
		const response = await page.goto('/skills%zz');
		expect(response?.status()).toBe(404);
		await expect(page.getByRole('heading', { level: 1 })).toHaveText(
			`skills%zz: ${SEED.labels.notFound}`,
		);
		await page.locator('ul.suggestions').getByRole('link', { name: 'cd skills' }).click();
		await expect(page.locator('.prompt')).toHaveText(`${PROMPT} cd skills`);
		expect(new URL(page.url()).pathname).toBe('/skills');
		expect(warnings.filter((text) => text.includes('could not be decoded'))).toEqual([]);
	});

	test('a close command is suggested first', async ({ page }) => {
		await page.goto('/skils');
		await expect(page.locator('ul.suggestions a').first()).toHaveText('cd skills');
	});
});

test.describe('layout', () => {
	test('no page scrolls horizontally at 320 px', async ({ page }) => {
		await page.setViewportSize({ width: 320, height: 640 });
		const paths = [
			...SEED.pages.map((entry) => entry.route),
			...SEED.projects.map((project) => `/projects/${project.slug}`),
		];
		for (const path of paths) {
			await page.goto(path);
			const overflow = await page.evaluate(
				() => document.documentElement.scrollWidth - document.documentElement.clientWidth,
			);
			expect(overflow, path).toBe(0);
		}
	});

	test('the monospace font is self-hosted and preloaded', async ({ page }) => {
		await page.goto('/');
		const preload = page.locator('link[rel="preload"][as="font"]');
		await expect(preload).toHaveCount(1);
		const href = await preload.getAttribute('href');
		expect(href?.startsWith('/assets/')).toBe(true);
		const family = await page.evaluate(() => getComputedStyle(document.body).fontFamily);
		expect(family).toMatch(/monospace$/);
	});
});
