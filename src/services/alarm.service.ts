import mongoose from 'mongoose';
import { Alarm, type AlarmDocument } from '../models/Alarm.model.js';
import { HttpError } from '../utils/HttpError.js';
import { ROLES } from '../types/auth.js';
import { env } from '../config/env.js';
import {
  ALARM_STATUSES,
  ALARM_TYPES,
  type AlarmType,
  type AlarmSeverity,
  type AlarmStatus,
} from '../types/alarm.js';
import type { RequesterContext } from './device.service.js';
import { logger } from '../utils/logger.js';
import { broadcastAlarmUpdated } from '../sockets/broadcaster.js';

/**
 * Alarm Service
 *
 * Alarmların oluşturulması (sistem tarafından) ve yönetilmesi
 * (kullanıcı tarafından) için iş mantığı.
 */

export interface CreateAlarmInput {
  type: AlarmType;
  severity: AlarmSeverity;
  deviceId: mongoose.Types.ObjectId | string;
  userId: mongoose.Types.ObjectId | string;
  description: string;
  metadata?: Record<string, unknown>;
  triggeringReadingId?: mongoose.Types.ObjectId | string;
  triggeredAt?: Date;
}

/**
 * Bir alarm için deterministik cooldown bucket anahtarı üret.
 *
 * Aynı (deviceId, type, zaman penceresi) içine düşen iki çağrı aynı
 * anahtarı üretir. Unique index sayesinde yalnızca ilki DB'ye yazılabilir.
 *
 * Zaman penceresi alarm TİPİNE göre değişir:
 *  - Düşme (fall): ANLIK olay → kısa cooldown (ALARM_COOLDOWN_MS, ör. 15sn).
 *    Aynı darbe için 5-10 okuma gelir; tekrarları bastırmak yeterli.
 *  - Hareketsizlik (inactivity): SÜREKLİ durum → uzun cooldown
 *    (INACTIVITY_COOLDOWN_MS, ör. 60sn). Sabit kalan cihaz her pencerede
 *    yeniden tetiklenir; kısa cooldown "her 15sn'de bir alarm" spam'i
 *    yaratırdı. Uzun cooldown periyodik (anlamlı) hatırlatma sağlar.
 *
 * ESKİ BUG: Tüm tipler aynı ALARM_COOLDOWN_MS kullanıyordu. Bu, inactivity
 * için pencere süresi (30sn) ile cooldown (15sn) uyumsuzluğu yaratıyor,
 * tekrar tetiklemeyi tutarsız hale getiriyordu.
 *
 * NOT: bucket sınırına yakın iki olay (ör. 14.999 / 15.001 sn) AYRI
 * bucket'lara düşebilir — bilinen, kabul edilen bir nüans.
 */
function cooldownMsForType(type: AlarmType): number {
  return type === ALARM_TYPES.INACTIVITY
    ? env.INACTIVITY_COOLDOWN_MS
    : env.ALARM_COOLDOWN_MS;
}

function makeCooldownBucket(
  deviceId: mongoose.Types.ObjectId,
  type: AlarmType,
  triggeredAt: Date,
): string | undefined {
  const cooldownMs = cooldownMsForType(type);
  if (cooldownMs <= 0) return undefined;
  const bucketIndex = Math.floor(triggeredAt.getTime() / cooldownMs);
  return `${deviceId.toString()}:${type}:${bucketIndex}`;
}

/**
 * Sistem-içi alarm oluşturma.
 *
 * SPAM KORUMASI (B2):
 * Race-condition-free atomic pattern kullanır. Her alarm bir cooldownBucket
 * anahtarıyla DB'ye yazılmaya çalışılır. MongoDB'nin unique index'i sayesinde
 * aynı bucket için iki concurrent insert mümkün değildir — ikincisi
 * E11000 duplicate key hatasıyla başarısız olur. Bu hata yakalanır ve
 * alarm sessizce bastırılmış olur (null döner).
 *
 * Bu, daha önceki "check-then-insert" pattern'inden çok daha güvenlidir:
 * önceki pattern aynı anda gelen iki istek arasında TOCTOU race'i vardı.
 *
 * NOT: Bu metod analiz pipeline'ı tarafından çağrılır; doğrudan HTTP
 * üzerinden çağrılmaz (alarm yaratmak son kullanıcının yetkisinde değil).
 */
export async function createAlarm(
  input: CreateAlarmInput,
): Promise<AlarmDocument | null> {
  const deviceObjId = new mongoose.Types.ObjectId(input.deviceId.toString());
  const triggeredAt = input.triggeredAt ?? new Date();
  const cooldownBucket = makeCooldownBucket(
    deviceObjId,
    input.type,
    triggeredAt,
  );

  try {
    const alarm = await Alarm.create({
      type: input.type,
      severity: input.severity,
      status: ALARM_STATUSES.OPEN,
      deviceId: deviceObjId,
      userId: new mongoose.Types.ObjectId(input.userId.toString()),
      triggeredAt,
      description: input.description,
      metadata: input.metadata,
      triggeringReadingId: input.triggeringReadingId
        ? new mongoose.Types.ObjectId(input.triggeringReadingId.toString())
        : undefined,
      cooldownBucket,
    });

    logger.info(
      {
        alarmId: alarm._id.toString(),
        type: alarm.type,
        severity: alarm.severity,
        deviceId: alarm.deviceId.toString(),
      },
      'Alarm created',
    );

    return alarm;
  } catch (err) {
    // MongoDB duplicate key (E11000) — aynı bucket'a düşen başka bir
    // alarm zaten yazılmış. Bu beklenen davranış (cooldown koruması).
    const mongoErr = err as { code?: number; codeName?: string };
    if (mongoErr.code === 11000 || mongoErr.codeName === 'DuplicateKey') {
      // Bastırma KARARI — info seviyesinde, açıkça loglanır. Saha testinde
      // "ikinci düşme neden alarm üretmedi" sorusunu yanıtlar. Bu, cooldown
      // penceresi içinde aynı tip için ikinci bir olayın geldiğini gösterir;
      // beklenen spam koruması davranışıdır.
      logger.info(
        {
          deviceId: deviceObjId.toString(),
          type: input.type,
          bucket: cooldownBucket,
          cooldownMs: cooldownMsForType(input.type),
          triggeredAt: triggeredAt.toISOString(),
          decision: 'suppressed_cooldown',
        },
        `Alarm bastırıldı: ${input.type} için cooldown penceresi aktif ` +
          `(${cooldownMsForType(input.type)}ms). Aynı pencerede ikinci olay.`,
      );
      return null;
    }
    // Diğer hatalar yukarı fırlat
    throw err;
  }
}

export interface ListAlarmsQuery {
  status?: AlarmStatus;
  type?: AlarmType;
  severity?: AlarmSeverity;
  deviceId?: string;
  from?: Date;
  to?: Date;
  limit: number;
  skip: number;
}

export async function listAlarms(
  ctx: RequesterContext,
  query: ListAlarmsQuery,
): Promise<{ items: AlarmDocument[]; total: number }> {
  const filter: Record<string, unknown> = {};

  if (ctx.role !== ROLES.ADMIN) {
    filter.userId = new mongoose.Types.ObjectId(ctx.userId);
  }

  if (query.status) filter.status = query.status;
  if (query.type) filter.type = query.type;
  if (query.severity) filter.severity = query.severity;
  if (query.deviceId) {
    filter.deviceId = new mongoose.Types.ObjectId(query.deviceId);
  }
  if (query.from || query.to) {
    const time: Record<string, Date> = {};
    if (query.from) time.$gte = query.from;
    if (query.to) time.$lte = query.to;
    filter.triggeredAt = time;
  }

  const [items, total] = await Promise.all([
    Alarm.find(filter)
      .sort({ triggeredAt: -1 })
      .skip(query.skip)
      .limit(query.limit),
    Alarm.countDocuments(filter),
  ]);

  return { items, total };
}

/**
 * ID ile alarm getir + ownership kontrol.
 */
export async function getAlarmById(
  ctx: RequesterContext,
  id: string,
): Promise<AlarmDocument> {
  const alarm = await Alarm.findById(id);
  if (!alarm) {
    throw new HttpError(404, 'Alarm bulunamadı');
  }
  if (ctx.role !== ROLES.ADMIN && alarm.userId.toString() !== ctx.userId) {
    // 404-yerine-403 enumeration koruması
    throw new HttpError(404, 'Alarm bulunamadı');
  }
  return alarm;
}

/**
 * Alarm durumunu güncelle (acknowledge / resolve).
 */
export async function updateAlarmStatus(
  ctx: RequesterContext,
  id: string,
  newStatus: AlarmStatus,
): Promise<AlarmDocument> {
  const alarm = await getAlarmById(ctx, id);

  alarm.status = newStatus;
  const now = new Date();
  if (newStatus === ALARM_STATUSES.ACKNOWLEDGED && !alarm.acknowledgedAt) {
    alarm.acknowledgedAt = now;
  }
  if (newStatus === ALARM_STATUSES.RESOLVED && !alarm.resolvedAt) {
    alarm.resolvedAt = now;
    if (!alarm.acknowledgedAt) alarm.acknowledgedAt = now;
    // Cooldown bucket'i bırak — yeni alarm üretiminin önünü aç.
    // Partial unique index yalnızca cooldownBucket alanı OLAN dokümanları
    // kısıtlar; undefined yapınca index'ten düşer ve aynı bucket için
    // yeni bir alarm üretilebilir.
    alarm.cooldownBucket = undefined;
  }

  await alarm.save();

  // Canlı yayın
  broadcastAlarmUpdated({
    id: alarm._id.toString(),
    type: alarm.type,
    severity: alarm.severity,
    status: alarm.status,
    deviceId: alarm.deviceId.toString(),
    userId: alarm.userId.toString(),
    triggeredAt: alarm.triggeredAt.toISOString(),
    description: alarm.description,
    metadata: alarm.metadata,
  });

  return alarm;
}

/**
 * Alarmı sil. (Admin için, ve sahibi için.)
 */
export async function deleteAlarm(
  ctx: RequesterContext,
  id: string,
): Promise<void> {
  const alarm = await getAlarmById(ctx, id);
  await Alarm.deleteOne({ _id: alarm._id });
}
