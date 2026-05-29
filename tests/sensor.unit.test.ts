import { describe, it, expect } from '@jest/globals';
import {
  ingestReadingsBodySchema,
  listReadingsQuerySchema,
} from '../src/validators/sensor.validators.js';
import {
  createDeviceBodySchema,
  updateDeviceBodySchema,
  objectIdSchema,
} from '../src/validators/device.validators.js';

describe('Sensor Validators — Birim Testler', () => {
  const validObjectId = '507f1f77bcf86cd799439011';

  describe('objectIdSchema', () => {
    it('geçerli ObjectId kabul eder', () => {
      expect(objectIdSchema.safeParse(validObjectId).success).toBe(true);
    });

    it('geçersiz ID reddedilir', () => {
      expect(objectIdSchema.safeParse('not-an-id').success).toBe(false);
      expect(objectIdSchema.safeParse('').success).toBe(false);
      expect(objectIdSchema.safeParse('1234').success).toBe(false);
    });
  });

  describe('ingestReadingsBodySchema — tek okuma', () => {
    it('accelerometer verisi kabul edilir ve readings dizisine çevrilir', () => {
      const result = ingestReadingsBodySchema.safeParse({
        deviceId: validObjectId,
        sensorType: 'accelerometer',
        data: { x: 0.1, y: 0.2, z: 9.8 },
      });
      expect(result.success).toBe(true);
      if (result.success) {
        expect(result.data.readings).toHaveLength(1);
        expect(result.data.readings[0]!.sensorType).toBe('accelerometer');
      }
    });

    it('gps verisi enlem/boylam doğrulanarak kabul edilir', () => {
      const result = ingestReadingsBodySchema.safeParse({
        deviceId: validObjectId,
        sensorType: 'gps',
        data: { lat: 41.0, lng: 28.9 },
      });
      expect(result.success).toBe(true);
    });

    it('geçersiz enlem (>90) reddedilir', () => {
      const result = ingestReadingsBodySchema.safeParse({
        deviceId: validObjectId,
        sensorType: 'gps',
        data: { lat: 91, lng: 0 },
      });
      expect(result.success).toBe(false);
    });

    it('battery seviyesi 0-100 dışında reddedilir', () => {
      const tooHigh = ingestReadingsBodySchema.safeParse({
        deviceId: validObjectId,
        sensorType: 'battery',
        data: { level: 150 },
      });
      const tooLow = ingestReadingsBodySchema.safeParse({
        deviceId: validObjectId,
        sensorType: 'battery',
        data: { level: -1 },
      });
      expect(tooHigh.success).toBe(false);
      expect(tooLow.success).toBe(false);
    });

    it('yanlış sensorType + data kombinasyonu reddedilir', () => {
      // accelerometer dedi ama gps verisi gönderdi
      const result = ingestReadingsBodySchema.safeParse({
        deviceId: validObjectId,
        sensorType: 'accelerometer',
        data: { lat: 41, lng: 29 }, // x, y, z yok
      });
      expect(result.success).toBe(false);
    });

    it('bilinmeyen sensorType reddedilir', () => {
      const result = ingestReadingsBodySchema.safeParse({
        deviceId: validObjectId,
        sensorType: 'temperature', // bizim listede yok
        data: { value: 25 },
      });
      expect(result.success).toBe(false);
    });
  });

  describe('ingestReadingsBodySchema — batch', () => {
    it('birden çok okuma kabul edilir', () => {
      const result = ingestReadingsBodySchema.safeParse({
        deviceId: validObjectId,
        readings: [
          { sensorType: 'accelerometer', data: { x: 0, y: 0, z: 9.8 } },
          { sensorType: 'gyroscope', data: { x: 0, y: 0, z: 0 } },
          { sensorType: 'gps', data: { lat: 41, lng: 29 } },
        ],
      });
      expect(result.success).toBe(true);
      if (result.success) {
        expect(result.data.readings).toHaveLength(3);
      }
    });

    it('boş readings dizisi reddedilir', () => {
      const result = ingestReadingsBodySchema.safeParse({
        deviceId: validObjectId,
        readings: [],
      });
      expect(result.success).toBe(false);
    });

    it('500\'den fazla okuma reddedilir', () => {
      const readings = Array.from({ length: 501 }, () => ({
        sensorType: 'accelerometer' as const,
        data: { x: 0, y: 0, z: 9.8 },
      }));
      const result = ingestReadingsBodySchema.safeParse({
        deviceId: validObjectId,
        readings,
      });
      expect(result.success).toBe(false);
    });

    it('ISO string timestamp tarihe çevirilir', () => {
      const result = ingestReadingsBodySchema.safeParse({
        deviceId: validObjectId,
        readings: [
          {
            sensorType: 'accelerometer',
            data: { x: 1, y: 2, z: 3 },
            timestamp: '2026-01-15T12:00:00Z',
          },
        ],
      });
      expect(result.success).toBe(true);
      if (result.success) {
        expect(result.data.readings[0]!.timestamp).toBeInstanceOf(Date);
      }
    });
  });

  describe('listReadingsQuerySchema', () => {
    it('default değerlerle çalışır', () => {
      const result = listReadingsQuerySchema.safeParse({});
      expect(result.success).toBe(true);
      if (result.success) {
        expect(result.data.limit).toBe(100);
        expect(result.data.skip).toBe(0);
        expect(result.data.order).toBe('desc');
      }
    });

    it('from > to ise reddedilir', () => {
      const result = listReadingsQuerySchema.safeParse({
        from: '2026-12-01',
        to: '2026-01-01',
      });
      expect(result.success).toBe(false);
    });

    it('limit > 1000 reddedilir', () => {
      const result = listReadingsQuerySchema.safeParse({ limit: 5000 });
      expect(result.success).toBe(false);
    });
  });
});

describe('Device Validators — Birim Testler', () => {
  describe('createDeviceBodySchema', () => {
    it('minimum geçerli body kabul edilir', () => {
      const result = createDeviceBodySchema.safeParse({ name: 'Telefonum' });
      expect(result.success).toBe(true);
    });

    it('platform değeri opsiyonel ama enum dışı reddedilir', () => {
      const ok = createDeviceBodySchema.safeParse({
        name: 'Telefonum',
        platform: 'android',
      });
      const bad = createDeviceBodySchema.safeParse({
        name: 'Telefonum',
        platform: 'windows',
      });
      expect(ok.success).toBe(true);
      expect(bad.success).toBe(false);
    });

    it('boş isim reddedilir', () => {
      const result = createDeviceBodySchema.safeParse({ name: '   ' });
      expect(result.success).toBe(false);
    });
  });

  describe('updateDeviceBodySchema', () => {
    it('boş body reddedilir (en az bir alan)', () => {
      const result = updateDeviceBodySchema.safeParse({});
      expect(result.success).toBe(false);
    });

    it('sadece bir alan ile çalışır', () => {
      const result = updateDeviceBodySchema.safeParse({ active: false });
      expect(result.success).toBe(true);
    });
  });
});
