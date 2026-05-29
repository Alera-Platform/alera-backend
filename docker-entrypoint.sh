#!/bin/sh
# ============================================
# SENTINEL Backend — Docker giris noktasi
#
# LOG_PRETTY ortam degiskenine gore loglama bicimini secer:
#   LOG_PRETTY=true  -> insan-okunur renkli loglar (gelistirme/demo)
#   LOG_PRETTY!=true -> ham JSON loglar (production / log toplama sistemleri)
# ============================================

if [ "$LOG_PRETTY" = "true" ]; then
  echo "[entrypoint] Starting with human-readable logs (pino-pretty)"
  exec node dist/server.js | npx pino-pretty --translateTime SYS:standard --ignore pid,hostname
else
  echo "[entrypoint] Starting with JSON logs"
  exec node dist/server.js
fi
