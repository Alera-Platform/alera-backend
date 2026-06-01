import { describe, it, expect } from '@jest/globals';
import mongoose from 'mongoose';
import { magnitude3D, mean, variance, stdDev } from '../src/analysis/utils.js';
import { FallDetectionStrategy } from '../src/analysis/strategies/fallDetection.js';
import { InactivityDetectionStrategy } from '../src/analysis/strategies/inactivityDetection.js';
import { AnalysisRegistry } from '../src/analysis/registry.js';
import { SENSOR_TYPES } from '../src/types/sensor.js';
import { ALARM_TYPES, ALARM_SEVERITIES } from '../src/types/alarm.js';
import { env } from '../src/config/env.js';
import type {
  AnalysisInput,
  AnalysisContext,
  AnalysisStrategy,
} from '../src/analysis/types.js';

/**
 * Analiz Motoru Birim Testleri
 *
 * Bu testler DB GEREKTİRMEZ. Saf fonksiyonel davranışları doğrular.
 * Algoritmalar deterministik olduğu için sonuçlar matematiksel olarak öngörülebilir.
 */

const fakeDeviceId = new mongoose.Types.ObjectId();
const fakeUserId = new mongoose.Types.ObjectId();

function makeInput(
  data: { x: number; y: number; z: number },
  timestampMs: number = Date.now(),
): AnalysisInput {
  return {
    deviceId: fakeDeviceId,
    userId: fakeUserId,
    sensorType: SENSOR_TYPES.ACCELEROMETER,
    timestamp: new Date(timestampMs),
    data,
  };
}

// Boş bir context — history gerektirmeyen testler için
const emptyContext: AnalysisContext = {
  async fetchRecentReadings() {
    return [];
  },
};

// Geçmiş veri sağlayan mock context
function makeContextWithHistory(history: AnalysisInput[]): AnalysisContext {
  return {
    async fetchRecentReadings(_deviceId, _sensorType, limit, _olderThan) {
      return history.slice(-limit);
    },
  };
}

// ============================================
// Matematiksel Yardımcılar
// ============================================
describe('Analiz Utils — Matematiksel Yardımcılar', () => {
  describe('magnitude3D', () => {
    it('yerçekimi vektörünü doğru hesaplar', () => {
      // (0, 0, 9.81) → magnitude = 9.81
      expect(magnitude3D({ x: 0, y: 0, z: 9.81 })).toBeCloseTo(9.81, 5);
    });

    it('3-4-5 üçgen vektörünü doğru hesaplar', () => {
      // sqrt(3² + 4² + 0²) = 5
      expect(magnitude3D({ x: 3, y: 4, z: 0 })).toBeCloseTo(5, 5);
    });

    it('sıfır vektörü için 0 döner', () => {
      expect(magnitude3D({ x: 0, y: 0, z: 0 })).toBe(0);
    });

    it('negatif değerleri doğru ele alır (kare alındığı için)', () => {
      // sqrt((-3)² + (-4)² + 0²) = 5
      expect(magnitude3D({ x: -3, y: -4, z: 0 })).toBeCloseTo(5, 5);
    });

    it('büyük değerler için (düşme senaryosu)', () => {
      // |5, 10, 28| = sqrt(25 + 100 + 784) = sqrt(909) ≈ 30.15
      expect(magnitude3D({ x: 5, y: 10, z: 28 })).toBeCloseTo(30.149, 2);
    });
  });

  describe('mean', () => {
    it('boş dizi için 0 döner', () => {
      expect(mean([])).toBe(0);
    });

    it('tek elemanlı dizi için elemanın kendisi', () => {
      expect(mean([42])).toBe(42);
    });

    it('birden çok eleman için doğru ortalama', () => {
      expect(mean([1, 2, 3, 4, 5])).toBe(3);
      expect(mean([10, 20])).toBe(15);
    });
  });

  describe('variance', () => {
    it('boş dizi için 0 döner', () => {
      expect(variance([])).toBe(0);
    });

    it('aynı değerlerden oluşan dizi için 0 döner (hareketsizlik sinyali)', () => {
      expect(variance([5, 5, 5, 5, 5])).toBe(0);
    });

    it('bilinen değerler için doğru varyans', () => {
      // [2, 4, 4, 4, 5, 5, 7, 9] → ortalama 5, varyans 4
      expect(variance([2, 4, 4, 4, 5, 5, 7, 9])).toBe(4);
    });

    it('hareketsiz cihaz simülasyonu — çok düşük varyans', () => {
      // ~9.81 etrafında çok küçük dalgalanmalar
      const stillValues = [9.80, 9.81, 9.82, 9.81, 9.80, 9.81];
      expect(variance(stillValues)).toBeLessThan(0.001);
    });

    it('hareketli cihaz simülasyonu — yüksek varyans', () => {
      // Yürüyüş benzeri büyük dalgalanmalar
      const movingValues = [5, 12, 8, 15, 6, 14];
      expect(variance(movingValues)).toBeGreaterThan(10);
    });
  });

  describe('stdDev', () => {
    it('variance\'ın karekökü olur', () => {
      expect(stdDev([2, 4, 4, 4, 5, 5, 7, 9])).toBe(2); // sqrt(4)
    });
  });
});

// ============================================
// FallDetectionStrategy
// ============================================
describe('FallDetectionStrategy', () => {
  const strategy = new FallDetectionStrategy();

  describe('appliesTo', () => {
    it('accelerometer için true döner', () => {
      expect(strategy.appliesTo(SENSOR_TYPES.ACCELEROMETER)).toBe(true);
    });

    it('diğer sensör tipleri için false döner', () => {
      expect(strategy.appliesTo(SENSOR_TYPES.GYROSCOPE)).toBe(false);
      expect(strategy.appliesTo(SENSOR_TYPES.GPS)).toBe(false);
      expect(strategy.appliesTo(SENSOR_TYPES.BATTERY)).toBe(false);
    });
  });

  describe('analyze', () => {
    it('durağan cihazda (~9.81) alarm üretmez', async () => {
      const result = await strategy.analyze(
        makeInput({ x: 0.1, y: 0.1, z: 9.81 }),
        emptyContext,
      );
      expect(result).toBeNull();
    });

    it('normal yürüyüş ivmesinde (~12-15) alarm üretmez', async () => {
      // |2, 3, 14| = sqrt(4+9+196) ≈ 14.46 — eşik altında
      const result = await strategy.analyze(
        makeInput({ x: 2, y: 3, z: 14 }),
        emptyContext,
      );
      expect(result).toBeNull();
    });

    it('serbest düşüş + ORTA darbe → HIGH (kritik değil)', async () => {
      // Serbest düşüş + orta darbe (mag≈30, kritik 40 altı) → HIGH severity.
      const freeFallContext = {
        async fetchRecentReadings() {
          return [
            makeInput({ x: 0.5, y: 0.5, z: 1.5 }), // |a| ≈ 1.66 → serbest düşüş
            makeInput({ x: 1, y: 1, z: 2 }), // |a| ≈ 2.45
            makeInput({ x: 8, y: 5, z: 9 }), // toparlanma
          ];
        },
      };
      // |5, 10, 28| ≈ 30.15 → darbe eşiği üstü ama kritik altı
      const result = await strategy.analyze(
        makeInput({ x: 5, y: 10, z: 28 }),
        freeFallContext,
      );
      expect(result).not.toBeNull();
      expect(result?.alarmType).toBe(ALARM_TYPES.FALL);
      expect(result?.severity).toBe(ALARM_SEVERITIES.HIGH);
      expect(
        (result?.metadata as { freeFallDetected: boolean }).freeFallDetected,
      ).toBe(true);
    });

    it('serbest düşüş + KRİTİK darbe → CRITICAL', async () => {
      // Serbest düşüş + kritik darbe (mag>40) → CRITICAL severity.
      const freeFallContext = {
        async fetchRecentReadings() {
          return [
            makeInput({ x: 0.5, y: 0.5, z: 1.5 }), // serbest düşüş
            makeInput({ x: 1, y: 1, z: 2 }),
          ];
        },
      };
      // |20, 30, 30| ≈ 47 → kritik eşik üstü
      const result = await strategy.analyze(
        makeInput({ x: 20, y: 30, z: 30 }),
        freeFallContext,
      );
      expect(result).not.toBeNull();
      expect(result?.severity).toBe(ALARM_SEVERITIES.CRITICAL);
    });

    it('serbest düşüş yok + kritik darbe + öncesi hareketli → HIGH (olası düşme)', async () => {
      // Serbest düşüş yakalanamadı ama kritik darbe + öncesinde hareket.
      // Artık CRITICAL değil HIGH — serbest düşüş kanıtı olmadan kesin değil.
      const movingContext = {
        async fetchRecentReadings() {
          return [
            makeInput({ x: 5, y: 8, z: 12 }), // |a| ≈ 15.4 (hareketli)
            makeInput({ x: 10, y: 6, z: 14 }), // |a| ≈ 18.5
            makeInput({ x: 3, y: 4, z: 16 }), // |a| ≈ 16.8
          ];
        },
      };
      // |10, 20, 35| ≈ 40.9 → kritik eşik üstü
      const result = await strategy.analyze(
        makeInput({ x: 10, y: 20, z: 35 }),
        movingContext,
      );
      expect(result).not.toBeNull();
      expect(result?.severity).toBe(ALARM_SEVERITIES.HIGH);
    });

    it('orta darbe + serbest düşüş yok + öncesi sabit → FALSE POSITIVE elenir', async () => {
      // Masaya telefon bırakma / sabit cihaza vurma senaryosu:
      // darbe orta (30), serbest düşüş yok, öncesi tamamen sabit.
      const stillContext = {
        async fetchRecentReadings() {
          return [
            makeInput({ x: 0, y: 0, z: 9.81 }),
            makeInput({ x: 0, y: 0, z: 9.81 }),
            makeInput({ x: 0, y: 0, z: 9.82 }),
          ];
        },
      };
      const result = await strategy.analyze(
        makeInput({ x: 5, y: 10, z: 28 }),
        stillContext,
      );
      // Serbest düşüş yok + öncesi sabit → alarm YOK
      expect(result).toBeNull();
    });

    it('aşırı yüksek darbe AMA serbest düşüş/hareket yok → FALSE POSITIVE elenir', async () => {
      // Faz 1: "aşırı darbe tek başına bildirilir" kuralı KALDIRILDI.
      // Telefonu sert sallamak/çarpmak 60+ m/s² üretebilir; serbest düşüş
      // veya öncesi-hareket bağlamı yoksa düşme sayılmaz.
      // |40, 30, 40| ≈ 64 → çok yüksek ama bağlamsız → alarm YOK
      const result = await strategy.analyze(
        makeInput({ x: 40, y: 30, z: 40 }),
        emptyContext,
      );
      expect(result).toBeNull();
    });

    it('metadata içinde magnitude, confidence ve threshold döner', async () => {
      const freeFallContext = {
        async fetchRecentReadings() {
          return [makeInput({ x: 0.5, y: 0.5, z: 1.5 })];
        },
      };
      const result = await strategy.analyze(
        makeInput({ x: 5, y: 10, z: 28 }),
        freeFallContext,
      );
      expect(result?.metadata).toMatchObject({
        algorithm: 'fall-detector',
        threshold: 25,
      });
      expect((result?.metadata as { magnitude: number }).magnitude).toBeCloseTo(
        30.149,
        2,
      );
      expect(
        (result?.metadata as { confidence: string }).confidence,
      ).toBeDefined();
    });

    it('yanlış sensör tipi gelirse null döner (savunma)', async () => {
      const input: AnalysisInput = {
        ...makeInput({ x: 0, y: 0, z: 0 }),
        sensorType: SENSOR_TYPES.GPS,
      };
      const result = await strategy.analyze(input, emptyContext);
      expect(result).toBeNull();
    });
  });
});

// ============================================
// InactivityDetectionStrategy
// ============================================
describe('InactivityDetectionStrategy', () => {
  const strategy = new InactivityDetectionStrategy();

  describe('appliesTo', () => {
    it('accelerometer için true döner', () => {
      expect(strategy.appliesTo(SENSOR_TYPES.ACCELEROMETER)).toBe(true);
    });

    it('diğer tipler için false döner', () => {
      expect(strategy.appliesTo(SENSOR_TYPES.GPS)).toBe(false);
    });
  });

  describe('analyze', () => {
    it('yeterli history yoksa null döner', async () => {
      // Sadece 5 okumayla pencere dolmaz (WINDOW_SIZE gerekli)
      const history = Array.from({ length: 5 }, (_, i) =>
        makeInput({ x: 0, y: 0, z: 9.81 }, Date.now() - i * 1000),
      );
      const result = await strategy.analyze(
        makeInput({ x: 0, y: 0, z: 9.81 }),
        makeContextWithHistory(history),
      );
      expect(result).toBeNull();
    });

    it('zamansal pencere çok kısaysa null döner', async () => {
      // Pencere dolu ama hepsi son ~1 saniyede — anlamlı değil (MIN_WINDOW_MS)
      const now = Date.now();
      const count = env.INACTIVITY_WINDOW_SIZE - 1;
      const history = Array.from({ length: count }, (_, i) =>
        makeInput({ x: 0, y: 0, z: 9.81 }, now - 1000 + i * (1000 / count)),
      );
      const result = await strategy.analyze(
        makeInput({ x: 0, y: 0, z: 9.81 }, now),
        makeContextWithHistory(history),
      );
      expect(result).toBeNull();
    });

    it('uzun süre durağan cihazda alarm üretir', async () => {
      // Pencereyi dolduracak kadar okuma, 60 saniyeye yayılı, varyans düşük
      const now = Date.now();
      const count = env.INACTIVITY_WINDOW_SIZE - 1;
      const span = 60_000;
      const history = Array.from({ length: count }, (_, i) =>
        makeInput(
          { x: 0.01, y: 0.01, z: 9.81 + (i % 2) * 0.001 }, // çok düşük varyans
          now - span + i * (span / count),
        ),
      );
      const current = makeInput({ x: 0.01, y: 0.01, z: 9.81 }, now);

      const result = await strategy.analyze(
        current,
        makeContextWithHistory(history),
      );

      expect(result).not.toBeNull();
      expect(result?.alarmType).toBe(ALARM_TYPES.INACTIVITY);
      expect(result?.severity).toBe(ALARM_SEVERITIES.MEDIUM);
    });

    it('AZ okuma ama YETERLİ zaman span → alarm üretir (örnekleme-hızı bağımsız)', async () => {
      // KÖK NEDEN REGRESYON TESTİ:
      // Eskiden "tam WINDOW_SIZE okuma" şartı vardı; 10Hz'de 150 okuma
      // sadece 15sn span ettiği için 30sn koşulu hiç sağlanmaz, alarm
      // HİÇ gelmezdi. Yeni mantık ZAMAN-tabanlı: 30sn'yi aşan, makul
      // yoğunlukta (ama WINDOW_SIZE'tan az) bir pencere de tetiklemeli.
      const now = Date.now();
      // 40 saniyeye yayılı 200 okuma (5Hz) — WINDOW_SIZE(400)'ten AZ ama
      // zaman penceresi 30sn'yi aşıyor ve yoğunluk yeterli.
      const span = 40_000;
      const count = 200;
      const history = Array.from({ length: count - 1 }, (_, i) =>
        makeInput(
          { x: 0.01, y: 0.01, z: 9.81 + (i % 2) * 0.001 },
          now - span + i * (span / count),
        ),
      );
      const current = makeInput({ x: 0.01, y: 0.01, z: 9.81 }, now);

      const result = await strategy.analyze(
        current,
        makeContextWithHistory(history),
      );

      expect(result).not.toBeNull();
      expect(result?.alarmType).toBe(ALARM_TYPES.INACTIVITY);
    });

    it('yürüyüş benzeri varyansta alarm üretmez', async () => {
      const now = Date.now();
      const count = env.INACTIVITY_WINDOW_SIZE - 1;
      const span = 60_000;
      const history = Array.from({ length: count }, (_, i) =>
        makeInput(
          {
            x: Math.sin(i) * 3,
            y: Math.cos(i) * 3,
            z: 9.81 + Math.sin(i * 2) * 5,
          },
          now - span + i * (span / count),
        ),
      );
      const current = makeInput({ x: 3, y: 2, z: 14 }, now);

      const result = await strategy.analyze(
        current,
        makeContextWithHistory(history),
      );

      expect(result).toBeNull();
    });

    it('metadata içinde varyans ve pencere bilgisi döner', async () => {
      const now = Date.now();
      const count = env.INACTIVITY_WINDOW_SIZE - 1;
      const span = 60_000;
      const history = Array.from({ length: count }, (_, i) =>
        makeInput({ x: 0, y: 0, z: 9.81 }, now - span + i * (span / count)),
      );
      const current = makeInput({ x: 0, y: 0, z: 9.81 }, now);

      const result = await strategy.analyze(
        current,
        makeContextWithHistory(history),
      );

      expect(result?.metadata).toMatchObject({
        algorithm: 'inactivity-detector',
        windowSize: env.INACTIVITY_WINDOW_SIZE,
      });
      expect(
        (result?.metadata as { variance: number }).variance,
      ).toBeLessThan(0.1);
    });
  });
});

// ============================================
// AnalysisRegistry
// ============================================
describe('AnalysisRegistry', () => {
  it('strateji kaydedilebilir ve sayılabilir', () => {
    const registry = new AnalysisRegistry();
    expect(registry.size()).toBe(0);
    registry.register(new FallDetectionStrategy());
    expect(registry.size()).toBe(1);
    registry.register(new InactivityDetectionStrategy());
    expect(registry.size()).toBe(2);
  });

  it('clear() tüm stratejileri siler', () => {
    const registry = new AnalysisRegistry();
    registry.register(new FallDetectionStrategy());
    registry.clear();
    expect(registry.size()).toBe(0);
  });

  it('uygulanabilir stratejileri çalıştırır', async () => {
    const registry = new AnalysisRegistry();
    registry.register(new FallDetectionStrategy());

    // Serbest düşüş context'i — yeni çok-fazlı mantıkta gerçek düşme imzası
    const freeFallContext = {
      async fetchRecentReadings() {
        return [makeInput({ x: 0.5, y: 0.5, z: 1.5 })]; // serbest düşüş
      },
    };

    const results = await registry.analyze(
      makeInput({ x: 5, y: 10, z: 28 }), // darbe
      freeFallContext,
    );

    expect(results.length).toBe(1);
    expect(results[0]!.alarmType).toBe(ALARM_TYPES.FALL);
  });

  it('uygulanamayan stratejileri atlar', async () => {
    const registry = new AnalysisRegistry();
    registry.register(new FallDetectionStrategy());

    // GPS okuması — fall detector buna uygulanmaz
    const gpsInput: AnalysisInput = {
      ...makeInput({ x: 0, y: 0, z: 0 }),
      sensorType: SENSOR_TYPES.GPS,
      data: { lat: 41, lng: 29 },
    };
    const results = await registry.analyze(gpsInput, emptyContext);
    expect(results).toEqual([]);
  });

  it('bir stratejinin hatası diğerlerini etkilemez', async () => {
    const registry = new AnalysisRegistry();

    const broken: AnalysisStrategy = {
      name: 'broken-strategy',
      appliesTo: () => true,
      analyze: async () => {
        throw new Error('boom');
      },
    };

    registry.register(broken);
    registry.register(new FallDetectionStrategy());

    // Gerçek düşme imzası: serbest düşüş context + kritik darbe.
    const freeFallContext = {
      async fetchRecentReadings() {
        return [makeInput({ x: 0.5, y: 0.5, z: 1.5 })]; // serbest düşüş
      },
    };
    const results = await registry.analyze(
      makeInput({ x: 20, y: 30, z: 30 }), // |a| ≈ 47 kritik darbe
      freeFallContext,
    );

    // Broken fail oldu ama fall-detector sonucu hâlâ var
    expect(results.length).toBe(1);
    expect(results[0]!.alarmType).toBe(ALARM_TYPES.FALL);
  });

  it('hiç anomali yoksa boş dizi döner', async () => {
    const registry = new AnalysisRegistry();
    registry.register(new FallDetectionStrategy());

    const results = await registry.analyze(
      makeInput({ x: 0, y: 0, z: 9.81 }), // durağan
      emptyContext,
    );

    expect(results).toEqual([]);
  });
});
