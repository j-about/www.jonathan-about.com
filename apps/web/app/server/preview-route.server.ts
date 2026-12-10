/**
 * The path of the preview entry point, `/api/preview/<token>/<path>`.
 *
 * The site router answers it (`app/server/site.server.ts`), and the logs
 * replace whatever follows its prefix (`loggablePath`,
 * `app/server/log.server.ts`).
 */

/** Segments of the path before the token. */
export const PREVIEW_PREFIX_SEGMENTS = ['api', 'preview'] as const;

/** Route path of the preview entry point. */
export const PREVIEW_ROUTE_PATH = `/${PREVIEW_PREFIX_SEGMENTS.join('/')}/:token/*`;
