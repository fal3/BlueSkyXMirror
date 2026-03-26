# === Build stage ===
FROM node:22-slim AS build
WORKDIR /app
COPY package.json package-lock.json* ./
RUN npm ci --omit=dev
COPY src/ src/

# === Runtime stage ===
FROM node:22-slim
RUN apt-get update && apt-get install -y --no-install-recommends \
    ffmpeg \
    ca-certificates \
  && rm -rf /var/lib/apt/lists/*

# Install xurl
COPY --from=build /app /app
WORKDIR /app

# xurl must be installed separately — copy from host or install here
# Uncomment and adjust if you have a xurl binary to copy in:
# COPY xurl /usr/local/bin/xurl

ENV NODE_ENV=production
EXPOSE 8080
USER node

CMD ["node", "src/index.js"]
