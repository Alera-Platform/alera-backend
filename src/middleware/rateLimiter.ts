import rateLimit, { type RateLimitRequestHandler } from 'express-rate-limit';
import { env } from '../config/env.js';

/**
 * Rate Limiting
 *
 * API'yi kötüye kullanım ve brute-force saldırılarına karşı korur.
 *
 * MİMARİ KARARI — FACTORY PATTERN:
 *
 * Daha önce limiter'lar modül-yükleme anında oluşturuluyordu (singleton).
 * Bu, test izolasyonunu BOZUYORDU: bir test 10 istek attığında, sonraki
 * test "fresh app" oluştursa bile aynı rate-limit memory store paylaşıyordu.
 *
 * Çözüm: limiter'lar createApp her çağrıldığında YENİ instance üretilir.
 * Her test suite kendi izole rate-limit state'ine sahip olur.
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
 */
export function createGeneralLimiter(): RateLimitRequestHandler {
  return rateLimit({
    windowMs: 15 * 60 * 1000, // 15 dakika
    max: 300,
    standardHeaders: true,
    legacyHeaders: false,
    skip: shouldSkipRateLimit,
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
 * Geriye dönük uyumluluk için singleton instance'lar.
 *
 * app.ts ve auth.routes.ts henüz factory pattern'e geçmedi — singleton
 * davranışını koruyoruz. Test izolasyonu için createApp factory'leri
 * doğrudan çağırmalı (bu eski export'lar yalnızca production yolu için).
 */
export const generalLimiter = createGeneralLimiter();
export const authLimiter = createAuthLimiter();
