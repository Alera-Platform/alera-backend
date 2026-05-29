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
import { createApp } from '../src/app.js';
import { initializeAnalysisPipeline } from '../src/events/analysisEventBus.js';
import { Alarm } from '../src/models/Alarm.model.js';
import { SensorReading } from '../src/models/SensorReading.model.js';
import {
  setupTestDatabase,
  teardownTestDatabase,
  clearTestDatabase,
} from './helpers/database.js';
import {
  createTestUser,
  createTestDevice,
  authedRequest,
  fallReadingData,
  criticalFallReadingData,
  walkingReadingData,
  stillReadingsBatch,
  resetCounters,
  type TestUser,
  type TestDevice,
} from './helpers/factories.js';

/**
 * UÇTAN UCA PIPELINE TESTİ
 *
 * En kritik akış: POST /sensor-readings → analiz → alarm → DB.
 *
 * Bu suite, projenin ANA AMACINA hizmet eden akışın gerçekten çalıştığını
 * doğrular: "Mobil bir düşme verisi gönderdiğinde, sistem bir alarm
 * üretiyor ve DB'ye yazıyor mu?"
 *
 * NOT: Analiz pipeline'ı asenkron (EventEmitter). createAlarm Promise'ı
 * test içinde beklenmeli — bunun için kısa bir bekleme yardımcısı kullanırız.
 */

let app: Express;

/** Asenkron pipeline'ın bitmesini bekle (event listener'lar). */
async function waitForPipeline(ms = 200): Promise<void> {
  await new Promise((resolve) => setTimeout(resolve, ms));
}

beforeAll(async () => {
  await setupTestDatabase();
  initializeAnalysisPipeline();
  app = createApp();
});

afterAll(async () => {
  await teardownTestDatabase();
});

beforeEach(async () => {
  await clearTestDatabase();
  resetCounters();
});

describe('Sensor Pipeline Integration', () => {
  let user: TestUser;
  let device: TestDevice;

  beforeEach(async () => {
    user = await createTestUser();
    device = await createTestDevice(user.id);
  });

  describe('Happy Path — Veri Akışı', () => {
    it('normal yürüme verisi alarm tetiklemez', async () => {
      const res = await authedRequest(app, user.token)
        .post('/api/sensor-readings')
        .send({
          deviceId: device.id,
          sensorType: 'accelerometer',
          data: walkingReadingData(),
        });

      expect(res.status).toBe(201);
      expect(res.body.success).toBe(true);
      expect(res.body.data.insertedCount).toBe(1);

      await waitForPipeline();

      const alarmCount = await Alarm.countDocuments({ deviceId: device.id });
      expect(alarmCount).toBe(0);

      const readingCount = await SensorReading.countDocuments({
        'meta.deviceId': device.id,
      });
      expect(readingCount).toBe(1);
    });

    it('düşme darbesi HIGH severity alarm üretir', async () => {
      await authedRequest(app, user.token)
        .post('/api/sensor-readings')
        .send({
          deviceId: device.id,
          sensorType: 'accelerometer',
          data: fallReadingData(),
        });

      await waitForPipeline();

      const alarms = await Alarm.find({ deviceId: device.id });
      expect(alarms).toHaveLength(1);
      expect(alarms[0]!.type).toBe('fall');
      expect(alarms[0]!.severity).toBe('high');
      expect(alarms[0]!.status).toBe('open');
      expect(alarms[0]!.description).toMatch(/düşme/i);
    });

    it('şiddetli darbe CRITICAL severity alarm üretir', async () => {
      await authedRequest(app, user.token)
        .post('/api/sensor-readings')
        .send({
          deviceId: device.id,
          sensorType: 'accelerometer',
          data: criticalFallReadingData(),
        });

      await waitForPipeline();

      const alarm = await Alarm.findOne({ deviceId: device.id });
      expect(alarm).not.toBeNull();
      expect(alarm!.severity).toBe('critical');
      expect(alarm!.description).toMatch(/şiddetli/i);
    });

    it('alarm metadata düşme bilgisini içerir (magnitude, gForce)', async () => {
      await authedRequest(app, user.token)
        .post('/api/sensor-readings')
        .send({
          deviceId: device.id,
          sensorType: 'accelerometer',
          data: fallReadingData(),
        });

      await waitForPipeline();

      const alarm = await Alarm.findOne({ deviceId: device.id });
      const meta = alarm!.metadata as Record<string, unknown>;
      expect(meta.algorithm).toBe('fall-detector');
      expect(typeof meta.magnitude).toBe('number');
      expect(typeof meta.gForce).toBe('number');
      expect(meta.magnitude as number).toBeGreaterThan(25);
    });
  });

  describe('Cooldown Davranışı (B2)', () => {
    it('aynı cihaz için ardışık düşme okumaları TEK alarm üretir', async () => {
      // 3 ayrı POST — her biri ayrı düşme okuması
      for (let i = 0; i < 3; i++) {
        await authedRequest(app, user.token)
          .post('/api/sensor-readings')
          .send({
            deviceId: device.id,
            sensorType: 'accelerometer',
            data: fallReadingData(),
          });
        await waitForPipeline();
      }

      const alarms = await Alarm.find({ deviceId: device.id });
      // Cooldown nedeniyle yalnızca İLK okuma alarm üretir, sonraki ikisi bastırılır
      expect(alarms.length).toBe(1);
    });

    it('batch içindeki birden fazla düşme okuması TEK alarm üretir', async () => {
      // Tek batch içinde 5 ardışık yüksek-ivme okuması
      const readings = Array.from({ length: 5 }, (_, i) => ({
        sensorType: 'accelerometer' as const,
        timestamp: new Date(Date.now() + i * 200).toISOString(),
        data: fallReadingData(),
      }));

      await authedRequest(app, user.token)
        .post('/api/sensor-readings')
        .send({ deviceId: device.id, readings });

      await waitForPipeline();

      const alarms = await Alarm.find({ deviceId: device.id });
      // Batch dedup + cooldown → tek alarm (5 değil)
      expect(alarms.length).toBe(1);
    });

    it('farklı cihazlar bağımsız cooldown yaşar', async () => {
      const device2 = await createTestDevice(user.id, { name: 'D2' });

      await authedRequest(app, user.token)
        .post('/api/sensor-readings')
        .send({
          deviceId: device.id,
          sensorType: 'accelerometer',
          data: fallReadingData(),
        });
      await authedRequest(app, user.token)
        .post('/api/sensor-readings')
        .send({
          deviceId: device2.id,
          sensorType: 'accelerometer',
          data: fallReadingData(),
        });
      await waitForPipeline();

      const alarmsD1 = await Alarm.countDocuments({ deviceId: device.id });
      const alarmsD2 = await Alarm.countDocuments({ deviceId: device2.id });
      expect(alarmsD1).toBe(1);
      expect(alarmsD2).toBe(1);
    });
  });

  describe('Hareketsizlik Tespiti', () => {
    it('30+ saniye boyunca durağan veri inactivity alarmı üretir', async () => {
      // 31 okuma, 31+ saniye yayılı, çok düşük varyans
      const readings = stillReadingsBatch(31);

      await authedRequest(app, user.token)
        .post('/api/sensor-readings')
        .send({ deviceId: device.id, readings });

      await waitForPipeline(400); // Inactivity DB sorgusu zaman alabilir

      const alarms = await Alarm.find({ deviceId: device.id });
      const inactivityAlarms = alarms.filter((a) => a.type === 'inactivity');
      expect(inactivityAlarms.length).toBeGreaterThanOrEqual(1);
      expect(inactivityAlarms[0]!.severity).toBe('medium');
    });

    it('kısa süreli durağan veri (5 okuma) alarm üretmez', async () => {
      const readings = stillReadingsBatch(5);

      await authedRequest(app, user.token)
        .post('/api/sensor-readings')
        .send({ deviceId: device.id, readings });

      await waitForPipeline();

      const inactivityAlarms = await Alarm.countDocuments({
        deviceId: device.id,
        type: 'inactivity',
      });
      expect(inactivityAlarms).toBe(0);
    });
  });

  describe('Veri Bütünlüğü', () => {
    it('cihazın lastSeenAt sensör verisi ile güncellenir', async () => {
      const { Device } = await import('../src/models/Device.model.js');

      await authedRequest(app, user.token)
        .post('/api/sensor-readings')
        .send({
          deviceId: device.id,
          sensorType: 'accelerometer',
          data: walkingReadingData(),
        });

      const updated = await Device.findById(device.id);
      expect(updated!.lastSeenAt).not.toBeUndefined();
      const ageMs = Date.now() - updated!.lastSeenAt!.getTime();
      expect(ageMs).toBeLessThan(5000);
    });

    it('pasif cihaza veri kabul edilmez', async () => {
      const passiveDevice = await createTestDevice(user.id, {
        active: false,
      });

      const res = await authedRequest(app, user.token)
        .post('/api/sensor-readings')
        .send({
          deviceId: passiveDevice.id,
          sensorType: 'accelerometer',
          data: walkingReadingData(),
        });

      expect(res.status).toBe(400);
    });

    it('var olmayan cihaza veri 404 döner', async () => {
      const res = await authedRequest(app, user.token)
        .post('/api/sensor-readings')
        .send({
          deviceId: '507f1f77bcf86cd799439099',
          sensorType: 'accelerometer',
          data: walkingReadingData(),
        });

      expect(res.status).toBe(404);
    });
  });
});
