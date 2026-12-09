/**
 * Custom properties the components set in `style` attributes.
 */

import 'react';

declare module 'react' {
	interface CSSProperties {
		/** Width of an ASCII logo in terminal columns (`app/components/AsciiLogo.tsx`). */
		readonly '--ascii-columns'?: number;
		/** Height of an ASCII logo in rows. */
		readonly '--ascii-rows'?: number;
		/** Line height of an ASCII logo, as a multiple of its font size. */
		readonly '--ascii-line-height'?: number;
	}
}
