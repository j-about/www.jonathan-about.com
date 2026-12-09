/**
 * Route data of the location shown, and its revalidation, for the
 * components of the document.
 *
 * `useRouteData()` reads the data through React's `use()`: held data is read
 * synchronously; data still being fetched suspends the component until it
 * arrives (`app/lib/data-store.ts`).
 */

import { createContext, type ReactNode, use } from 'react';
import type { RouteData } from './route-data.ts';

const RouteDataContext = createContext<Promise<RouteData> | null>(null);

export interface Revalidator {
	/** Loads the data of the current location again, keeping the page on screen meanwhile. */
	readonly revalidate: () => void;
	/** A revalidation is in progress. */
	readonly pending: boolean;
}

const RevalidatorContext = createContext<Revalidator>({ revalidate: () => {}, pending: false });

export function RouteDataProvider({
	data,
	revalidator,
	children,
}: {
	readonly data: Promise<RouteData>;
	readonly revalidator: Revalidator;
	readonly children: ReactNode;
}): ReactNode {
	return (
		<RouteDataContext value={data}>
			<RevalidatorContext value={revalidator}>{children}</RevalidatorContext>
		</RouteDataContext>
	);
}

export function useRouteData(): RouteData {
	const data = use(RouteDataContext);
	if (data === null) {
		throw new Error('useRouteData() is used outside RouteDataProvider');
	}
	return use(data);
}

export function useRevalidator(): Revalidator {
	return use(RevalidatorContext);
}
