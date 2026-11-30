# === Build stage ===
FROM node:22-slim AS build
WORKDIR /app
COPY package.json package-lock.json* ./
RUN npm ci --omit=dev
COPY src/ src/

# === Runtime stage ===
FROM node:22-slim
ARG XURL_VERSION=1.3.4
ARG XURL_SHA256_AMD64=930b93e49d46664b8720fbdab3d16705641ba8c0c232b2f72b739ce635f57e43
ARG XURL_SHA256_ARM64=6b17519a6d7ba012c177b5091df960acbf59bf14b102b0558aa6d9f65eb66afe
RUN set -eux; \
    apt-get update && apt-get install -y --no-install-recommends \
      ca-certificates \
      curl \
      ffmpeg \
    ; \
    case "$(uname -m)" in \
      x86_64) XURL_ARCH="x86_64"; XURL_SHA256="${XURL_SHA256_AMD64}" ;; \
      aarch64|arm64) XURL_ARCH="arm64"; XURL_SHA256="${XURL_SHA256_ARM64}" ;; \
      *) echo "Unsupported architecture: $(uname -m)" >&2; exit 1 ;; \
    esac; \
    curl -fsSL -o /tmp/xurl.tar.gz "https://github.com/xdevplatform/xurl/releases/download/v${XURL_VERSION}/xurl_Linux_${XURL_ARCH}.tar.gz"; \
    echo "${XURL_SHA256}  /tmp/xurl.tar.gz" | sha256sum -c -; \
    tar -xzf /tmp/xurl.tar.gz -C /usr/local/bin xurl; \
    chmod 0755 /usr/local/bin/xurl; \
    rm -f /tmp/xurl.tar.gz; \
    apt-get purge -y --auto-remove curl; \
    rm -rf /var/lib/apt/lists/*

COPY --from=build /app /app
WORKDIR /app

ENV NODE_ENV=production
EXPOSE 8080
USER node

CMD ["node", "src/index.js"]
