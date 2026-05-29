import mongoose, { Schema, model, type Document, type Model } from 'mongoose';
import {
  ALL_ALARM_TYPES,
  ALL_ALARM_SEVERITIES,
  ALL_ALARM_STATUSES,
  ALARM_STATUSES,
  type AlarmType,
  type AlarmSeverity,
  type AlarmStatus,
} from '../types/alarm.js';

export interface AlarmAttributes {
  type: AlarmType;
  severity: AlarmSeverity;
  status: AlarmStatus;
  deviceId: mongoose.Types.ObjectId;
  userId: mongoose.Types.ObjectId; // hızlı kullanıcı bazlı sorgu
  triggeredAt: Date;
  resolvedAt?: Date;
  acknowledgedAt?: Date;
  description: string;
  /** Algoritmaya özel metadata (eşik değeri, magnitude, vb.) */
  metadata?: Record<string, unknown>;
  /** Tetikleyen sensor reading (varsa) */
  triggeringReadingId?: mongoose.Types.ObjectId;
  /**
   * Cooldown bucket — atomic spam koruması için deterministik anahtar.
   *
   * Format: "<deviceId>:<type>:<bucketIndex>"
   * bucketIndex = floor(triggeredAt_ms / ALARM_COOLDOWN_MS)
   *
   * Aynı bucket'a düşen iki concurrent insert MongoDB unique index
   * ihlali (E11000) ile başarısız olur. Bu, "check + insert" pattern'inin
   * race condition'ını DB-seviyesinde tamamen elimine eder.
   *
   * Yalnızca aktif alarmlar (open/acknowledged) için zorunludur; resolved
   * alarmlar tekrar üretilebilmeli, partial index ile bu sağlanır.
   */
  cooldownBucket?: string;
}

export interface AlarmDocument extends AlarmAttributes, Document {
  _id: mongoose.Types.ObjectId;
  createdAt: Date;
  updatedAt: Date;
}

export type AlarmModel = Model<AlarmDocument>;

const alarmSchema = new Schema<AlarmDocument, AlarmModel>(
  {
    type: {
      type: String,
      enum: ALL_ALARM_TYPES,
      required: true,
    },
    severity: {
      type: String,
      enum: ALL_ALARM_SEVERITIES,
      required: true,
    },
    status: {
      type: String,
      enum: ALL_ALARM_STATUSES,
      default: ALARM_STATUSES.OPEN,
      required: true,
    },
    deviceId: {
      type: Schema.Types.ObjectId,
      ref: 'Device',
      required: true,
    },
    userId: {
      type: Schema.Types.ObjectId,
      ref: 'User',
      required: true,
    },
    triggeredAt: {
      type: Date,
      required: true,
      default: () => new Date(),
    },
    resolvedAt: Date,
    acknowledgedAt: Date,
    description: {
      type: String,
      required: true,
      maxlength: 500,
    },
    metadata: {
      type: Schema.Types.Mixed,
    },
    triggeringReadingId: {
      type: Schema.Types.ObjectId,
      ref: 'SensorReading',
    },
    cooldownBucket: {
      type: String,
      // Opsiyonel — yalnızca cooldown koruması istenen alarmlar için
      // (örn. sistem-içi createAlarm). Manuel/test alarmları boş bırakabilir.
    },
  },
  {
    timestamps: true,
    toJSON: {
      virtuals: true,
      versionKey: false,
      transform: (_doc, ret) => {
        const out = ret as Record<string, unknown>;
        out.id = (out._id as { toString?: () => string } | undefined)?.toString?.();
        delete out._id;
        return out;
      },
    },
  },
);

/**
 * INDEX STRATEJİSİ
 *
 * listAlarms sorgu desenleri (alarm.service.ts):
 *  - Kullanıcı bazlı + opsiyonel status/type/severity + triggeredAt sıralama
 *  - Cihaz bazlı + triggeredAt sıralama
 *
 * Tekil index'ler (type, severity, status...) bilinçli olarak KALDIRILDI:
 * bu alanlar tek başlarına nadiren sorgulanır; her zaman userId/deviceId
 * ile birlikte filtrelenir. Aşağıdaki compound index'ler tüm desenleri
 * karşılar. Daha az index = daha hızlı insert + daha az disk.
 */

// Birincil desen: kullanıcının alarmları, status'e göre filtrelenip zamana göre sıralı
alarmSchema.index({ userId: 1, status: 1, triggeredAt: -1 });

// İkincil desen: belirli cihazın alarm geçmişi
alarmSchema.index({ deviceId: 1, triggeredAt: -1 });

/**
 * COOLDOWN SPAM KORUMASI — DB-SEVİYESİ ATOMİC GARANTI
 *
 * Aynı cooldownBucket'a sahip iki alarm AYNI ANDA insert edilirse
 * MongoDB unique index ihlali (E11000) fırlatır. createAlarm bu hatayı
 * yakalar ve duplicate'i sessizce yutar.
 *
 * Partial: yalnızca cooldownBucket ALANI BULUNAN dokümanları indexler.
 * Bu sayede:
 *  - Manuel/test alarmları (cooldownBucket'sız) kısıtlanmaz
 *  - Cooldown koruması yalnızca sistem-içi alarmlarda devreye girer
 *  - sparse semantiği güvenle korunur
 */
alarmSchema.index(
  { cooldownBucket: 1 },
  {
    unique: true,
    partialFilterExpression: { cooldownBucket: { $type: 'string' } },
    name: 'cooldown_bucket_unique',
  },
);

export const Alarm = model<AlarmDocument, AlarmModel>('Alarm', alarmSchema);
