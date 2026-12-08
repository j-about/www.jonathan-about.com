import { index, type RouteConfig, route } from '@react-router/dev/routes';

/**
 * Pages render content; resource routes (no component) answer the cache
 * invalidation webhook, the preview entry point, media files, the sitemap
 * and robots.txt. The final splat route answers every other path with the
 * "command not found" page.
 */
export default [
	index('routes/home.tsx'),
	route('skills', 'routes/skills.tsx'),
	route('projects', 'routes/projects.tsx'),
	route('projects/:slug', 'routes/project.tsx'),
	route('education', 'routes/education.tsx'),
	route('contact', 'routes/contact.tsx'),
	route('legal', 'routes/legal.tsx'),
	route('api/revalidate', 'routes/api.revalidate.ts'),
	route('api/preview/:token/*', 'routes/api.preview.ts'),
	route('media/:id/:version', 'routes/media.ts'),
	route('sitemap.xml', 'routes/sitemap.ts'),
	route('robots.txt', 'routes/robots.ts'),
	route('*', 'routes/not-found.tsx'),
] satisfies RouteConfig;
