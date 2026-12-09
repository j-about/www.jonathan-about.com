/**
 * Shows the 500 output in place of a page that fails to render in the
 * browser, inside the terminal frame. The next location renders its page
 * again.
 */

import { Component, type ReactNode } from 'react';

interface PageErrorBoundaryProps {
	/** Key of the location shown: a new location clears the error. */
	readonly locationKey: string;
	readonly fallback: ReactNode;
	readonly children: ReactNode;
}

interface PageErrorBoundaryState {
	readonly failed: boolean;
	readonly locationKey: string;
}

export class PageErrorBoundary extends Component<PageErrorBoundaryProps, PageErrorBoundaryState> {
	override state: PageErrorBoundaryState = { failed: false, locationKey: this.props.locationKey };

	static getDerivedStateFromError(): Partial<PageErrorBoundaryState> {
		return { failed: true };
	}

	static getDerivedStateFromProps(
		props: PageErrorBoundaryProps,
		state: PageErrorBoundaryState,
	): Partial<PageErrorBoundaryState> | null {
		return props.locationKey === state.locationKey
			? null
			: { failed: false, locationKey: props.locationKey };
	}

	override render(): ReactNode {
		return this.state.failed ? this.props.fallback : this.props.children;
	}
}
