/**
 * Data of the root route as the page components read it.
 */

import { useRouteLoaderData } from 'react-router';
import type { TerminalChrome } from '../components/Terminal.tsx';
import type { loader as rootLoader } from '../root.tsx';

/** Labels, menu and tracking IDs of the terminal; `null` when content is unavailable. */
export function useTerminalChrome(): TerminalChrome | null {
	return useRouteLoaderData<typeof rootLoader>('root')?.chrome ?? null;
}
