/**
 * Nonce of the Content-Security-Policy of the current response.
 *
 * The server creates one nonce per request (`createRequestScope` in
 * `app/server/scope.server.ts`), sends it in the `Content-Security-Policy`
 * header and provides it to the React tree through `NonceProvider`
 * (`app/entry.server.tsx`). Scripts rendered by the server read it with
 * `useNonce()`. In the browser the value is `undefined`: browsers hide nonce
 * attributes from the DOM, and scripts added after hydration are trusted
 * through `'strict-dynamic'`.
 */

import { createContext, type ReactNode, useContext } from 'react';

const NonceContext = createContext<string | undefined>(undefined);

export function NonceProvider({
	nonce,
	children,
}: {
	readonly nonce: string;
	readonly children: ReactNode;
}): ReactNode {
	return <NonceContext value={nonce}>{children}</NonceContext>;
}

/** Nonce of the current response on the server, `undefined` in the browser. */
export function useNonce(): string | undefined {
	return useContext(NonceContext);
}

/**
 * Inline script allowed by the nonce of the response.
 *
 * `code` must be a constant of the application: content from Directus or
 * from the request never belongs in an inline script. Values the script
 * needs go in `data` attributes, which the script reads from
 * `document.currentScript`.
 */
export function InlineScript({
	code,
	data = {},
}: {
	readonly code: string;
	readonly data?: Readonly<Record<`data-${string}`, string>>;
}): ReactNode {
	const nonce = useNonce();
	return (
		<script
			nonce={nonce}
			suppressHydrationWarning
			{...data}
			dangerouslySetInnerHTML={{ __html: code }}
		/>
	);
}
