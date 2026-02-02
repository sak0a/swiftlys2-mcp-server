FROM node:20-alpine

WORKDIR /app

COPY package.json package-lock.json ./
RUN npm ci --omit=dev

COPY src/ ./src/

RUN mkdir -p /app/.cache

ENV NODE_ENV=production
ENV PORT=3000
ENV SWIFTLYS2_CACHE_PATH=/app/.cache/docs-cache.json

VOLUME /app/.cache

EXPOSE 3000

HEALTHCHECK --interval=30s --timeout=5s --start-period=60s --retries=3 \
  CMD wget -qO- http://localhost:3000/health || exit 1

CMD ["node", "src/server-http.js"]
