# Directus image of www.jonathan-about.com. Build context: the repository root.
#
#   docker build -f apps/directus/Dockerfile .
#
# The build stage compiles the Studio extensions and assembles the startup
# runtime with its production dependencies; the official Directus image ships
# without npm, so nothing is installed at runtime.

ARG NODE_IMAGE=node:26.14.0-slim@sha256:0266f6c9d930c7e62881a56f737231ea23fc02b0e96703da0784a09032f71389
ARG DIRECTUS_IMAGE=directus/directus:12.7.0@sha256:f197911d949a37d882f781b0381955b851c86625435014cd67bdaf3eabcff2a7

FROM ${NODE_IMAGE} AS build

# Node.js 26 no longer bundles Corepack, so the pinned pnpm is installed explicitly.
RUN npm install --global --no-fund --no-audit pnpm@12.26.0

ENV CI=true
WORKDIR /workspace

COPY package.json pnpm-lock.yaml pnpm-workspace.yaml tsconfig.base.json ./
COPY packages/shared ./packages/shared
COPY packages/fonts ./packages/fonts
COPY packages/studio ./packages/studio
COPY apps/directus ./apps/directus

# Lifecycle scripts are skipped: the only one, the root `prepare`, installs Git hooks.
RUN pnpm install --frozen-lockfile --ignore-scripts \
		--filter "@jonathan-about/directus..." \
		--filter "{./apps/directus/extensions/*}..."

# Each extension is copied as Directus expects it: its manifest and its bundle.
# `pnpm run` compares node_modules with the whole workspace and installs the
# projects missing from the filtered install above unless the check is off.
RUN set -eu; \
	export pnpm_config_verify_deps_before_run=false; \
	mkdir -p /out/extensions; \
	for extension in apps/directus/extensions/*/; do \
		[ -f "${extension}package.json" ] || continue; \
		name="$(basename "${extension}")"; \
		pnpm --dir "${extension}" run build; \
		mkdir -p "/out/extensions/${name}"; \
		cp "${extension}package.json" "/out/extensions/${name}/"; \
		cp -R "${extension}dist" "/out/extensions/${name}/dist"; \
	done

RUN pnpm --filter @jonathan-about/directus deploy --prod /out/runtime

FROM ${DIRECTUS_IMAGE}

COPY --from=build /out/extensions /directus/extensions
COPY --from=build /out/runtime /directus/jonathan-about

# API surfaces the project does not use, logging, uploads and cookies. Values
# that differ between environments (URLs, secrets) come from the environment.
ENV NODE_ENV=production \
	LOG_STYLE=raw \
	LOGGER_HTTP_AUTO_LOGGING=false \
	EXTENSIONS_PATH=/directus/extensions \
	EXTENSIONS_MUST_LOAD=true \
	EXTENSIONS_AUTO_RELOAD=false \
	GRAPHQL_INTROSPECTION=false \
	WEBSOCKETS_ENABLED=false \
	MCP_ENABLED=false \
	MCP_OAUTH_ENABLED=false \
	AI_ENABLED=false \
	OPENAPI_ENABLED=false \
	TUS_ENABLED=false \
	METRICS_ENABLED=false \
	HEALTHCHECK_ENABLED=false \
	CORS_ENABLED=false \
	HSTS_ENABLED=true \
	SESSION_COOKIE_SECURE=true \
	REFRESH_TOKEN_COOKIE_SECURE=true \
	FILES_MIME_TYPE_ALLOW_LIST=image/jpeg,image/png,image/webp \
	FILES_MAX_UPLOAD_SIZE=5mb

EXPOSE 8055

# Healthy only once the startup has applied the configuration and the seed
# (ready marker) and while Directus answers on /server/ping. The start period
# covers the longest legitimate startup: the startup lock wait (2 min), the
# server start (2 min) and the configuration and seed; during it the check runs
# every 2 seconds, so that a new container is reported healthy soon after it is ready.
HEALTHCHECK --interval=10s --timeout=5s --start-period=300s --start-interval=2s --retries=3 \
	CMD ["node", "-e", "require('node:fs').accessSync('/tmp/directus-startup-complete');fetch('http://127.0.0.1:'+(process.env.PORT||8055)+'/server/ping',{signal:AbortSignal.timeout(4000)}).then(r=>process.exit(r.ok?0:1),()=>process.exit(1))"]

CMD ["node", "/directus/jonathan-about/src/runtime/start.ts"]
