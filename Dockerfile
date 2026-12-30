FROM node:22-slim AS build
WORKDIR /app
RUN corepack enable
# The lists of packages first, so changing code doesn't download everything again.
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY apps/server/package.json apps/server/
COPY apps/web/package.json apps/web/
COPY packages/content/package.json packages/content/
COPY packages/core/package.json packages/core/
COPY packages/protocol/package.json packages/protocol/
COPY packages/spotify/package.json packages/spotify/
RUN pnpm install --frozen-lockfile
COPY apps apps
COPY packages packages
RUN pnpm build && pnpm --filter @tracklash/server bundle

FROM node:22-slim
WORKDIR /app
ENV NODE_ENV=production NODE_OPTIONS=--enable-source-maps PORT=8080 TRACKLASH_DATA=/data
COPY --from=build /app/apps/server/dist apps/server/dist
COPY --from=build /app/apps/web/dist apps/web/dist
COPY package.json THIRD_PARTY_NOTICES.md ./
# Fly gives the volume mounted here to the user below.
RUN mkdir /data && chown node:node /data
USER node
EXPOSE 8080
# Node directly, not pnpm, so it receives the stop signal and can save the rooms.
CMD ["node", "apps/server/dist/main.js"]
