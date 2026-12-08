import { test as setup } from '@playwright/test';
import { stackEnvironment, waitForStatus } from './support/stack.ts';

setup('the website and Directus are ready', async () => {
	setup.setTimeout(300_000);
	await waitForStatus(`${stackEnvironment().webUrl}/readyz`, 200, 280_000);
});
