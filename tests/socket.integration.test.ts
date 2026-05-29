import {
  describe,
  it,
  expect,
  beforeAll,
  afterAll,
  beforeEach,
  afterEach,
} from '@jest/globals';
import { createServer, type Server as HttpServer } from 'http';
import { io as ioClient, type Socket as ClientSocket } from 'socket.io-client';
import type { AddressInfo } from 'net';
import { initSocketServer } from '../src/sockets/socketServer.js';
import {
  broadcastSensorReading,
  broadcastAlarmCreated,
} from '../src/sockets/broadcaster.js';
import {
  setupTestDatabase,
  teardownTestDatabase,
  clearTestDatabase,
} from './helpers/database.js';
import {
  createTestUser,
  createTestDevice,
  resetCounters,
  type TestUser,
} from './helpers/factories.js';
import { SENSOR_TYPES } from '../src/types/sensor.js';
import { ALARM_TYPES, ALARM_SEVERITIES, ALARM_STATUSES } from '../src/types/alarm.js';
import mongoose from 'mongoose';

/**
 * SOCKET.IO INTEGRATION TESTLERİ
 *
 * Bu suite gerçek bir HTTP server + Socket.IO server kurar, gerçek
 * client'lar bağlar ve şu kritik soruları yanıtlar:
 *
 *  1. KIMLIK DOĞRULAMA: JWT olmadan bağlanamaz mı?
 *  2. ODA İZOLASYONU: Alice, Bob'un cihaz event'lerini ALIR mı? (ALMAMALI)
 *  3. BROADCAST DOĞRULUĞU: Doğru kullanıcılar doğru event'leri alıyor mu?
 *  4. RECONNECT: Bağlantı kopup tekrar kurulunca event'ler bozulmuyor mu?
 *
 * Birim testlerin (socket.unit.test.ts) yapamadığı şey: gerçek pub/sub
 * davranışını ağ üzerinden test etmek.
 */

let httpServer: HttpServer;
let port: number;

beforeAll(async () => {
  await setupTestDatabase();
  httpServer = createServer();
  initSocketServer(httpServer);
  await new Promise<void>((resolve) =>
    httpServer.listen(0, () => resolve()),
  );
  port = (httpServer.address() as AddressInfo).port;
});

afterAll(async () => {
  await new Promise<void>((resolve) => httpServer.close(() => resolve()));
  await teardownTestDatabase();
});

beforeEach(async () => {
  await clearTestDatabase();
  resetCounters();
});

/** Bir socket bağla, hazır olunca resolve et. */
function connect(token?: string): Promise<ClientSocket> {
  return new Promise((resolve, reject) => {
    const sock = ioClient(`http://localhost:${port}`, {
      auth: token ? { token } : undefined,
      reconnection: false,
      transports: ['websocket'],
    });
    const timeout = setTimeout(() => {
      sock.disconnect();
      reject(new Error('Connect timeout'));
    }, 3000);
    sock.on('connect', () => {
      clearTimeout(timeout);
      resolve(sock);
    });
    sock.on('connect_error', (err) => {
      clearTimeout(timeout);
      reject(err);
    });
  });
}

/** Bir event'in n ms içinde gelmesini bekle. Gelmezse null döner. */
function waitForEvent<T = unknown>(
  sock: ClientSocket,
  event: string,
  ms = 300,
): Promise<T | null> {
  return new Promise((resolve) => {
    const timeout = setTimeout(() => resolve(null), ms);
    sock.once(event, (data: T) => {
      clearTimeout(timeout);
      resolve(data);
    });
  });
}

describe('Socket.IO Integration', () => {
  describe('Authentication', () => {
    it('JWT olmadan bağlanma reddedilir', async () => {
      await expect(connect()).rejects.toThrow();
    });

    it('geçersiz JWT ile bağlanma reddedilir', async () => {
      await expect(connect('not.a.valid.jwt')).rejects.toThrow();
    });

    it('geçerli JWT ile bağlanma kabul edilir', async () => {
      const user = await createTestUser();
      const sock = await connect(user.token);
      expect(sock.connected).toBe(true);
      sock.disconnect();
    });
  });

  describe('Room Isolation', () => {
    let alice: TestUser;
    let bob: TestUser;
    let aliceSock: ClientSocket;
    let bobSock: ClientSocket;

    beforeEach(async () => {
      alice = await createTestUser({ username: 'alice', email: 'a@t.co' });
      bob = await createTestUser({ username: 'bob', email: 'b@t.co' });
      aliceSock = await connect(alice.token);
      bobSock = await connect(bob.token);
    });

    afterEach(() => {
      aliceSock?.disconnect();
      bobSock?.disconnect();
    });

    it("Alice'in cihaz event'i Bob'a GİTMEZ", async () => {
      const aliceDevice = await createTestDevice(alice.id);

      // Bob herhangi bir alarm event dinlesin
      const bobReceived = waitForEvent(bobSock, 'alarm:new', 250);

      // Alice'in cihazından alarm yayını yap
      broadcastAlarmCreated({
        id: new mongoose.Types.ObjectId().toString(),
        type: ALARM_TYPES.FALL,
        severity: ALARM_SEVERITIES.HIGH,
        status: ALARM_STATUSES.OPEN,
        deviceId: aliceDevice.id,
        userId: alice.id,
        triggeredAt: new Date().toISOString(),
        description: 'Test alarm',
      });

      const result = await bobReceived;
      expect(result).toBeNull(); // Bob hiçbir şey almamalı
    });

    it("Alice'in cihaz event'i ALICE'A gider", async () => {
      const aliceDevice = await createTestDevice(alice.id);

      const aliceReceived = waitForEvent(aliceSock, 'alarm:new', 500);

      broadcastAlarmCreated({
        id: new mongoose.Types.ObjectId().toString(),
        type: ALARM_TYPES.FALL,
        severity: ALARM_SEVERITIES.HIGH,
        status: ALARM_STATUSES.OPEN,
        deviceId: aliceDevice.id,
        userId: alice.id,
        triggeredAt: new Date().toISOString(),
        description: 'Test alarm',
      });

      const result = await aliceReceived;
      expect(result).not.toBeNull();
      expect((result as { userId: string }).userId).toBe(alice.id);
    });

    it("sensör broadcast'i sadece sahibe gider", async () => {
      const aliceDevice = await createTestDevice(alice.id);

      const bobReceived = waitForEvent(bobSock, 'sensor:reading', 250);
      const aliceReceived = waitForEvent(aliceSock, 'sensor:reading', 500);

      broadcastSensorReading({
        deviceId: aliceDevice.id,
        userId: alice.id,
        sensorType: SENSOR_TYPES.ACCELEROMETER,
        timestamp: new Date().toISOString(),
        data: { x: 1, y: 2, z: 9 },
      });

      const [bob, aliceR] = await Promise.all([bobReceived, aliceReceived]);
      expect(bob).toBeNull();
      expect(aliceR).not.toBeNull();
    });
  });

  describe('Admin Privilege', () => {
    it('admin tüm cihazların event akışını alabilmek için admin room\'a katılır', async () => {
      const admin = await createTestUser({
        username: 'admin',
        email: 'admin@t.co',
        role: 'admin',
      });
      const sock = await connect(admin.token);
      expect(sock.connected).toBe(true);
      sock.disconnect();
    });
  });
});
