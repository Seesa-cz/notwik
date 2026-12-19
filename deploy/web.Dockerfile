# notwik web server (T126): the app's web build and @notwik/web in one image. Build context: the repository root.
FROM node:26-bookworm-slim AS build
WORKDIR /src
COPY package.json package-lock.json ./
COPY packages/core/package.json packages/core/
COPY packages/mcp/package.json packages/mcp/
COPY packages/web/package.json packages/web/
COPY app/package.json app/
RUN npm ci --no-audit --no-fund
COPY packages packages
COPY app app
RUN npm run build:web -w @notwik/app && npm run build -w @notwik/web

FROM node:26-bookworm-slim
WORKDIR /opt/notwik
# jsdom stays outside the bundle (it loads files at run time), so it is the only package installed here, in the versions of its lock file (T201).
COPY deploy/runtime/package.json deploy/runtime/package-lock.json ./
RUN npm ci --no-audit --no-fund --omit=dev && npm cache clean --force
COPY --from=build /src/packages/web/dist/notwik-web.mjs server/notwik-web.mjs
COPY --from=build /src/app/dist-web app
RUN mkdir -p /data/docroot /data/app && chown -R node:node /data
USER node
ENV NOTWIK_DOCROOT=/data/docroot NOTWIK_DATA=/data/app NOTWIK_APP_DIR=/opt/notwik/app NOTWIK_PORT=8080 NODE_ENV=production
EXPOSE 8080
HEALTHCHECK --interval=30s --timeout=5s --start-period=20s CMD node -e "fetch('http://127.0.0.1:8080/health').then(r=>process.exit(r.ok?0:1),()=>process.exit(1))"
CMD ["node", "server/notwik-web.mjs"]
