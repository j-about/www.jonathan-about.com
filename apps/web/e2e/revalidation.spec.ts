import { adminAuthorization, readProfileField, updateProfileField } from './support/directus.ts';
import { expect, test } from './support/fixtures.ts';

/** Time a content change may take to reach the website. */
const PROPAGATION_TIMEOUT_MS = 10_000;

test('a change saved in Directus reaches the website within seconds', async ({ page, request }) => {
	const authorization = await adminAuthorization(request);
	const original = await readProfileField(request, authorization, 'job_title');
	const changed = `${original} ${Date.now().toString(36)}`;
	const jobTitle = page.locator('.output > p').first();

	await page.goto('/');
	await expect(jobTitle).toHaveText(original);

	try {
		const savedAt = Date.now();
		await updateProfileField(request, authorization, 'job_title', changed);
		await expect
			.poll(
				async () => {
					await page.reload();
					return jobTitle.textContent();
				},
				{ timeout: PROPAGATION_TIMEOUT_MS, intervals: [250] },
			)
			.toBe(changed);
		test.info().annotations.push({
			type: 'propagation',
			description: `${Date.now() - savedAt} ms from the save to the page`,
		});
	} finally {
		await updateProfileField(request, authorization, 'job_title', original);
	}

	await expect
		.poll(
			async () => {
				await page.reload();
				return jobTitle.textContent();
			},
			{ timeout: PROPAGATION_TIMEOUT_MS, intervals: [250] },
		)
		.toBe(original);
});
