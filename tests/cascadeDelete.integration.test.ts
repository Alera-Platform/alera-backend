import {
  describe,
  it,
  expect,
  beforeAll,
  afterAll,
  beforeEach,
} from '@jest/globals';
import type { Express } from 'express';
import { createApp } from '../src/app.js';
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
  createTestAlarm,
  authedRequest,
  walkingReadingData,
  resetCounters,
} from './helpers/factories.js';

/**
 * CASCADE DELETE TESTLERİ
 *
 * Bir cihaz silindiğinde:
 *  - Ona ait alarmlar silinmeli
 *  - Ona ait sensör okumaları silinmeli
 *  - BAŞKA cihazların verileri ETKİLENMEMELİ (over-delete koruması)
 *
 * Bu, B6 düzeltmesinin doğrulanmasıdır.
 */

let app: Express;

beforeAll(async () => {
  await setupTestDatabase();
  app = createApp();
});

afterAll(async () => {
  await teardownTestDatabase();
});

beforeEach(async () => {
  await clearTestDatabase();
  resetCounters();
});

describe('Device Cascade Delete', () => {
  it('cihaz silinince ona ait alarmlar da silinir', async () => {
    const user = await createTestUser();
    const device = await createTestDevice(user.id);

    // 3 alarm oluştur
    await createTestAlarm({ deviceId: device.id, userId: user.id });
    await createTestAlarm({
      deviceId: device.id,
      userId: user.id,
      type: 'inactivity',
    });
    await createTestAlarm({
      deviceId: device.id,
      userId: user.id,
      severity: 'critical',
    });

    expect(await Alarm.countDocuments({ deviceId: device.id })).toBe(3);

    // Cihazı sil
    const res = await authedRequest(app, user.token).delete(
      `/api/devices/${device.id}`,
    );
    expect(res.status).toBe(204);

    // Alarmlar gitti mi?
    const remaining = await Alarm.countDocuments({ deviceId: device.id });
    expect(remaining).toBe(0);
  });

  it('cihaz silinince ona ait sensör okumaları da silinir', async () => {
    const user = await createTestUser();
    const device = await createTestDevice(user.id);

    // Sensör verisi ekle
    await authedRequest(app, user.token)
      .post('/api/sensor-readings')
      .send({
        deviceId: device.id,
        readings: [
          {
            sensorType: 'accelerometer',
            timestamp: new Date().toISOString(),
            data: walkingReadingData(),
          },
          {
            sensorType: 'gyroscope',
            timestamp: new Date().toISOString(),
            data: { x: 0, y: 0, z: 0 },
          },
        ],
      });

    expect(
      await SensorReading.countDocuments({ 'meta.deviceId': device.id }),
    ).toBeGreaterThan(0);

    await authedRequest(app, user.token).delete(`/api/devices/${device.id}`);

    const remaining = await SensorReading.countDocuments({
      'meta.deviceId': device.id,
    });
    expect(remaining).toBe(0);
  });

  it('BAŞKA cihazların verisi etkilenmez (over-delete koruması)', async () => {
    const user = await createTestUser();
    const deviceA = await createTestDevice(user.id, { name: 'A' });
    const deviceB = await createTestDevice(user.id, { name: 'B' });

    // Her cihaza alarm ve veri
    await createTestAlarm({ deviceId: deviceA.id, userId: user.id });
    await createTestAlarm({ deviceId: deviceB.id, userId: user.id });

    await authedRequest(app, user.token)
      .post('/api/sensor-readings')
      .send({
        deviceId: deviceA.id,
        sensorType: 'accelerometer',
        data: walkingReadingData(),
      });
    await authedRequest(app, user.token)
      .post('/api/sensor-readings')
      .send({
        deviceId: deviceB.id,
        sensorType: 'accelerometer',
        data: walkingReadingData(),
      });

    // Yalnızca A'yı sil
    await authedRequest(app, user.token).delete(`/api/devices/${deviceA.id}`);

    // B'nin alarm ve verisi DURMALI
    expect(await Alarm.countDocuments({ deviceId: deviceB.id })).toBe(1);
    expect(
      await SensorReading.countDocuments({ 'meta.deviceId': deviceB.id }),
    ).toBe(1);
    // A'nın hiçbir izi kalmamalı
    expect(await Alarm.countDocuments({ deviceId: deviceA.id })).toBe(0);
    expect(
      await SensorReading.countDocuments({ 'meta.deviceId': deviceA.id }),
    ).toBe(0);
  });

  it('alarmsız cihaz silinebilir (sıfır cascade hata vermez)', async () => {
    const user = await createTestUser();
    const device = await createTestDevice(user.id);

    const res = await authedRequest(app, user.token).delete(
      `/api/devices/${device.id}`,
    );
    expect(res.status).toBe(204);
  });
});
