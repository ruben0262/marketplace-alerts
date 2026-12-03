# Built by deploy/compose.yaml with the repository root as context.
# Two targets: `web` (site + API) and `worker` (scans + deliveries). Each image
# only changes when its own inputs change, so Compose recreates only that part.
FROM node:24-bookworm-slim AS frontend
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --ignore-scripts
COPY index.html vite.config.js ./
COPY shared ./shared
COPY src ./src
COPY public ./public
RUN npm run build

# Both roles need Python: the web server's connection test runs the scanner too.
FROM node:24-bookworm-slim AS base
ENV NODE_ENV=production PYTHONDONTWRITEBYTECODE=1 PYTHONUNBUFFERED=1 \
    PYTHON_BIN=/opt/venv/bin/python HOST=0.0.0.0 PORT=3000
WORKDIR /app
RUN apt-get update && apt-get install -y --no-install-recommends python3 python3-venv ca-certificates \
    && rm -rf /var/lib/apt/lists/* \
    && python3 -m venv /opt/venv
COPY pyproject.toml LICENSE ./
COPY listing_monitor ./listing_monitor
# pyproject.toml only needs a README to exist; copying the real one would
# rebuild both images, and restart the worker, after every docs edit.
RUN touch README.md && /opt/venv/bin/pip install --no-cache-dir .
COPY package.json package-lock.json ./
RUN npm ci --omit=dev --ignore-scripts && npm cache clean --force
COPY shared ./shared
COPY server ./server
COPY scripts/import-profile.js scripts/check-deployment.js ./scripts/
COPY config.example.yaml ./config.example.yaml
RUN mkdir -p /app/data && chown -R node:node /app/data
USER node
CMD ["node", "server/index.js"]

# No frontend: UI-only changes leave the worker image, and container, untouched.
FROM base AS worker

FROM base AS web
COPY --from=frontend /app/dist ./dist
EXPOSE 3000
HEALTHCHECK --interval=30s --timeout=15s --start-period=30s --retries=3 \
    CMD node -e "fetch('http://127.0.0.1:3000/api/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
