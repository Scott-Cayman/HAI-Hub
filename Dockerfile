FROM node:20-slim AS build
ENV PNPM_HOME=/pnpm
ENV PATH=$PNPM_HOME:$PATH
RUN npm install -g pnpm@10.24.0
WORKDIR /app

COPY package.json pnpm-lock.yaml pnpm-workspace.yaml tsconfig.base.json vitest.config.ts playwright.config.ts ./
COPY apps/web/package.json apps/web/package.json
COPY apps/worker/package.json apps/worker/package.json
COPY packages/agent-os/package.json packages/agent-os/package.json
COPY packages/db/package.json packages/db/package.json
COPY packages/shared/package.json packages/shared/package.json
COPY packages/model-router/package.json packages/model-router/package.json
COPY packages/storage/package.json packages/storage/package.json
COPY packages/capabilities/package.json packages/capabilities/package.json
COPY packages/workflow-runtime/package.json packages/workflow-runtime/package.json
RUN pnpm install --frozen-lockfile
COPY . .
RUN pnpm build

FROM node:20-slim AS runtime
ENV PNPM_HOME=/pnpm
ENV PATH=$PNPM_HOME:$PATH
ENV NODE_ENV=production
RUN npm install -g pnpm@10.24.0
WORKDIR /app
COPY --from=build /app /app
RUN mkdir -p /data/artifacts /data/uploads && chown -R node:node /data
USER node
EXPOSE 3000
CMD ["pnpm", "--filter", "@agenthub/web", "start"]
