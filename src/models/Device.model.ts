import mongoose, { Schema, model, type Document, type Model } from 'mongoose';
import {
  ALL_DEVICE_PLATFORMS,
  DEVICE_PLATFORMS,
  type DevicePlatform,
} from '../types/sensor.js';

/**
 * Device dokümanı.
 * Her cihaz tek bir kullanıcıya aittir (owner).
 */
export interface DeviceAttributes {
  ownerId: mongoose.Types.ObjectId;
  name: string;
  platform: DevicePlatform;
  deviceModel?: string; // 'model' Mongoose Document ile çakıştığı için yeniden adlandırıldı
  lastSeenAt?: Date;
  active: boolean;
}

export interface DeviceDocument extends DeviceAttributes, Document {
  _id: mongoose.Types.ObjectId;
  createdAt: Date;
  updatedAt: Date;
}

export type DeviceModel = Model<DeviceDocument>;

const deviceSchema = new Schema<DeviceDocument, DeviceModel>(
  {
    ownerId: {
      type: Schema.Types.ObjectId,
      ref: 'User',
      required: [true, 'Sahip kullanıcı (ownerId) zorunludur'],
      index: true,
    },
    name: {
      type: String,
      required: [true, 'Cihaz adı zorunludur'],
      trim: true,
      minlength: [1, 'Cihaz adı boş olamaz'],
      maxlength: [64, 'Cihaz adı en fazla 64 karakter olabilir'],
    },
    platform: {
      type: String,
      enum: ALL_DEVICE_PLATFORMS,
      default: DEVICE_PLATFORMS.OTHER,
      required: true,
    },
    deviceModel: {
      type: String,
      trim: true,
      maxlength: 128,
    },
    lastSeenAt: {
      type: Date,
      // Cihazdan son veri alındığı an — heartbeat
    },
    active: {
      type: Boolean,
      default: true,
      index: true,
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
        // İç alan adı 'deviceModel' (Mongoose Document.model ile çakışmayı önlemek için)
        // dış API'de 'model' olarak görünür
        if (out.deviceModel !== undefined) {
          out.model = out.deviceModel;
          delete out.deviceModel;
        }
        return out;
      },
    },
  },
);

// Aynı kullanıcının iki cihazı aynı adda olamaz
deviceSchema.index({ ownerId: 1, name: 1 }, { unique: true });

export const Device = model<DeviceDocument, DeviceModel>('Device', deviceSchema);
