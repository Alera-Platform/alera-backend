import { describe, it, expect } from '@jest/globals';
import mongoose from 'mongoose';
import { magnitude3D, mean, variance, stdDev } from '../src/analysis/utils.js';
import { FallDetectionStrategy } from '../src/analysis/strategies/fallDetection.js';
import { InactivityDetectionStrategy } from '../src/analysis/strategies/inactivityDetection.js';
import { AnalysisRegistry } from '../src/analysis/registry.js';
import { SENSOR_TYPES } from '../src/types/sensor.js';
import { ALARM_TYPES, ALARM_SEVERITIES } from '../src/types/alarm.js';
import type {
  AnalysisInput,
  AnalysisContext,
  AnalysisStrategy,
} from '../src/analysis/types.js';

/**
 * Faz 3 — Analiz Motoru Birim Testleri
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

    it('düşme ivmesinde (>25 m/s²) FALL alarmı üretir', async () => {
      // |5, 10, 28| ≈ 30.15 → eşik üstü
      const result = await strategy.analyze(
        makeInput({ x: 5, y: 10, z: 28 }),
        emptyContext,
      );
      expect(result).not.toBeNull();
      expect(result?.alarmType).toBe(ALARM_TYPES.FALL);
      expect(result?.severity).toBe(ALARM_SEVERITIES.HIGH);
    });

    it('kritik darbede (>40 m/s²) CRITICAL severity üretir', async () => {
      // |10, 20, 35| = sqrt(100+400+1225) ≈ 40.9
      const result = await strategy.analyze(
        makeInput({ x: 10, y: 20, z: 35 }),
        emptyContext,
      );
      expect(result?.severity).toBe(ALARM_SEVERITIES.CRITICAL);
    });

    it('metadata içinde magnitude ve threshold döner', async () => {
      const result = await strategy.analyze(
        makeInput({ x: 5, y: 10, z: 28 }),
        emptyContext,
      );
      expect(result?.metadata).toMatchObject({
        algorithm: 'fall-detector',
        threshold: 25,
      });
      expect((result?.metadata as { magnitude: number }).magnitude).toBeCloseTo(
        30.149,
        2,
      );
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
      // Sadece 5 okumayla pencere dolmaz (30 gerekli)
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
      // 30 okuma ama hepsi son 1 saniyede — anlamlı değil
      const now = Date.now();
      const history = Array.from({ length: 29 }, (_, i) =>
        makeInput({ x: 0, y: 0, z: 9.81 }, now - 1000 + i * 30),
      );
      const result = await strategy.analyze(
        makeInput({ x: 0, y: 0, z: 9.81 }, now),
        makeContextWithHistory(history),
      );
      expect(result).toBeNull();
    });

    it('uzun süre durağan cihazda alarm üretir', async () => {
      // 30 okuma, 60 saniye boyunca, varyans çok düşük
      const now = Date.now();
      const history = Array.from({ length: 29 }, (_, i) =>
        makeInput(
          { x: 0.01, y: 0.01, z: 9.81 + (i % 2) * 0.001 }, // çok düşük varyans
          now - 60_000 + i * 2_000,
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

    it('yürüyüş benzeri varyansta alarm üretmez', async () => {
      const now = Date.now();
      const history = Array.from({ length: 29 }, (_, i) =>
        makeInput(
          {
            x: Math.sin(i) * 3,
            y: Math.cos(i) * 3,
            z: 9.81 + Math.sin(i * 2) * 5,
          },
          now - 60_000 + i * 2_000,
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
      const history = Array.from({ length: 29 }, (_, i) =>
        makeInput({ x: 0, y: 0, z: 9.81 }, now - 60_000 + i * 2_000),
      );
      const current = makeInput({ x: 0, y: 0, z: 9.81 }, now);

      const result = await strategy.analyze(
        current,
        makeContextWithHistory(history),
      );

      expect(result?.metadata).toMatchObject({
        algorithm: 'inactivity-detector',
        windowSize: 30,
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

    const results = await registry.analyze(
      makeInput({ x: 5, y: 10, z: 28 }), // düşme
      emptyContext,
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

    const results = await registry.analyze(
      makeInput({ x: 5, y: 10, z: 28 }),
      emptyContext,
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
