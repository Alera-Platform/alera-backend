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
import { Alarm } from '../src/models/Alarm.model.js';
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
  type TestUser,
  type TestDevice,
} from './helpers/factories.js';
import { ROLES } from '../src/types/auth.js';

/**
 * GÜVENLİK — OWNERSHIP/YETKİ BYPASS TESTLERİ
 *
 * Bu suite "Kullanıcı A başka kullanıcının kaynaklarına erişebiliyor mu"
 * sorusunu sistematik olarak yanıtlar. Bir veri ihlali yolu varsa burası
 * yakalar.
 *
 * Test edilen kaynaklar:
 *  - Devices (cihazlar)
 *  - Sensor readings (sensör verileri)
 *  - Alarms (alarmlar)
 *  - Device status (yorumlanmış durum)
 *
 * Test edilen senaryolar:
 *  - Doğrudan ID ile erişim
 *  - Güncelleme/silme denemesi
 *  - Liste sızıntısı (başkasının kaydı listemde görünür mü?)
 *  - Admin rolü override (admin her şeye erişebilmeli)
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

describe('Ownership Bypass Koruması', () => {
  let alice: TestUser;
  let bob: TestUser;
  let admin: TestUser;
  let aliceDevice: TestDevice;
  let bobDevice: TestDevice;

  beforeEach(async () => {
    alice = await createTestUser({ username: 'alice', email: 'alice@t.co' });
    bob = await createTestUser({ username: 'bob', email: 'bob@t.co' });
    admin = await createTestUser({
      username: 'admin',
      email: 'admin@t.co',
      role: ROLES.ADMIN,
    });
    aliceDevice = await createTestDevice(alice.id, { name: 'Alice Phone' });
    bobDevice = await createTestDevice(bob.id, { name: 'Bob Phone' });
  });

  // ---------- DEVICES ----------
  describe('Devices', () => {
    it("Alice, Bob'un cihazını GET ile getiremez", async () => {
      const res = await authedRequest(app, alice.token).get(
        `/api/devices/${bobDevice.id}`,
      );
      // 403 (forbidden) veya 404 (var yokmuş gibi davran) — ikisi de kabul
      expect([403, 404]).toContain(res.status);
    });

    it("Alice, Bob'un cihazını PATCH ile güncelleyemez", async () => {
      const res = await authedRequest(app, alice.token)
        .patch(`/api/devices/${bobDevice.id}`)
        .send({ name: 'Hacked' });
      expect([403, 404]).toContain(res.status);
    });

    it("Alice, Bob'un cihazını DELETE ile silemez", async () => {
      const res = await authedRequest(app, alice.token).delete(
        `/api/devices/${bobDevice.id}`,
      );
      expect([403, 404]).toContain(res.status);
    });

    it("Alice'in cihaz listesi yalnızca kendi cihazlarını içerir", async () => {
      const res = await authedRequest(app, alice.token).get('/api/devices');
      expect(res.status).toBe(200);
      const devices = res.body.data as Array<{ id: string }>;
      const ids = devices.map((d) => d.id);
      expect(ids).toContain(aliceDevice.id);
      expect(ids).not.toContain(bobDevice.id);
    });

    it("admin Bob'un cihazına erişebilir (role override)", async () => {
      const res = await authedRequest(app, admin.token).get(
        `/api/devices/${bobDevice.id}`,
      );
      expect(res.status).toBe(200);
    });

    it('admin tüm cihazları listede görür', async () => {
      const res = await authedRequest(app, admin.token).get('/api/devices');
      const devices = res.body.data as Array<{ id: string }>;
      const ids = devices.map((d) => d.id);
      expect(ids).toContain(aliceDevice.id);
      expect(ids).toContain(bobDevice.id);
    });
  });

  // ---------- SENSOR READINGS ----------
  describe('Sensor Readings', () => {
    it("Alice, Bob'un cihazına veri yazamaz", async () => {
      const res = await authedRequest(app, alice.token)
        .post('/api/sensor-readings')
        .send({
          deviceId: bobDevice.id,
          sensorType: 'accelerometer',
          data: walkingReadingData(),
        });
      expect([403, 404]).toContain(res.status);
    });

    it("Alice, Bob'un sensör verilerini deviceId filtresiyle çekemez", async () => {
      // Önce Bob veri ekler
      await authedRequest(app, bob.token)
        .post('/api/sensor-readings')
        .send({
          deviceId: bobDevice.id,
          sensorType: 'accelerometer',
          data: walkingReadingData(),
        });

      // Alice, Bob'un cihazı için sorgu yapar
      const res = await authedRequest(app, alice.token).get(
        `/api/sensor-readings?deviceId=${bobDevice.id}`,
      );
      // İdeal: 403 veya boş liste — Bob'un verisi sızmasın
      if (res.status === 200) {
        expect(res.body.data).toEqual([]);
      } else {
        expect([403, 404]).toContain(res.status);
      }
    });
  });

  // ---------- ALARMS ----------
  describe('Alarms', () => {
    let bobAlarmId: string;

    beforeEach(async () => {
      const alarm = await createTestAlarm({
        deviceId: bobDevice.id,
        userId: bob.id,
      });
      bobAlarmId = alarm.id;
    });

    it("Alice, Bob'un alarmını GET ile getiremez", async () => {
      const res = await authedRequest(app, alice.token).get(
        `/api/alarms/${bobAlarmId}`,
      );
      expect([403, 404]).toContain(res.status);
    });

    it("Alice, Bob'un alarmının durumunu değiştiremez", async () => {
      const res = await authedRequest(app, alice.token)
        .patch(`/api/alarms/${bobAlarmId}/status`)
        .send({ status: 'resolved' });
      expect([403, 404]).toContain(res.status);

      // DB tarafı doğrulama — alarm değişmemiş olmalı
      const alarm = await Alarm.findById(bobAlarmId);
      expect(alarm!.status).toBe('open');
    });

    it("Alice, Bob'un alarmını silemez", async () => {
      const res = await authedRequest(app, alice.token).delete(
        `/api/alarms/${bobAlarmId}`,
      );
      expect([403, 404]).toContain(res.status);

      const alarm = await Alarm.findById(bobAlarmId);
      expect(alarm).not.toBeNull();
    });

    it("Alice'in alarm listesi yalnızca kendi alarmlarını içerir", async () => {
      // Alice'in de bir alarmı olsun
      await createTestAlarm({ deviceId: aliceDevice.id, userId: alice.id });

      const res = await authedRequest(app, alice.token).get('/api/alarms');
      const alarms = res.body.data as Array<{ id: string }>;
      const ids = alarms.map((a) => a.id);
      expect(ids).not.toContain(bobAlarmId);
    });
  });

  // ---------- DEVICE STATUS ----------
  describe('Device Status', () => {
    it("Alice, Bob'un cihaz durumunu çekemez", async () => {
      const res = await authedRequest(app, alice.token).get(
        `/api/devices/${bobDevice.id}/status`,
      );
      expect([403, 404]).toContain(res.status);
    });

    it("Alice'in fleet status yalnızca kendi cihazlarını içerir", async () => {
      const res = await authedRequest(app, alice.token).get(
        '/api/devices/status/fleet',
      );
      expect(res.status).toBe(200);
      const fleet = res.body.data as Array<{ deviceId: string }>;
      const ids = fleet.map((d) => d.deviceId);
      expect(ids).toContain(aliceDevice.id);
      expect(ids).not.toContain(bobDevice.id);
    });
  });

  // ---------- AUTHENTICATION EDGE CASES ----------
  describe('Authentication Edge Cases', () => {
    it('token olmadan tüm korumalı endpoint 401 döner', async () => {
      const endpoints = [
        ['get', '/api/devices'],
        ['get', `/api/devices/${aliceDevice.id}`],
        ['post', '/api/sensor-readings'],
        ['get', '/api/alarms'],
        ['get', '/api/devices/status/fleet'],
      ];

      for (const [method, path] of endpoints) {
        const res = await (
          request(app) as unknown as Record<
            string,
            (p: string) => request.Test
          >
        )[method as string]!(path as string);
        expect(res.status).toBe(401);
      }
    });

    it('geçersiz token formatı 401 döner', async () => {
      const res = await request(app)
        .get('/api/devices')
        .set('Authorization', 'NotBearer xyz');
      expect(res.status).toBe(401);
    });

    it('bozuk JWT 401 döner', async () => {
      const res = await request(app)
        .get('/api/devices')
        .set('Authorization', 'Bearer not.a.valid.jwt');
      expect(res.status).toBe(401);
    });

    it('eski/süresi dolmuş token 401 döner', async () => {
      // jwt.sign ile süresi geçmiş token üret
      const jwt = await import('jsonwebtoken');
      const expired = jwt.default.sign(
        { sub: alice.id, role: alice.role },
        process.env.JWT_SECRET!,
        { expiresIn: -10 }, // -10 saniye = zaten süresi dolmuş
      );
      const res = await request(app)
        .get('/api/devices')
        .set('Authorization', `Bearer ${expired}`);
      expect(res.status).toBe(401);
    });
  });
});
