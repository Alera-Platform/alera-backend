import mongoose from 'mongoose';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import request from 'supertest';
import type { Express } from 'express';
import { User } from '../../src/models/User.model.js';
import { Device } from '../../src/models/Device.model.js';
import { Alarm } from '../../src/models/Alarm.model.js';
import { ALARM_STATUSES } from '../../src/types/alarm.js';
import { ROLES, type Role } from '../../src/types/auth.js';

/**
 * Test Data Factory'leri
 *
 * Tüm integration testlerin paylaştığı fixture'lar.
 * Amaç: testler "düşme verisi geldiğinde alarm üretildi mi" gibi gerçek
 * soruları test etsin — kullanıcı/cihaz kurulumuyla uğraşmasın.
 */

let userCounter = 0;
let deviceCounter = 0;

export interface TestUser {
  id: string;
  username: string;
  email: string;
  password: string;
  role: Role;
  token: string;
}

export interface TestDevice {
  id: string;
  ownerId: string;
  name: string;
}

/**
 * Bir test kullanıcısı oluştur (DB'ye yazılır, JWT token döndürür).
 */
export async function createTestUser(
  overrides: Partial<{
    role: Role;
    username: string;
    email: string;
    password: string;
  }> = {},
): Promise<TestUser> {
  userCounter++;
  const username = overrides.username ?? `user${userCounter}`;
  const email = overrides.email ?? `user${userCounter}@test.local`;
  const password = overrides.password ?? 'Test1Password';
  const role = overrides.role ?? ROLES.USER;

  const passwordHash = await bcrypt.hash(password, 4);
  const user = await User.create({
    username,
    email,
    passwordHash,
    role,
  });

  const token = jwt.sign(
    { sub: user._id.toString(), role: user.role },
    process.env.JWT_SECRET!,
    { expiresIn: '1h' },
  );

  return {
    id: user._id.toString(),
    username,
    email,
    password,
    role,
    token,
  };
}

/**
 * Bir test cihazı oluştur.
 */
export async function createTestDevice(
  ownerId: string,
  overrides: Partial<{
    name: string;
    platform: string;
    active: boolean;
  }> = {},
): Promise<TestDevice> {
  deviceCounter++;
  const device = await Device.create({
    ownerId: new mongoose.Types.ObjectId(ownerId),
    name: overrides.name ?? `Test Device ${deviceCounter}`,
    platform: overrides.platform ?? 'android',
    active: overrides.active ?? true,
  });

  return {
    id: device._id.toString(),
    ownerId,
    name: device.name,
  };
}

/**
 * Önceden var olan bir alarm oluştur (DB'ye doğrudan).
 * Cooldown testlerinde "geçmiş alarm varmış gibi" senaryolar için.
 */
export async function createTestAlarm(params: {
  deviceId: string;
  userId: string;
  type?: 'fall' | 'inactivity' | 'anomaly';
  severity?: 'low' | 'medium' | 'high' | 'critical';
  triggeredAt?: Date;
}): Promise<{ id: string }> {
  const alarm = await Alarm.create({
    type: params.type ?? 'fall',
    severity: params.severity ?? 'high',
    status: ALARM_STATUSES.OPEN,
    deviceId: new mongoose.Types.ObjectId(params.deviceId),
    userId: new mongoose.Types.ObjectId(params.userId),
    triggeredAt: params.triggeredAt ?? new Date(),
    description: 'Test alarm',
  });
  return { id: alarm._id.toString() };
}

/**
 * Bir HTTP isteğine Bearer token ekleyen Supertest wrapper'ı.
 */
export function authedRequest(
  app: Express,
  token: string,
): {
  get: (path: string) => request.Test;
  post: (path: string) => request.Test;
  patch: (path: string) => request.Test;
  delete: (path: string) => request.Test;
} {
  return {
    get: (p) => request(app).get(p).set('Authorization', `Bearer ${token}`),
    post: (p) => request(app).post(p).set('Authorization', `Bearer ${token}`),
    patch: (p) => request(app).patch(p).set('Authorization', `Bearer ${token}`),
    delete: (p) =>
      request(app).delete(p).set('Authorization', `Bearer ${token}`),
  };
}

/**
 * Düşme darbesi seviyesinde TEK ivmeölçer okuması.
 * x=5, y=10, z=28 → magnitude ≈ 30.04 m/s² (FALL_THRESHOLD=25 üzeri).
 *
 * NOT: Tek başına bu okuma artık alarm üretmez — yeni çok-fazlı mantık
 * doğrulayıcı kanıt (serbest düşüş veya darbe+hareket) ister. Gerçek
 * düşme simülasyonu için fallSequence() kullanın.
 */
export function fallReadingData(): { x: number; y: number; z: number } {
  return { x: 5, y: 10, z: 28 };
}

/**
 * Şiddetli düşme (kritik) seviyesinde TEK ivmeölçer okuması.
 * magnitude ≈ 50 m/s² (CRITICAL=40 üzeri).
 */
export function criticalFallReadingData(): {
  x: number;
  y: number;
  z: number;
} {
  return { x: 20, y: 30, z: 30 };
}

/**
 * GERÇEK DÜŞME İMZASI — çok fazlı okuma dizisi (batch).
 *
 * Yeni fall-detector serbest düşüş + darbe imzası arar. Bu fixture gerçek
 * bir düşmeyi simüle eder:
 *   1. Normal hareket (öncesi)
 *   2. SERBEST DÜŞÜŞ: |a| ~0'a yaklaşır (ağırlıksızlık)
 *   3. DARBE: yüksek tepe
 *
 * @param impactData darbe okumasının ham verisi (varsayılan: orta darbe)
 */
export function fallSequence(
  impactData: { x: number; y: number; z: number } = { x: 5, y: 10, z: 28 },
  startTime: Date = new Date(Date.now() - 2000),
): Array<{
  sensorType: 'accelerometer';
  timestamp: string;
  data: { x: number; y: number; z: number };
}> {
  const t = startTime.getTime();
  const mk = (
    offsetMs: number,
    data: { x: number; y: number; z: number },
  ) => ({
    sensorType: 'accelerometer' as const,
    timestamp: new Date(t + offsetMs).toISOString(),
    data,
  });

  return [
    mk(0, { x: 2, y: 3, z: 11 }), // normal hareket
    mk(100, { x: 3, y: 2, z: 10 }), // hareket
    mk(200, { x: 0.5, y: 0.4, z: 1.2 }), // SERBEST DÜŞÜŞ (|a| ≈ 1.35)
    mk(300, { x: 0.3, y: 0.5, z: 1.0 }), // serbest düşüş devam
    mk(400, impactData), // DARBE
  ];
}

/**
 * Şiddetli (kritik) düşme dizisi — serbest düşüş + kritik darbe.
 */
export function criticalFallSequence(
  startTime: Date = new Date(Date.now() - 2000),
): Array<{
  sensorType: 'accelerometer';
  timestamp: string;
  data: { x: number; y: number; z: number };
}> {
  return fallSequence({ x: 20, y: 30, z: 30 }, startTime); // mag ≈ 47
}

/**
 * Normal yürüme seviyesinde ivmeölçer verisi (alarm tetiklenmemeli).
 * magnitude ≈ 12 m/s²
 */
export function walkingReadingData(): { x: number; y: number; z: number } {
  return { x: 2, y: 3, z: 11 };
}

/**
 * Durağan cihaz verisi (sadece yerçekimi).
 * magnitude ≈ 9.81 m/s²
 */
export function stillReadingData(): { x: number; y: number; z: number } {
  return { x: 0, y: 0, z: 9.81 };
}

/**
 * Birden fazla durağan okumayı kronolojik sırayla üret —
 * hareketsizlik (inactivity) testleri için.
 *
 * NOT: Yeni inactivity mantığı ZAMAN penceresi (MIN_WINDOW_MS=30sn) VE
 * minimum örnek yoğunluğu (~150 okuma) ister. Varsayılan aralık 200ms
 * (~5Hz) seçildi: 200 okuma → 40 saniye span, hem zaman hem yoğunluk
 * koşulunu karşılar. Düşük varyans (durağan cihaz) simüle edilir.
 */
export function stillReadingsBatch(
  count: number,
  startTime: Date = new Date(Date.now() - 45_000),
  intervalMs = 200,
): Array<{
  sensorType: 'accelerometer';
  timestamp: string;
  data: { x: number; y: number; z: number };
}> {
  const readings = [];
  for (let i = 0; i < count; i++) {
    readings.push({
      sensorType: 'accelerometer' as const,
      timestamp: new Date(startTime.getTime() + i * intervalMs).toISOString(),
      data: {
        x: Math.random() * 0.01, // çok küçük varyans
        y: Math.random() * 0.01,
        z: 9.81 + Math.random() * 0.01,
      },
    });
  }
  return readings;
}

/**
 * Counter'ları sıfırla — beforeEach içinde kullan.
 */
export function resetCounters(): void {
  userCounter = 0;
  deviceCounter = 0;
}
