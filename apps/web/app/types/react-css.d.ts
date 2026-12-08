/**
 * Custom properties the components set in `style` attributes.
 */

import 'react';

declare module 'react' {
	interface CSSProperties {
		/** Width of an ASCII logo in terminal columns (`app/components/AsciiLogo.tsx`). */
		readonly '--ascii-columns'?: number;
	}
}
