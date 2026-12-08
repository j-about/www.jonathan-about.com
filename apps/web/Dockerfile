# Website image of www.jonathan-about.com. Build context: the repository root.
#
#   docker build -f apps/web/Dockerfile .
#
# The build stage installs the workspace with the frozen lockfile and builds
# the website (the client bundle with its precompressed variants, and the
# server); the runtime stage holds the build and the production dependencies
# only, and runs as the unprivileged `node` user. Configuration and secrets
# come from the environment at run time.

ARG NODE_IMAGE=node:26.14.0-slim@sha256:0266f6c9d930c7e62881a56f737231ea23fc02b0e96703da0784a09032f71389

FROM ${NODE_IMAGE} AS build

# Node.js 26 no longer bundles Corepack, so the pinned pnpm is installed explicitly.
RUN npm install --global --no-fund --no-audit pnpm@12.26.0

ENV CI=true
WORKDIR /workspace

COPY package.json pnpm-lock.yaml pnpm-workspace.yaml tsconfig.base.json ./
COPY packages/shared ./packages/shared
COPY packages/fonts ./packages/fonts
COPY packages/intro ./packages/intro
COPY packages/sound ./packages/sound
COPY apps/web ./apps/web

# Lifecycle scripts are skipped: the only one, the root `prepare`, installs Git hooks.
RUN pnpm install --frozen-lockfile --ignore-scripts --filter "@jonathan-about/web..."

RUN pnpm --filter @jonathan-about/web run build

RUN pnpm --filter @jonathan-about/web deploy --prod /out/web

FROM ${NODE_IMAGE}

# The runtime only runs Node.js: npm and npx are removed with their bundled
# dependencies, so that the image ships no package manager.
RUN rm -rf /usr/local/lib/node_modules/npm /usr/local/bin/npm /usr/local/bin/npx

ENV NODE_ENV=production \
	PORT=3000

WORKDIR /app
COPY --from=build /out/web/package.json ./package.json
COPY --from=build /out/web/node_modules ./node_modules
COPY --from=build /out/web/build ./build

USER node

EXPOSE 3000

HEALTHCHECK --interval=10s --timeout=5s --start-period=30s --start-interval=2s --retries=3 \
	CMD ["node", "-e", "fetch('http://127.0.0.1:'+(process.env.PORT||3000)+'/healthz',{signal:AbortSignal.timeout(4000)}).then(r=>process.exit(r.ok?0:1),()=>process.exit(1))"]

CMD ["node", "build/server/index.js"]
