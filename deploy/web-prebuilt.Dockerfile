# notwik web server from files built beforehand by deploy/prebuild-web.sh (no npm registry needed on the Docker host).
# Select it with NOTWIK_WEB_DOCKERFILE=web-prebuilt.Dockerfile in deploy/.env. Build context: the repository root.
FROM node:26-bookworm-slim
WORKDIR /opt/notwik
COPY deploy/prebuilt/node_modules node_modules
COPY deploy/prebuilt/server server
COPY deploy/prebuilt/app app
RUN mkdir -p /data/docroot /data/app && chown -R node:node /data
USER node
ENV NOTWIK_DOCROOT=/data/docroot NOTWIK_DATA=/data/app NOTWIK_APP_DIR=/opt/notwik/app NOTWIK_PORT=8080 NODE_ENV=production
EXPOSE 8080
HEALTHCHECK --interval=30s --timeout=5s --start-period=20s CMD node -e "fetch('http://127.0.0.1:8080/health').then(r=>process.exit(r.ok?0:1),()=>process.exit(1))"
CMD ["node", "server/notwik-web.mjs"]
