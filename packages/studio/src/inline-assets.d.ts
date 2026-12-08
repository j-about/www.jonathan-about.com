/**
 * Fonts imported with the `?inline` suffix are bundled as `data:` URLs: by
 * Vite natively, and by the Extensions SDK through `inlineFontPlugin`.
 */
declare module '*.woff2?inline' {
	const dataUrl: string;
	export default dataUrl;
}
