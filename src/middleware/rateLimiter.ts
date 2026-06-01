import rateLimit, { type RateLimitRequestHandler } from 'express-rate-limit';
import { env } from '../config/env.js';

/**
 * Rate Limiting
 *
 * API'yi kötüye kullanım ve brute-force saldırılarına karşı korur.
 *
 * SKIP MEKANİZMASI:
 * - Production: limit ASLA atlanmaz
 * - Test (varsayılan): limit atlanır (testler hızlı ardışık istek atar)
 * - Test (RATE_LIMIT_TEST_OVERRIDE=true): limit AKTİF
 *
 * İki seviye:
 *  - generalLimiter: tüm /api istekleri için makul bir tavan (300/15dk)
 *  - authLimiter:    login/register için sıkı limit (10/15dk)
 */

function shouldSkipRateLimit(): boolean {
  const isTest = env.NODE_ENV === 'test';
  const overrideForTest = process.env.RATE_LIMIT_TEST_OVERRIDE === 'true';
  return isTest && !overrideForTest;
}

/**
 * Genel API rate limiter'ı oluştur.
 * Her createApp çağrısı yeni bir instance alır → test izolasyonu.
 *
 * NOT: Sensör telemetrisi (/api/sensor-readings) bu genel limiterdan
 * MUAFTIR — kendi yüksek-tavanlı sensorLimiter'ını kullanır. Express
 * middleware eşleşmesinde '/api' kuralı sensör path'iyle de eşleştiği
 * için, burada açıkça atlıyoruz (çift limit uygulanmasını önler).
 */
export function createGeneralLimiter(): RateLimitRequestHandler {
  return rateLimit({
    windowMs: 15 * 60 * 1000, // 15 dakika
    max: 300,
    standardHeaders: true,
    legacyHeaders: false,
    skip: (req): boolean => {
      if (shouldSkipRateLimit()) return true;
      // Sensör telemetrisi genel limitten muaf (kendi limiteri var)
      return req.path.startsWith('/sensor-readings');
    },
    message: {
      success: false,
      error: {
        message: 'Çok fazla istek gönderildi, lütfen biraz bekleyin',
        code: 'RATE_LIMIT_EXCEEDED',
      },
    },
  });
}

/**
 * Auth rate limiter'ı oluştur — brute-force koruması.
 * Her createApp çağrısı yeni bir instance alır → test izolasyonu.
 */
export function createAuthLimiter(): RateLimitRequestHandler {
  return rateLimit({
    windowMs: 15 * 60 * 1000,
    max: 10,
    standardHeaders: true,
    legacyHeaders: false,
    skip: shouldSkipRateLimit,
    // Başarılı login'leri sayma — sadece başarısız denemeler önemli
    skipSuccessfulRequests: true,
    message: {
      success: false,
      error: {
        message:
          'Çok fazla giriş denemesi yapıldı, lütfen 15 dakika sonra tekrar deneyin',
        code: 'AUTH_RATE_LIMIT_EXCEEDED',
      },
    },
  });
}

/**
 * Sensör/telemetri rate limiter'ı oluştur.
 *
 */
export function createSensorLimiter(): RateLimitRequestHandler {
  return rateLimit({
    windowMs: 60 * 1000, // 1 dakika
    max: 1200, // kullanıcı başına dakikada 1200 istek (telemetri için bol)
    standardHeaders: true,
    legacyHeaders: false,
    skip: shouldSkipRateLimit,
    // IP yerine kimliği doğrulanmış kullanıcıya göre sınırla.
    // req.user authenticate middleware'inden gelir (sensör route'u korumalı).
    keyGenerator: (req): string => {
      const userId = (req as { user?: { id?: string } }).user?.id;
      return userId ?? req.ip ?? 'unknown';
    },
    message: {
      success: false,
      error: {
        message:
          'Sensör verisi gönderme hızı çok yüksek, lütfen gönderim sıklığını azaltın',
        code: 'SENSOR_RATE_LIMIT_EXCEEDED',
      },
    },
  });
}

/**
 * Geriye dönük uyumluluk için singleton instance'lar.
 *
 * app.ts ve auth.routes.ts henüz factory pattern'e geçmedi — singleton
 * davranışını koruyoruz. Test izolasyonu için createApp factory'leri
 * doğrudan çağırmalı (bu eski export'lar yalnızca production yolu için).
 */
export const generalLimiter = createGeneralLimiter();
export const authLimiter = createAuthLimiter();
export const sensorLimiter = createSensorLimiter();
