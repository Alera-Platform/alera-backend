/**
 * RATE LIMITING TESTLERİ
 *
 * NOT: Bu suite RATE_LIMIT_TEST_OVERRIDE=true env değişkeniyle çalıştırılmalı.
 * Aksi halde rate limiting test ortamında devre dışıdır ve testler atlanır.
 *
 * Çalıştırmak için:
 *   RATE_LIMIT_TEST_OVERRIDE=true npm test -- rateLimit
 *
 * Bu izolasyon önemli: diğer integration testleri sürekli istek attığı için
 * onları rate limit ile yavaşlatmak istemiyoruz. Sadece bu suite özellikle
 * rate limit davranışını doğrular.
 */

import {
  describe,
  it,
  expect,
  beforeAll,
  afterAll,
  beforeEach,
} from '@jest/globals';
import request from 'supertest';
import type { Express } from 'express';
import {
  setupTestDatabase,
  teardownTestDatabase,
  clearTestDatabase,
} from './helpers/database.js';
import { resetCounters } from './helpers/factories.js';

const overrideEnabled = process.env.RATE_LIMIT_TEST_OVERRIDE === 'true';
const describeOrSkip = overrideEnabled ? describe : describe.skip;

let app: Express;

beforeAll(async () => {
  await setupTestDatabase();
  // ÖNEMLI: app oluşturmadan ÖNCE override flag set edilmeli
  const { createApp } = await import('../src/app.js');
  app = createApp();
});

afterAll(async () => {
  await teardownTestDatabase();
});

beforeEach(async () => {
  await clearTestDatabase();
  resetCounters();
});

describeOrSkip('Rate Limiting (RATE_LIMIT_TEST_OVERRIDE=true gerekli)', () => {
  describe('Auth Rate Limiter', () => {
    it('10 başarısız login denemesinden sonra 429 döner', async () => {
      // 10 başarısız login (kullanıcı yok → 401)
      // Auth limiter `skipSuccessfulRequests: true` — başarısızlar sayılır
      const badCreds = {
        email: 'nobody@test.local',
        password: 'WrongPass1',
      };

      for (let i = 0; i < 10; i++) {
        const res = await request(app).post('/api/auth/login').send(badCreds);
        expect(res.status).toBe(401);
      }

      // 11. deneme — rate limit
      const final = await request(app).post('/api/auth/login').send(badCreds);
      expect(final.status).toBe(429);
      expect(final.body.error?.code).toBe('AUTH_RATE_LIMIT_EXCEEDED');
    });

    it('register endpoint aynı rate limit altında', async () => {
      const body = {
        username: 'someone',
        email: 'invalid-email', // geçersiz → 400 ama auth limiter'a sayılır
        password: 'pass',
      };

      for (let i = 0; i < 10; i++) {
        await request(app).post('/api/auth/register').send(body);
      }

      const final = await request(app)
        .post('/api/auth/register')
        .send(body);
      expect(final.status).toBe(429);
    });

    it('rate limit header bilgisi yanıtta bulunur', async () => {
      const res = await request(app)
        .post('/api/auth/login')
        .send({ email: 'x@t.co', password: 'wrong' });
      // express-rate-limit standard headers
      expect(res.headers['ratelimit-limit']).toBeDefined();
      expect(res.headers['ratelimit-remaining']).toBeDefined();
    });
  });

  describe('General API Limiter', () => {
    it('genel limit auth limitten daha yüksek (300/15dk)', async () => {
      // Burada limiti aşacak kadar istek atmak pratikte zor.
      // Bunun yerine header kontrolüyle limit ayarını doğrulayalım.
      const res = await request(app).get('/health');
      // /health rate limit altında değil (sadece /api altı)
      // Bir /api endpoint'ine bakalım — 401 dönecek ama header gelecek
      const apiRes = await request(app).get('/api/devices');
      expect(apiRes.headers['ratelimit-limit']).toBe('300');
    });
  });

  describe('Sensor Telemetry Limiter (IoT akışı)', () => {
    it('sensör endpoint genel limitten MUAF — kendi yüksek limiti (1200)', async () => {
      // Sensör endpoint'i kendi limiterini kullanmalı: 1200, 300 değil.
      // Auth gerektirir → 401 döner ama rate-limit header'ı sensör
      // limiter'ından gelir (genel limiterdan değil).
      const res = await request(app).post('/api/sensor-readings').send({});
      expect(res.headers['ratelimit-limit']).toBe('1200');
    });

    it('genel API endpoint hâlâ 300 limitinde (sensör muafiyeti yan etki yapmaz)', async () => {
      const res = await request(app).get('/api/devices');
      expect(res.headers['ratelimit-limit']).toBe('300');
    });
  });
});

// Override kapalıyken bile bir test çalışsın ki suite "boş test suite" hatası vermesin
describe('Rate Limiting (override durumu)', () => {
  it('test ortamında override flag durumunu raporlar', () => {
    if (!overrideEnabled) {
      console.log(
        '[INFO] Rate limit testleri atlandı. Çalıştırmak için:\n' +
          '  RATE_LIMIT_TEST_OVERRIDE=true npm test -- rateLimit',
      );
    }
    expect(typeof overrideEnabled).toBe('boolean');
  });
});
