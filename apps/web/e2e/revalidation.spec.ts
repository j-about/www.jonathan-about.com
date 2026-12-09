import {
	adminAuthorization,
	moveListItem,
	readListOrder,
	readProfileField,
	updateProfileField,
} from './support/directus.ts';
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

test('a list reordered in the Studio reaches the website within seconds', async ({
	page,
	request,
}) => {
	const authorization = await adminAuthorization(request);
	const order = await readListOrder(request, authorization, 'education', 'field_of_study');
	const [first] = order;
	const last = order.at(-1);
	const beforeLast = order.at(-2);
	if (first === undefined || last === undefined || beforeLast === undefined) {
		throw new Error('the education list needs at least two entries');
	}
	const firstEntry = page.locator('ul.entries > li').first();
	const firstOnPage = async (): Promise<string | null> => {
		await page.reload();
		return firstEntry.textContent();
	};

	await page.goto('/education');
	await expect(firstEntry).toContainText(first.label);

	try {
		const movedAt = Date.now();
		await moveListItem(request, authorization, 'education', last.id, first.id);
		await expect
			.poll(firstOnPage, { timeout: PROPAGATION_TIMEOUT_MS, intervals: [250] })
			.toContain(last.label);
		test.info().annotations.push({
			type: 'propagation',
			description: `${Date.now() - movedAt} ms from the drop to the page`,
		});
	} finally {
		await moveListItem(request, authorization, 'education', last.id, beforeLast.id);
	}

	await expect
		.poll(firstOnPage, { timeout: PROPAGATION_TIMEOUT_MS, intervals: [250] })
		.toContain(first.label);
	expect(await readListOrder(request, authorization, 'education', 'field_of_study')).toEqual(order);
});
