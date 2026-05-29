import mongoose from 'mongoose';
import { Device, type DeviceDocument } from '../models/Device.model.js';
import { Alarm } from '../models/Alarm.model.js';
import { SensorReading } from '../models/SensorReading.model.js';
import { HttpError } from '../utils/HttpError.js';
import { ROLES, type Role } from '../types/auth.js';
import { logger } from '../utils/logger.js';
import type {
  CreateDeviceBody,
  UpdateDeviceBody,
  ListDevicesQuery,
} from '../validators/device.validators.js';

/**
 * Device Service
 *
 * Tüm cihaz iş mantığı buradadır. Ownership kontrol bu katmandadır:
 *  - user rolü: sadece kendi cihazlarına erişebilir
 *  - admin rolü: tüm cihazlara erişebilir
 */

/**
 * İstek yapan kullanıcının kimliği ve rolü.
 */
export interface RequesterContext {
  userId: string;
  role: Role;
}

/**
 * Owner filtresini hesapla:
 *  - admin → boş (tüm sahiplere)
 *  - user  → kendi ID'si
 */
function ownerFilter(ctx: RequesterContext): { ownerId?: string } {
  return ctx.role === ROLES.ADMIN ? {} : { ownerId: ctx.userId };
}

/**
 * Belirli bir cihaza erişim hakkı var mı kontrol et.
 * Yoksa uygun HttpError fırlat.
 */
function assertCanAccess(
  device: DeviceDocument,
  ctx: RequesterContext,
): void {
  if (ctx.role === ROLES.ADMIN) return;
  if (device.ownerId.toString() !== ctx.userId) {
    // Güvenlik: var olmayan bir cihaz ile başkasının cihazını ayrıştırma
    // Her ikisinde de 404 → enumeration koruması
    throw new HttpError(404, 'Cihaz bulunamadı');
  }
}

/**
 * Yeni cihaz oluştur.
 */
export async function createDevice(
  ctx: RequesterContext,
  body: CreateDeviceBody,
): Promise<DeviceDocument> {
  // Aynı isimde cihazı zaten var mı?
  const existing = await Device.findOne({
    ownerId: ctx.userId,
    name: body.name,
  });
  if (existing) {
    throw new HttpError(409, 'Bu isimde bir cihazın zaten var');
  }

  return Device.create({
    ownerId: ctx.userId,
    name: body.name,
    platform: body.platform ?? 'other',
    deviceModel: body.model,
    active: true,
  });
}

/**
 * Cihazları listele.
 */
export async function listDevices(
  ctx: RequesterContext,
  query: ListDevicesQuery,
): Promise<{ items: DeviceDocument[]; total: number }> {
  const filter: Record<string, unknown> = { ...ownerFilter(ctx) };
  if (query.active !== undefined) filter.active = query.active;

  const [items, total] = await Promise.all([
    Device.find(filter)
      .sort({ createdAt: -1 })
      .skip(query.skip)
      .limit(query.limit),
    Device.countDocuments(filter),
  ]);

  return { items, total };
}

/**
 * ID ile cihaz getir.
 */
export async function getDeviceById(
  ctx: RequesterContext,
  id: string,
): Promise<DeviceDocument> {
  const device = await Device.findById(id);
  if (!device) {
    throw new HttpError(404, 'Cihaz bulunamadı');
  }
  assertCanAccess(device, ctx);
  return device;
}

/**
 * Cihazı güncelle.
 */
export async function updateDevice(
  ctx: RequesterContext,
  id: string,
  body: UpdateDeviceBody,
): Promise<DeviceDocument> {
  const device = await getDeviceById(ctx, id); // ownership kontrol içeride

  // İsim değişikliği için benzersizlik kontrolü
  if (body.name && body.name !== device.name) {
    const conflict = await Device.findOne({
      ownerId: device.ownerId,
      name: body.name,
      _id: { $ne: device._id },
    });
    if (conflict) {
      throw new HttpError(409, 'Bu isimde başka bir cihazın zaten var');
    }
  }

  // body'deki 'model' anahtarını şemadaki 'deviceModel'e map et
  const { model: bodyModel, ...rest } = body;
  Object.assign(device, rest);
  if (bodyModel !== undefined) {
    device.deviceModel = bodyModel;
  }
  await device.save();
  return device;
}

/**
 * Cihazı sil — ilişkili verilerle birlikte (cascade).
 *
 * Bir cihaz silindiğinde ona ait sensör okumaları ve alarmlar da silinir.
 * Aksi halde bu kayıtlar "orphan" (sahipsiz) kalır: hiçbir cihaza
 * bağlı olmadıkları için erişilemez ama DB'de yer kaplar ve sorgu
 * sonuçlarını kirletir.
 *
 * Geçmiş veriyi KORUMAK gerekiyorsa cihazı silmek yerine pasifleştir
 * (PATCH /devices/:id { active: false }). Pasif cihaz veri kabul etmez
 * ama tüm geçmişi erişilebilir kalır. Silme = kalıcı ve geri alınamaz.
 *
 * NOT: MongoDB tek-doküman işlemler dışında transaction gerektirir;
 * burada sıralı silme yapıyoruz. Bir adım başarısız olursa loglanır
 * ama cihaz silindiği için tutarsızlık kullanıcıya yansımaz (orphan
 * temizliği bir sonraki bakım turunda yapılabilir).
 */
export async function deleteDevice(
  ctx: RequesterContext,
  id: string,
): Promise<void> {
  const device = await getDeviceById(ctx, id);
  const deviceId = device._id;

  // 1) Cihazı sil
  await Device.deleteOne({ _id: deviceId });

  // 2) İlişkili alarmları sil
  try {
    const alarmResult = await Alarm.deleteMany({ deviceId });
    if (alarmResult.deletedCount > 0) {
      logger.info(
        { deviceId: deviceId.toString(), count: alarmResult.deletedCount },
        'Cascade: device alarms deleted',
      );
    }
  } catch (err) {
    logger.error(
      { err, deviceId: deviceId.toString() },
      'Cascade alarm cleanup failed',
    );
  }

  // 3) İlişkili sensör okumalarını sil
  try {
    const readingResult = await SensorReading.deleteMany({
      'meta.deviceId': deviceId,
    });
    if (readingResult.deletedCount > 0) {
      logger.info(
        { deviceId: deviceId.toString(), count: readingResult.deletedCount },
        'Cascade: device sensor readings deleted',
      );
    }
  } catch (err) {
    logger.error(
      { err, deviceId: deviceId.toString() },
      'Cascade sensor reading cleanup failed',
    );
  }
}

/**
 * Cihazın "son görüldü" zamanını güncelle (yalnızca sahip kontrolü gözetilerek).
 * Sensor service tarafından çağrılır.
 */
export async function touchLastSeen(
  deviceId: string,
  timestamp: Date = new Date(),
): Promise<void> {
  await Device.updateOne(
    { _id: new mongoose.Types.ObjectId(deviceId) },
    { $set: { lastSeenAt: timestamp } },
  );
}
