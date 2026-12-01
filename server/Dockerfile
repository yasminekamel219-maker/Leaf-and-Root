# Leaf & Root API — production image. Build from the REPOSITORY ROOT (pnpm workspace):
#   docker build -f server/Dockerfile -t leaf-and-root-api .
# Runtime needs DATABASE_URL (and the other variables in DEPLOYMENT.md). Migrations are NOT run here:
# apply them as a separate, explicit step before rolling out a new version.

FROM node:22-alpine AS build
WORKDIR /repo
RUN corepack enable && corepack prepare pnpm@10.34.3 --activate
# Manifests first so dependency installation is cached independently of source changes.
COPY pnpm-lock.yaml pnpm-workspace.yaml package.json ./
COPY server/package.json server/
RUN pnpm install --frozen-lockfile --filter @leaf-and-root/api...
COPY server/ server/
# `prisma generate` only needs a syntactically valid URL; nothing connects during the build.
RUN DATABASE_URL=postgresql://build:build@localhost:5432/build pnpm --filter @leaf-and-root/api build
# Production-only node_modules plus the compiled dist/ in a self-contained folder.
RUN pnpm --filter @leaf-and-root/api deploy --legacy --prod /out

FROM node:22-alpine
# scrypt uses ~64 MiB per concurrent hash on the libuv pool; 2 threads keeps peak hashing memory
# around 128 MiB, which fits small free instances (Render Free: 512 MB).
ENV NODE_ENV=production \
    UV_THREADPOOL_SIZE=2
WORKDIR /app
COPY --from=build --chown=node:node /out/package.json ./
COPY --from=build --chown=node:node /out/node_modules ./node_modules
COPY --from=build --chown=node:node /out/dist ./dist
USER node
EXPOSE 3001
HEALTHCHECK --interval=30s --timeout=5s --start-period=20s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:'+(process.env.PORT||process.env.API_PORT||3001)+'/api/v1/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
CMD ["node", "dist/main.js"]
