# Coastline Prints: production image.
#   docker compose up -d --build
FROM node:24-bookworm-slim AS base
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
RUN npx prisma generate && NODE_OPTIONS=--max-old-space-size=3072 npx next build

# 3. Run it.
FROM base AS runner
ENV NODE_ENV=production \
    HOST=0.0.0.0 \
    PORT=3100 \
    DATABASE_URL=file:/app/data/coastline.db \
    STORAGE_DIR=/app/storage
COPY --from=build /app ./
RUN mkdir -p /app/data /app/storage /app/backups \
 && chown -R node:node /app/data /app/storage /app/backups /app/.next
# Optional: OrcaSlicer for auto-slicing on-demand prints (PRINTING.md).
#   docker compose build --build-arg ORCA_APPIMAGE_URL=https://github.com/.../OrcaSlicer_Linux_....AppImage
ARG ORCA_APPIMAGE_URL=""
RUN if [ -n "$ORCA_APPIMAGE_URL" ]; then \
      apt-get update && apt-get install -y --no-install-recommends curl ca-certificates libgl1 libegl1 libgtk-3-0 libwebkit2gtk-4.1-0 libgstreamer1.0-0 libgstreamer-plugins-base1.0-0 \
      && curl -fsSL "$ORCA_APPIMAGE_URL" -o /tmp/orca.AppImage && chmod +x /tmp/orca.AppImage \
      && cd /opt && /tmp/orca.AppImage --appimage-extract >/dev/null && mv squashfs-root orca && rm /tmp/orca.AppImage \
      && rm -rf /var/lib/apt/lists/*; \
    fi
USER node
EXPOSE 3100
# Apply any new database migrations, then start the server.
CMD ["sh", "-c", "npx prisma migrate deploy && node scripts/start.mjs"]
