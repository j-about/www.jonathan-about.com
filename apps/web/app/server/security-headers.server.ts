/**
 * Response headers sent with every response of the website, whatever its
 * type. The Content-Security-Policy depends on the response (documents carry
 * the per-request nonce) and is set separately, see `csp.server.ts`.
 */

/**
 * Browser features the website never uses are disabled for itself and every
 * frame. `autoplay` and `fullscreen` stay available to the site's own origin.
 */
const PERMISSIONS_POLICY = [
	'accelerometer=()',
	'autoplay=(self)',
	'browsing-topics=()',
	'camera=()',
	'display-capture=()',
	'encrypted-media=()',
	'fullscreen=(self)',
	'geolocation=()',
	'gyroscope=()',
	'magnetometer=()',
	'microphone=()',
	'midi=()',
	'payment=()',
	'picture-in-picture=()',
	'publickey-credentials-get=()',
	'screen-wake-lock=()',
	'sync-xhr=()',
	'usb=()',
	'xr-spatial-tracking=()',
].join(', ');

export const SECURITY_HEADERS: Readonly<Record<string, string>> = {
	'Strict-Transport-Security': 'max-age=63072000; includeSubDomains',
	'X-Content-Type-Options': 'nosniff',
	'Referrer-Policy': 'strict-origin-when-cross-origin',
	'Permissions-Policy': PERMISSIONS_POLICY,
};
