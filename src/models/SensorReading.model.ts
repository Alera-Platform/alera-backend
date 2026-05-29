import mongoose, { Schema, model, type Document, type Model } from 'mongoose';
import {
  ALL_SENSOR_TYPES,
  type SensorType,
  type SensorData,
} from '../types/sensor.js';

/**
 * SensorReading dokümanı.
 *
 * MongoDB Time Series Collection olarak yapılandırılmıştır:
 *  - timeField: 'timestamp'
 *  - metaField: 'meta' (deviceId, userId, sensorType — sık filtrelenen alanlar)
 *  - granularity: 'seconds'
 *
 * Bu yapı:
 *  + Disk kullanımını ciddi şekilde azaltır (~5-10x)
 *  + Time range sorgularını hızlandırır
 *  + İndex'leme yükünü düşürür
 *
 * NOT: Time series koleksiyonlarında doküman güncellenemez ve silinemez
 * (Mongo 7'de sınırlı destek var ama önerilmez).
 * Veri yalnızca insert ve sorgu içindir.
 */

export interface SensorReadingMeta {
  deviceId: mongoose.Types.ObjectId;
  userId: mongoose.Types.ObjectId; // hızlı kullanıcı bazlı filtreleme
  sensorType: SensorType;
}

export interface SensorReadingAttributes {
  timestamp: Date;
  meta: SensorReadingMeta;
  data: SensorData;
}

export interface SensorReadingDocument
  extends SensorReadingAttributes,
    Document {
  _id: mongoose.Types.ObjectId;
}

export type SensorReadingModel = Model<SensorReadingDocument>;

const sensorReadingSchema = new Schema<
  SensorReadingDocument,
  SensorReadingModel
>(
  {
    timestamp: {
      type: Date,
      required: true,
      index: true,
    },
    meta: {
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
      sensorType: {
        type: String,
        enum: ALL_SENSOR_TYPES,
        required: true,
      },
    },
    data: {
      type: Schema.Types.Mixed, // her sensör tipi farklı şekilde (Zod'da doğrulandı)
      required: true,
    },
  },
  {
    // Mongoose 7+ time series desteği
    timeseries: {
      timeField: 'timestamp',
      metaField: 'meta',
      granularity: 'seconds',
    },
    // Time series koleksiyonlarında auto _id var ama versionKey gereksiz
    versionKey: false,
    // Time series'te `createdAt` zaten timestamp ile aynı amaca hizmet eder
    timestamps: false,
    toJSON: {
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

export const SensorReading = model<SensorReadingDocument, SensorReadingModel>(
  'SensorReading',
  sensorReadingSchema,
);

/**
 * INDEX STRATEJİSİ
 *
 * Time series koleksiyonları timestamp + meta için otomatik bir index taşır,
 * ancak meta ALT alanlarına (meta.deviceId gibi) göre filtreleme bundan
 * tam yararlanamaz. Sık kullanılan sorgu desenlerimiz:
 *
 *   1. listReadings:      meta.userId + meta.deviceId + meta.sensorType + timestamp
 *   2. fetchRecentReadings: meta.deviceId + meta.sensorType + timestamp (analiz penceresi)
 *   3. getLatestForDevice:  meta.deviceId + timestamp
 *
 * Aşağıdaki compound index'ler bu desenleri kapsar. Index alan sırası
 * "eşitlik önce, aralık sonra" (ESR) kuralına göredir: önce eşitlikle
 * filtrelenen meta alanları, en sonda aralık/sıralama için timestamp.
 */
sensorReadingSchema.index({
  'meta.deviceId': 1,
  'meta.sensorType': 1,
  timestamp: -1,
});

sensorReadingSchema.index({
  'meta.userId': 1,
  timestamp: -1,
});
