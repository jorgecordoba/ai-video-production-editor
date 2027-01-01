# The browser version in a container (#122): docs/DOCKER.md. Start it with docker-compose.yml, which publishes it on this computer only.
FROM node:22-bookworm-slim AS build
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --no-audit --no-fund
COPY . .
# npm ci does not check the FFmpeg that ffmpeg-static downloads.
RUN node scripts/check-ffmpeg.mjs
RUN node node_modules/vite/bin/vite.js build && NODE_ENV=production node scripts/build-server.js
# The rest is inside dist and dist-server already.
RUN mkdir -p /out/node_modules/@hono \
  && cp -r node_modules/ffmpeg-static node_modules/hono node_modules/playwright-core /out/node_modules/ \
  && cp -r node_modules/@hono/node-server /out/node_modules/@hono/ \
  && cp -r dist dist-server package.json LICENSE NOTICE /out/

FROM node:22-bookworm-slim
# Chromium prints the storyboard PDF, with fonts for every script. ffprobe comes with ffmpeg, for your own checks: the app does not need it.
RUN apt-get update \
  && apt-get install -y --no-install-recommends chromium ffmpeg fonts-liberation fonts-noto-core fonts-noto-cjk ca-certificates \
  && rm -rf /var/lib/apt/lists/* \
  && mkdir -p /projects /data && chown node:node /projects && chmod 1777 /data
WORKDIR /app
COPY --from=build /out ./
# STUDIO_BROWSER_SANDBOX: Chromium cannot make its own sandbox in a container without more rights. It only prints, without scripts, and no page of the network.
ENV NODE_ENV=production HOME=/tmp STUDIO_ROOTS=/projects STUDIO_DATA=/data STUDIO_BROWSER_SANDBOX=off
USER node
VOLUME /data
EXPOSE 4310
CMD ["node", "dist-server/main.js", "--no-open"]
