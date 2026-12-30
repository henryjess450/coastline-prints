# Coastline Prints: production image.
# To update the live shop, run  npm run deploy  on the Mac (never build on the shop's PC).
#   docker compose up -d --build
# Debian 13: OrcaSlicer's Linux build needs its newer system libraries.
FROM node:24-trixie-slim AS base
WORKDIR /app
ENV NEXT_TELEMETRY_DISABLED=1

# 1. Install dependencies (also generates the Prisma client via postinstall).
FROM base AS deps
# better-sqlite3 downloads a ready-made binary when one exists for this Node;
# when it doesn't, it compiles itself, which needs these (this stage only).
RUN apt-get update && apt-get install -y --no-install-recommends python3 make g++ && rm -rf /var/lib/apt/lists/*
COPY package.json package-lock.json prisma.config.ts ./
COPY prisma ./prisma
ENV DATABASE_URL=file:/app/data/coastline.db
# The download cache survives failed builds, and slow downloads get retried instead of failing the build.
RUN --mount=type=cache,target=/root/.npm \
    npm ci --fetch-retries=6 --fetch-retry-mintimeout=20000 --fetch-retry-maxtimeout=180000 --fetch-timeout=600000 --maxsockets=6

# 2. Build the site.
FROM base AS build
COPY --from=deps /app/node_modules ./node_modules
COPY . .
# Inlined into the browser bundle at build time.
ARG NEXT_PUBLIC_MAX_UPLOAD_MB=100
ENV NEXT_PUBLIC_MAX_UPLOAD_MB=$NEXT_PUBLIC_MAX_UPLOAD_MB \
    DATABASE_URL=file:/app/data/coastline.db
# Cap the build at 3 GB so a small Docker VM does not kill it (raise it if the build says "heap out of memory").
# Next keeps what it has already compiled between builds, so a small change builds faster.
RUN --mount=type=cache,target=/app/.next/cache \
    npx prisma generate && NODE_OPTIONS=--max-old-space-size=3072 npx next build

# 3. OrcaSlicer for auto-slicing on-demand prints (PRINTING.md). Skipped when ORCA_APPIMAGE_URL
#    is empty. Its own stage, so a code change doesn't download it again. The A1 Mini presets
#    it uses are in slicer/presets (made by scripts/slicer/presets.mjs from Orca's own profiles).
FROM base AS orca
ARG ORCA_APPIMAGE_URL=""
RUN mkdir -p /opt/orca && if [ -n "$ORCA_APPIMAGE_URL" ]; then \
      apt-get update && apt-get install -y --no-install-recommends curl ca-certificates \
      && curl -fsSL --retry 5 --retry-delay 10 "$ORCA_APPIMAGE_URL" -o /tmp/orca.AppImage && chmod +x /tmp/orca.AppImage \
      && cd /tmp && /tmp/orca.AppImage --appimage-extract >/dev/null && cp -a /tmp/squashfs-root/. /opt/orca/ && chmod -R a+rX /opt/orca \
      && rm -rf /tmp/orca.AppImage /tmp/squashfs-root /var/lib/apt/lists/*; \
    fi

# 4. The libraries OrcaSlicer needs (only when it's being installed). Its own stage, so
#    a code change doesn't redo it.
FROM base AS libs
ARG ORCA_APPIMAGE_URL=""
RUN if [ -n "$ORCA_APPIMAGE_URL" ]; then \
      apt-get update && apt-get install -y --no-install-recommends libgl1 libegl1 libgtk-3-0t64 libwebkit2gtk-4.1-0 libgstreamer1.0-0 libgstreamer-plugins-base1.0-0 libglu1-mesa \
        libsm6 libice6 libmspack0t64 libavformat61 libavcodec61 libswscale8 libavutil59 \
      && rm -rf /var/lib/apt/lists/*; \
    fi

# 5. Run it.
FROM libs AS runner
COPY --from=orca /opt/orca /opt/orca
COPY slicer/presets /opt/orca-presets
ENV NODE_ENV=production \
    HOST=0.0.0.0 \
    PORT=3100 \
    DATABASE_URL=file:/app/data/coastline.db \
    STORAGE_DIR=/app/storage
COPY --from=build /app ./
RUN mkdir -p /app/data /app/storage /app/backups \
 && chown -R node:node /app/data /app/storage /app/backups /app/.next
USER node
EXPOSE 3100
# Apply any new database migrations, then start the server.
CMD ["sh", "-c", "npx prisma migrate deploy && node scripts/start.mjs"]
