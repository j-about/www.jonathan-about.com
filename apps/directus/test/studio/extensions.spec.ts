import { expect, type Page, test } from '@playwright/test';
import {
	apiData,
	apiPatch,
	consoleErrors,
	fontFacts,
	openItem,
	record,
	recordOf,
	screenshot,
	setUserLanguage,
	sha256Hex,
	signIn,
	stringOf,
	userLanguage,
} from './studio.ts';

/** SHA-256 of the seeded ASCII logo of the suretbon project. */
const SEEDED_LOGO_SHA256 = '41e1c1e12a1f3837f25679a8e1c391bd6e9652eb513968728ca9d4f7b5b555dd';

/** Drawing typed in the test: tabs, leading and trailing spaces, a blank line, 40 columns. */
const FILLED_DRAWING = `  /\\_/\\  \n\t( o.o )\t\n   > ^ <   \n\n${'x'.repeat(40)}\n`;
const TYPED_ENDING = '!  ';

let originalLanguage: string | null = null;

/** Signs in with the Studio in `language`, remembering the user's language to restore it. */
async function signInWithLanguage(page: Page, language: string): Promise<void> {
	await signIn(page);
	originalLanguage = await userLanguage(page);
	await setUserLanguage(page, language);
}

test.afterEach(async ({ page }) => {
	await setUserLanguage(page, originalLanguage);
});

async function suretbonProject(page: Page): Promise<{ id: number; logo: string }> {
	const items = await apiData(
		page,
		'/items/projects?filter[slug][_eq]=suretbon&fields=id,ascii_logo&limit=1',
	);
	const item = recordOf(Array.isArray(items) ? items[0] : undefined, 'The suretbon project');
	if (typeof item.id !== 'number') {
		throw new Error('The suretbon project has no numeric id.');
	}
	return { id: item.id, logo: stringOf(item.ascii_logo, 'The ASCII logo') };
}

test('ascii-art edits the logo and the API stores it byte for byte', async ({ page }) => {
	const errors = consoleErrors(page);
	await signInWithLanguage(page, 'en-US');
	const project = await suretbonProject(page);
	expect(sha256Hex(project.logo)).toBe(SEEDED_LOGO_SHA256);

	const response = await page.goto(`/admin/content/projects/${project.id}`);
	const csp = response?.headers()['content-security-policy'] ?? '';
	await openItem(page, `/admin/content/projects/${project.id}`);
	const editor = page.getByTestId('ascii-art-editor');
	await expect(editor).toBeVisible();
	await expect(editor).toHaveValue(project.logo);
	await expect(page.getByTestId('ascii-art-size')).toHaveText(
		'35\u00a0columns × 18\u00a0rows · LF line breaks',
	);

	const preview = await fontFacts(page, '[data-testid="ascii-art-preview"]');
	expect(preview.fontFamily.startsWith('"Courier Prime"')).toBe(true);
	expect(preview.fontSize).toBe('16px');
	expect(
		await page
			.getByTestId('ascii-art-preview')
			.evaluate((element) => [
				getComputedStyle(element).lineHeight,
				getComputedStyle(element).tabSize,
			]),
		'rows and tab stops of the website: 16 px × 1.15 and 8 columns',
	).toEqual(['18.4px', '8']);
	expect(preview.faceAvailable).toBe(true);
	expect(preview.faceStatuses).toEqual(['loaded']);

	await editor.focus();
	await page.keyboard.press('Tab');
	await expect(page.getByTestId('ascii-art-screen')).toBeFocused();

	await page.getByTestId('ascii-art-editor').scrollIntoViewIfNeeded();
	await screenshot(page, 'ascii-art-seeded-en');

	await editor.fill(FILLED_DRAWING);
	await editor.press('Control+End');
	await editor.pressSequentially(TYPED_ENDING);
	const expected = `${FILLED_DRAWING}${TYPED_ENDING}`;
	await expect(editor).toHaveValue(expected);
	await expect(page.getByTestId('ascii-art-size')).toHaveText(
		'40\u00a0columns × 6\u00a0rows · LF line breaks · 2\u00a0tabs, each up to the next multiple of 8 columns',
	);
	await expect(page.getByTestId('ascii-art-warning')).toContainText(
		'40 columns wide: more than the 36 columns of the smallest screen',
	);
	await page.getByTestId('ascii-art-warning').scrollIntoViewIfNeeded();
	await screenshot(page, 'ascii-art-edited-warning-en');

	const saved = page.waitForResponse(
		(answer) =>
			answer.request().method() === 'PATCH' &&
			answer.url().includes(`/items/projects/${project.id}`),
	);
	await page.keyboard.press('Control+s');
	expect((await saved).ok()).toBe(true);

	const stored = (await suretbonProject(page)).logo;
	expect(stored).toBe(expected);
	expect(Buffer.from(stored, 'utf8').equals(Buffer.from(expected, 'utf8'))).toBe(true);
	expect(sha256Hex(stored)).toBe(sha256Hex(expected));

	await apiPatch(page, `/items/projects/${project.id}`, { ascii_logo: project.logo });
	expect(sha256Hex((await suretbonProject(page)).logo)).toBe(SEEDED_LOGO_SHA256);

	record('ascii-art', {
		previewFont: preview,
		storedSha256: sha256Hex(stored),
		expectedSha256: sha256Hex(expected),
		storedBytes: Buffer.byteLength(stored, 'utf8'),
		restoredSha256: SEEDED_LOGO_SHA256,
		contentSecurityPolicy: csp,
		consoleErrors: errors,
	});
	expect(errors.filter((error) => /Content Security Policy|extension/i.test(error))).toEqual([]);
});

test('intro-preview replays the unsaved intro settings', async ({ page }) => {
	const errors = consoleErrors(page);
	await signInWithLanguage(page, 'en-US');
	const info = recordOf(await apiData(page, '/server/info'), 'The server information');
	await openItem(page, '/admin/content/intro_settings');

	const screen = page.getByTestId('intro-preview-screen');
	await expect(screen).toBeVisible();
	await expect(page.getByTestId('intro-preview-title-text')).toHaveText('JONATHAN ABOUT');
	await expect(page.getByTestId('intro-preview-status')).toHaveText('Ready to play.');
	const screenFont = await fontFacts(page, '[data-testid="intro-preview-title"]');
	expect(screenFont.fontFamily.startsWith('"Courier Prime"')).toBe(true);
	expect(screenFont.faceAvailable).toBe(true);
	await screenshot(page, 'intro-preview-ready-en');

	const status = page.getByTestId('intro-preview-status');
	const play = page.getByTestId('intro-preview-play').locator('button');
	await play.click();
	await expect(status).toHaveText('Phase 3: title.');
	await page.waitForTimeout(1000);
	await screenshot(page, 'intro-preview-phase3-letters-en');
	await expect(status).toHaveText('Phase 4: blinking cursor.', { timeout: 10_000 });
	await expect(page.getByTestId('intro-preview-cursor')).toBeVisible();
	await screenshot(page, 'intro-preview-phase4-cursor-en');
	await expect(status).toHaveText('Phase 5: boot message 1 of 3.', { timeout: 10_000 });
	await page.waitForTimeout(700);
	await expect(page.getByTestId('intro-preview-terminal')).toContainText('Call trans opt');
	await screenshot(page, 'intro-preview-phase5-message-en');
	await expect(status).toHaveText('Finished.', { timeout: 15_000 });

	await play.click();
	await page.waitForTimeout(500);
	await play.click();
	await expect(status).toHaveText('Paused.');
	await expect(play).toHaveText('Resume');
	await page.getByTestId('intro-preview-stop').locator('button').click();
	await expect(status).toHaveText('Ready to play.');

	const title = page.locator('[data-field="title_text"] input');
	await title.fill('Neo');
	await expect(page.getByTestId('intro-preview-title-text')).toHaveText('Neo');
	await expect(page.getByTestId('intro-preview-title')).toHaveText('N e o');

	await page.getByRole('button', { name: /Phase 3: name/ }).click();
	const lettersIn = page.locator('[data-field="phase3_letters_in_start_ms"] input');
	await lettersIn.fill('3000');
	const timingError = page.getByTestId('intro-preview-timing-error');
	await expect(timingError).toContainText('These timings do not form a valid intro');
	await expect(timingError).toContainText(
		'Phase 3 letters-in start must not be after letters-in end.',
	);
	await expect(play).toBeDisabled();
	await page.getByTestId('intro-preview-screen').scrollIntoViewIfNeeded();
	await screenshot(page, 'intro-preview-timing-error-en');

	const stored = recordOf(
		await apiData(page, '/items/intro_settings?fields=title_text,phase3_letters_in_start_ms'),
		'The intro settings',
	);
	expect(stored).toEqual({ title_text: null, phase3_letters_in_start_ms: 400 });

	record('intro-preview', {
		directusVersion: info.version ?? null,
		screenFont,
		consoleErrors: errors,
	});
	expect(errors.filter((error) => /Content Security Policy|extension/i.test(error))).toEqual([]);
});

test.describe('with reduced motion', () => {
	test.use({ reducedMotion: 'reduce' });

	test('intro-preview shows the final state without animation, in French', async ({ page }) => {
		await signInWithLanguage(page, 'fr-FR');
		await openItem(page, '/admin/content/intro_settings');
		await expect(page.getByTestId('intro-preview-reduced-motion')).toContainText(
			'Animations réduites',
		);
		const still = page.getByTestId('intro-preview-still');
		await expect(still).toContainText('J O N A T H A N   A B O U T');
		await expect(still).toContainText('The Matrix has you...');
		await expect(page.getByTestId('intro-preview-play')).toHaveCount(0);
		await screenshot(page, 'intro-preview-reduced-motion-fr');
	});
});

test('ascii-art speaks French in the French Studio', async ({ page }) => {
	await signInWithLanguage(page, 'fr-FR');
	const project = await suretbonProject(page);
	await openItem(page, `/admin/content/projects/${project.id}`);
	await expect(page.getByTestId('ascii-art-size')).toHaveText(
		'35\u00a0colonnes × 18\u00a0lignes · sauts de ligne LF',
	);
	await page.getByTestId('ascii-art-editor').scrollIntoViewIfNeeded();
	await screenshot(page, 'ascii-art-seeded-fr');
});
