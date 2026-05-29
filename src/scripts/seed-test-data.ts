/**
 * Seed Test Data Script
 *
 * Bir kullanıcı + cihaz oluşturur ve sahte sensör verisi yazar:
 *  - 50 normal okuma (durağan cihaz, ~9.81 m/s², küçük gürültü)
 *  - 1 düşme okuması (yüksek ivme) — alarm tetiklemeli
 *  - 30 düşük varyanslı okuma (hareketsizlik) — alarm tetiklemeli
 *
 * Kullanım:
 *   TEST_USER_EMAIL=test@btu.edu.tr \
 *   TEST_USER_PASSWORD=Test1Pass \
 *   npm run seed:test-data
 */

import bcrypt from 'bcryptjs';
import mongoose from 'mongoose';
import { connectDatabase, disconnectDatabase } from '../config/database.js';
import { User } from '../models/User.model.js';
import { Device } from '../models/Device.model.js';
import { SensorReading } from '../models/SensorReading.model.js';
import { Alarm } from '../models/Alarm.model.js';
import { env } from '../config/env.js';
import { logger } from '../utils/logger.js';
import { ROLES } from '../types/auth.js';
import { SENSOR_TYPES } from '../types/sensor.js';
import {
  ALARM_TYPES,
  ALARM_SEVERITIES,
  ALARM_STATUSES,
} from '../types/alarm.js';

async function seed(): Promise<void> {
  const email = process.env.TEST_USER_EMAIL ?? 'test@btu.edu.tr';
  const username = process.env.TEST_USER_USERNAME ?? 'testuser';
  const password = process.env.TEST_USER_PASSWORD ?? 'Test1Pass';

  await connectDatabase();

  try {
    // 1) Test kullanıcısı oluştur (yoksa)
    let user = await User.findOne({ email: email.toLowerCase() });
    if (!user) {
      const passwordHash = await bcrypt.hash(password, env.BCRYPT_ROUNDS);
      user = await User.create({
        username,
        email: email.toLowerCase(),
        passwordHash,
        role: ROLES.USER,
      });
      logger.info({ email }, 'Test user created');
    }

    // 2) Test cihazı oluştur (yoksa)
    let device = await Device.findOne({
      ownerId: user._id,
      name: 'Test Telefonu',
    });
    if (!device) {
      device = await Device.create({
        ownerId: user._id,
        name: 'Test Telefonu',
        platform: 'android',
        deviceModel: 'Pixel Test',
        active: true,
      });
      logger.info({ deviceId: device._id.toString() }, 'Test device created');
    }

    // 3) Sahte veri üret
    const now = Date.now();
    const docs: Array<{
      timestamp: Date;
      meta: {
        deviceId: mongoose.Types.ObjectId;
        userId: mongoose.Types.ObjectId;
        sensorType: 'accelerometer';
      };
      data: { x: number; y: number; z: number };
    }> = [];

    // 50 normal okuma — son 5 dakika içinde, 6 saniyede bir
    for (let i = 0; i < 50; i++) {
      docs.push({
        timestamp: new Date(now - (50 - i) * 6_000),
        meta: {
          deviceId: device._id,
          userId: user._id,
          sensorType: SENSOR_TYPES.ACCELEROMETER,
        },
        data: {
          x: (Math.random() - 0.5) * 0.5,
          y: (Math.random() - 0.5) * 0.5,
          z: 9.81 + (Math.random() - 0.5) * 0.5,
        },
      });
    }

    // 1 düşme okuması (>25 m/s² magnitude)
    docs.push({
      timestamp: new Date(now - 30_000),
      meta: {
        deviceId: device._id,
        userId: user._id,
        sensorType: SENSOR_TYPES.ACCELEROMETER,
      },
      data: { x: 5, y: 10, z: 28 }, // magnitude ≈ 30.15 m/s² → FALL
    });

    // 30 hareketsizlik okuması — son 30 saniyede yoğun şekilde, varyans çok düşük
    // (Bu, mevcut 50 normal okumadan farklı olarak peş peşe gelir)
    const inactivityBase = now - 60_000;
    for (let i = 0; i < 30; i++) {
      docs.push({
        timestamp: new Date(inactivityBase + i * 1_000),
        meta: {
          deviceId: device._id,
          userId: user._id,
          sensorType: SENSOR_TYPES.ACCELEROMETER,
        },
        data: {
          x: 0.01,
          y: 0.01,
          z: 9.81 + (Math.random() - 0.5) * 0.02, // çok küçük gürültü
        },
      });
    }

    await SensorReading.insertMany(docs, { ordered: false });
    logger.info(
      { count: docs.length, deviceId: device._id.toString() },
      'Test sensor readings inserted',
    );

    // 4) Test alarmları üret (idempotent — varsa atla)
    //
    // Seed sensör verilerini DOĞRUDAN insertMany ile yazar (pipeline'ı atlar)
    // bu yüzden gerçek analiz tetiklenmez. UI/E2E testlerinin farklı
    // alarm durumlarını görmesi için alarmları da burada üretiyoruz.
    //
    // Üç farklı durumda 3 alarm: open + acknowledged + resolved
    // Bu, AlarmsPage'in filter ve aksiyon akışlarının test edilmesini sağlar.
    const existingAlarms = await Alarm.countDocuments({
      deviceId: device._id,
    });
    if (existingAlarms === 0) {
      await Alarm.create([
        {
          type: ALARM_TYPES.FALL,
          severity: ALARM_SEVERITIES.HIGH,
          status: ALARM_STATUSES.OPEN,
          deviceId: device._id,
          userId: user._id,
          triggeredAt: new Date(now - 2 * 60_000), // 2 dk önce
          description:
            'Düşme şüphesi: ivme büyüklüğü 30.2 m/s² (eşik: 25 m/s²)',
          metadata: { algorithm: 'fall-detector', magnitude: 30.2, gForce: 3.08 },
        },
        {
          type: ALARM_TYPES.INACTIVITY,
          severity: ALARM_SEVERITIES.MEDIUM,
          status: ALARM_STATUSES.ACKNOWLEDGED,
          deviceId: device._id,
          userId: user._id,
          triggeredAt: new Date(now - 10 * 60_000), // 10 dk önce
          acknowledgedAt: new Date(now - 8 * 60_000),
          description: 'Hareketsizlik: 45 sn boyunca hareket algılanmadı',
          metadata: { algorithm: 'inactivity-detector', durationSec: 45 },
        },
        {
          type: ALARM_TYPES.FALL,
          severity: ALARM_SEVERITIES.CRITICAL,
          status: ALARM_STATUSES.RESOLVED,
          deviceId: device._id,
          userId: user._id,
          triggeredAt: new Date(now - 30 * 60_000), // 30 dk önce
          acknowledgedAt: new Date(now - 28 * 60_000),
          resolvedAt: new Date(now - 25 * 60_000),
          description:
            'Şiddetli darbe: ivme büyüklüğü 48.5 m/s² (kritik: 40 m/s²)',
          metadata: { algorithm: 'fall-detector', magnitude: 48.5, gForce: 4.94 },
        },
      ]);
      logger.info({ deviceId: device._id.toString() }, 'Test alarms created');
    } else {
      logger.info(
        { existingAlarms, deviceId: device._id.toString() },
        'Test alarms already exist, skipped',
      );
    }

    logger.info(
      {
        userEmail: email,
        userPassword: password,
        deviceId: device._id.toString(),
      },
      'Seed complete. You can now login as the test user and inspect data/alarms.',
    );
  } catch (err) {
    logger.error({ err }, 'Seed failed');
    process.exitCode = 1;
  } finally {
    await disconnectDatabase();
  }
}

seed().catch((err) => {
  logger.fatal({ err }, 'Seed script crashed');
  process.exit(1);
});
