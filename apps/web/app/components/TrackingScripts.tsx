/**
 * The consent and analytics scripts of `<head>` (`app/lib/tracking.ts`): the
 * Consent Mode defaults, Cookiebot's `uc.js` and the Tag Manager snippet, in
 * that order. Each carries the response's nonce; `uc.js` is a classic script
 * without `async` or `defer`, so that it runs before every script after it.
 */

import type { ReactNode } from 'react';
import type { TrackingIds } from '../lib/content.ts';
import { InlineScript, useNonce } from '../lib/nonce.tsx';
import {
	CONSENT_DEFAULTS_SCRIPT,
	COOKIEBOT_SCRIPT_ID,
	COOKIEBOT_SCRIPT_URL,
	TAG_MANAGER_SCRIPT,
} from '../lib/tracking.ts';

export function TrackingScripts({ tracking }: { readonly tracking: TrackingIds }): ReactNode {
	const nonce = useNonce();
	return (
		<>
			<InlineScript code={CONSENT_DEFAULTS_SCRIPT} />
			<script
				id={COOKIEBOT_SCRIPT_ID}
				src={COOKIEBOT_SCRIPT_URL}
				data-cbid={tracking.cookiebotId}
				nonce={nonce}
				suppressHydrationWarning
			/>
			<InlineScript code={TAG_MANAGER_SCRIPT} data={{ 'data-gtm-id': tracking.gtmContainerId }} />
		</>
	);
}
