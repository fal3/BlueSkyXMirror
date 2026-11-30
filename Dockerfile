# === Build stage ===
FROM node:22-slim AS build
WORKDIR /app
COPY package.json package-lock.json* ./
RUN npm ci --omit=dev
COPY src/ src/

# === Runtime stage ===
FROM node:22-slim
RUN apt-get update && apt-get install -y --no-install-recommends \
    ca-certificates \
    curl \
    ffmpeg \
  && curl -fsSL https://raw.githubusercontent.com/xdevplatform/xurl/main/install.sh | bash \
  && rm -rf /var/lib/apt/lists/*

COPY --from=build /app /app
WORKDIR /app

ENV NODE_ENV=production
EXPOSE 8080
USER node

CMD ["node", "src/index.js"]
