# ============================================
# SENTINEL Backend — Multi-stage Dockerfile
# ============================================

# ---- Stage 1: Build ----
FROM node:20-alpine AS builder

WORKDIR /app

# Bağımlılıkları kur (layer cache için önce package dosyaları)
COPY package*.json ./
RUN npm ci

# Kaynağı kopyala ve derle
COPY tsconfig.json ./
COPY src ./src
RUN npm run build

# ---- Stage 2: Production ----
FROM node:20-alpine AS production

WORKDIR /app

# Güvenlik: root olmayan kullanıcı
RUN addgroup -S app && adduser -S app -G app

ENV NODE_ENV=production

# Sadece production bağımlılıkları
COPY package*.json ./
RUN npm ci --omit=dev && npm cache clean --force

# Derlenmiş kodu builder'dan al
COPY --from=builder /app/dist ./dist

# Giriş noktası script'i (LOG_PRETTY'ye göre log biçimi seçer)
COPY docker-entrypoint.sh ./
RUN chmod +x docker-entrypoint.sh

# Dosya sahipliğini app kullanıcısına ver
RUN chown -R app:app /app
USER app

EXPOSE 3000

# Healthcheck — /health endpoint'ini sorgular
HEALTHCHECK --interval=30s --timeout=5s --start-period=20s --retries=3 \
  CMD node -e "fetch('http://localhost:3000/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"

CMD ["./docker-entrypoint.sh"]
