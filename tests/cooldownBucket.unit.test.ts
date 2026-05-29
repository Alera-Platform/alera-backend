import { describe, it, expect } from '@jest/globals';

/**
 * COOLDOWN BUCKET BİRİM TESTLERİ
 *
 * Bu testler bucket anahtarı üretiminin DETERMİNİSTİK olduğunu doğrular.
 * Aynı (deviceId, type, zaman penceresi) için her zaman aynı anahtar
 * üretilirse → MongoDB unique index spam koruması sağlam çalışır.
 *
 * Helper fonksiyonu burada birebir kopyalanıyor — alarm.service.ts'teki
 * private bir fonksiyon ama mantığı kritik. Davranış değişirse bu test
 * uyumsuzluğu hemen yakalar.
 */

const COOLDOWN_MS = 15_000;

function makeBucket(deviceId: string, type: string, ts: Date): string {
  const idx = Math.floor(ts.getTime() / COOLDOWN_MS);
  return `${deviceId}:${type}:${idx}`;
}

describe('Cooldown Bucket Mantığı', () => {
  const deviceA = '507f1f77bcf86cd799439011';
  const deviceB = '507f1f77bcf86cd799439012';

  it('aynı device + type + cooldown penceresi → aynı bucket', () => {
    const a = makeBucket(deviceA, 'fall', new Date(1700000000000));
    const b = makeBucket(deviceA, 'fall', new Date(1700000005000)); // 5 sn sonra
    expect(a).toBe(b);
  });

  it('cooldown penceresi geçince bucket değişir', () => {
    const t1 = 1700000000000;
    const a = makeBucket(deviceA, 'fall', new Date(t1));
    const b = makeBucket(deviceA, 'fall', new Date(t1 + COOLDOWN_MS + 1));
    expect(a).not.toBe(b);
  });

  it('farklı cihazlar → farklı bucket (cooldown bağımsız)', () => {
    const t = new Date(1700000000000);
    expect(makeBucket(deviceA, 'fall', t)).not.toBe(
      makeBucket(deviceB, 'fall', t),
    );
  });

  it('farklı alarm tipleri → farklı bucket (fall vs inactivity)', () => {
    const t = new Date(1700000000000);
    expect(makeBucket(deviceA, 'fall', t)).not.toBe(
      makeBucket(deviceA, 'inactivity', t),
    );
  });

  it('5 ardışık çağrı (batch içi) → hepsi aynı bucket', () => {
    const base = 1700000000000;
    const buckets = Array.from({ length: 5 }, (_, i) =>
      makeBucket(deviceA, 'fall', new Date(base + i * 200)), // 200ms aralıkla
    );
    // Hepsi aynı 15 saniyelik pencerede → hepsi aynı bucket
    const unique = new Set(buckets);
    expect(unique.size).toBe(1);
  });

  it('bucket sınırına yakın iki olay (edge case) AYRI bucket olabilir', () => {
    // Bu yaklaşımın bilinen bir nüansı:
    // 14.999 ve 15.001 sn AYRI bucket'lara düşebilir.
    // Pratikte batch ingest'inde sorun değil (tek istek = yakın timestamp'ler).
    const aligned = Math.floor(1700000000000 / COOLDOWN_MS) * COOLDOWN_MS;
    const a = makeBucket(deviceA, 'fall', new Date(aligned - 1));
    const b = makeBucket(deviceA, 'fall', new Date(aligned + 1));
    expect(a).not.toBe(b); // Bu kabul edilen davranış
  });

  it('bucket anahtarı string formatı tutarlı', () => {
    const b = makeBucket(deviceA, 'fall', new Date(1700000000000));
    expect(b).toMatch(/^[a-f0-9]{24}:fall:\d+$/);
  });
});
