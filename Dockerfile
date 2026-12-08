FROM node:22-bookworm-slim AS build
RUN apt-get update && apt-get install -y --no-install-recommends openssl ca-certificates && rm -rf /var/lib/apt/lists/*
WORKDIR /app
RUN corepack enable
COPY . .
RUN corepack pnpm install --frozen-lockfile
ENV DATABASE_URL=postgresql://maintenance:maintenance@localhost:5432/maintenance
RUN corepack pnpm db:generate && corepack pnpm --filter @maintenance/api build
ARG VITE_API_URL
RUN test -n "$VITE_API_URL" && VITE_API_URL="$VITE_API_URL" corepack pnpm --filter @maintenance/web build

FROM build AS api
ENV NODE_ENV=production
CMD ["node", "apps/api/dist/src/main.js"]

FROM caddy:2-alpine AS web
COPY --from=build /app/apps/web/dist /srv
