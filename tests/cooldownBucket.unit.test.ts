import { describe, it, expect } from '@jest/globals';
import { env } from '../src/config/env.js';

/**
 * COOLDOWN BUCKET BİRİM TESTLERİ
 *
 * Bu testler bucket anahtarı üretiminin DETERMİNİSTİK olduğunu doğrular.
 * Aynı (deviceId, type, zaman penceresi) için her zaman aynı anahtar
 * üretilirse → MongoDB unique index spam koruması sağlam çalışır.
 *
 * Sabitler env'den okunur (prod ile senkron kalır): düşme cooldown'u
 * kısa (anlık olay), inactivity cooldown'u uzun (sürekli durum).
 */

const COOLDOWN_MS = env.ALARM_COOLDOWN_MS;
const INACTIVITY_COOLDOWN_MS = env.INACTIVITY_COOLDOWN_MS;

function cooldownMsForType(type: string): number {
  return type === 'inactivity' ? INACTIVITY_COOLDOWN_MS : COOLDOWN_MS;
}

function makeBucket(deviceId: string, type: string, ts: Date): string {
  const idx = Math.floor(ts.getTime() / cooldownMsForType(type));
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
    // Bucket başlangıcına hizala ki 5×200ms tek pencerede kalsın (sınır riski yok)
    const base = Math.floor(1700000000000 / COOLDOWN_MS) * COOLDOWN_MS;
    const buckets = Array.from({ length: 5 }, (_, i) =>
      makeBucket(deviceA, 'fall', new Date(base + i * 200)), // 200ms aralıkla
    );
    // Hepsi aynı cooldown penceresinde → hepsi aynı bucket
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

  describe('Tipe-göre cooldown (inactivity vs fall)', () => {
    it('inactivity, fall cooldown penceresinden daha uzundur', () => {
      // İki olay, fall cooldown'unun üstünde ama inactivity'nin altında
      // bir aralıkla: fall AYRI bucket'a, inactivity AYNI bucket'a düşer.
      // t1, inactivity bucket başına hizalı → t2 hâlâ aynı inactivity penceresinde.
      const t1 =
        Math.floor(1700000000000 / env.INACTIVITY_COOLDOWN_MS) *
        env.INACTIVITY_COOLDOWN_MS;
      const t2 = t1 + env.ALARM_COOLDOWN_MS + 5_000; // fall penceresini aşar

      const fallA = makeBucket(deviceA, 'fall', new Date(t1));
      const fallB = makeBucket(deviceA, 'fall', new Date(t2));
      expect(fallA).not.toBe(fallB); // fall: pencere aşıldı → ayrı

      const inactA = makeBucket(deviceA, 'inactivity', new Date(t1));
      const inactB = makeBucket(deviceA, 'inactivity', new Date(t2));
      expect(inactA).toBe(inactB); // inactivity: 60sn içinde → aynı
    });

    it('inactivity 60sn sonra yeni bucket → periyodik yeniden tetikleme', () => {
      // Sürekli sabit kalan cihaz: 60 saniye sonra yeni bucket açılır,
      // böylece hareketsizlik alarmı periyodik olarak yeniden üretilir.
      // ESKİ BUG: 15sn cooldown ile pencere (30sn) uyumsuzluğu tutarsız
      // tetikleme yaratıyordu.
      const t1 = 1700000000000;
      const a = makeBucket(deviceA, 'inactivity', new Date(t1));
      const b = makeBucket(
        deviceA,
        'inactivity',
        new Date(t1 + INACTIVITY_COOLDOWN_MS + 1),
      );
      expect(a).not.toBe(b);
    });
  });
});
