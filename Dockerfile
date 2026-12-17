FROM node:24-alpine AS build
WORKDIR /repo
RUN corepack enable
COPY pnpm-lock.yaml pnpm-workspace.yaml package.json ./
COPY packages/shared/package.json packages/shared/
COPY apps/edge/package.json apps/edge/
COPY apps/server/package.json apps/server/
COPY apps/web/package.json apps/web/
# The web prepare script runs SvelteKit sync and needs its config.
COPY apps/web/vite.config.ts apps/web/tsconfig.json apps/web/
COPY apps/web/src/app.html apps/web/src/
RUN pnpm install --frozen-lockfile
COPY . .
RUN pnpm build && pnpm --filter @overload/server deploy --legacy --prod /out/server

FROM node:24-alpine
WORKDIR /app
ENV NODE_ENV=production PORT=8080 WEB_DIST=/app/web
COPY --from=build /out/server /app
COPY --from=build /repo/apps/web/build /app/web
EXPOSE 8080
USER node
CMD ["node","dist/index.js"]
