FROM node:24.22.1-bookworm-slim@sha256:55fb5f5a527ea2c5c4a95f963e48ef90aa38c7b346054fdc8ee9957a2b55d205 AS build
WORKDIR /app
COPY package.json package-lock.json ./
COPY packages/engine/package.json packages/engine/package.json
COPY packages/local/package.json packages/local/package.json
RUN --mount=type=secret,id=build_ca,required=false \
    if [ -f /run/secrets/build_ca ]; then NODE_EXTRA_CA_CERTS=/run/secrets/build_ca npm ci --no-audit; else npm ci --no-audit; fi
COPY . .
RUN npm run build:web

FROM node:24.22.1-bookworm-slim@sha256:55fb5f5a527ea2c5c4a95f963e48ef90aa38c7b346054fdc8ee9957a2b55d205 AS app-runtime
ENV NODE_ENV=production PORT=8080
WORKDIR /app
COPY --from=build --chown=node:node /app/apps/web/dist ./apps/web/dist
USER node
EXPOSE 8080
HEALTHCHECK --interval=30s --timeout=5s --start-period=10s CMD node -e "fetch('http://127.0.0.1:'+process.env.PORT+'/healthz').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
CMD ["node", "apps/web/dist/server/server.mjs"]

FROM app-runtime AS video-runtime
USER root
RUN apt-get update && apt-get install -y --no-install-recommends python3 python3-venv ca-certificates ffmpeg \
    && rm -rf /var/lib/apt/lists/*
COPY deploy/video-requirements.txt /opt/video-requirements.txt
RUN python3 -m venv /opt/video \
    && /opt/video/bin/pip install --no-cache-dir --only-binary=:all: --require-hashes --no-deps -r /opt/video-requirements.txt
ENV CROPOTTER_YTDLP=/opt/video/bin/yt-dlp
USER node

FROM app-runtime AS runtime
