import mongoose from 'mongoose';
import { SensorReading, type SensorReadingDocument } from '../models/SensorReading.model.js';
import { HttpError } from '../utils/HttpError.js';
import { ROLES } from '../types/auth.js';
import { logger } from '../utils/logger.js';
import * as deviceService from './device.service.js';
import { emitBatchForAnalysis } from '../events/analysisEventBus.js';
import type {
  IngestReadingsBody,
  ListReadingsQuery,
} from '../validators/sensor.validators.js';
import type { RequesterContext } from './device.service.js';

/**
 * Sensor Reading Service
 *
 * - Batch insert (time series'e yığın yazım)
 * - Tip-güvenli filtreleme
 * - Ownership kontrolü (cihaz sahipliği üzerinden)
 */

/**
 * Sensör verilerini topluca kaydet.
 *
 * Akış:
 *  1. Cihaz var mı ve istek sahibi erişebilir mi kontrol et
 *  2. Tüm okumalara timestamp ata (yoksa server now)
 *  3. insertMany ile time series koleksiyonuna yaz
 *  4. Cihazın lastSeenAt'ini güncelle
 *
 * Dönüş: kaydedilen okuma sayısı.
 */
export async function ingestReadings(
  ctx: RequesterContext,
  body: IngestReadingsBody,
): Promise<{ insertedCount: number; latestTimestamp: Date }> {
  // 1) Cihaz erişim kontrolü (ownership)
  const device = await deviceService.getDeviceById(ctx, body.deviceId);

  if (!device.active) {
    throw new HttpError(400, 'Cihaz pasif durumda, veri kabul edilmiyor');
  }

  // 2) Okumaları zenginleştir
  const now = new Date();
  const docs = body.readings.map((r) => ({
    timestamp: r.timestamp ?? now,
    meta: {
      deviceId: device._id,
      userId: device.ownerId,
      sensorType: r.sensorType,
    },
    data: r.data,
  }));

  // 3) Time series'e yaz
  //
  // ordered: false  → bir doküman fail olsa kalanlar yazılmaya devam eder
  // rawResult: true → MongoDB'nin ham sonucunu döndürür (gerçek insertedCount için)
  //
  // Kısmi hata senaryosu: bazı dokümanlar yazılır, bazıları yazılmaz.
  // Bu durumda insertMany bir BulkWriteError fırlatır AMA başarılı yazımlar
  // yine de kalıcı olur. Bu yüzden hatayı yakalayıp gerçek sonucu çıkarıyoruz.
  let insertedDocs: typeof docs = [];
  let insertedCount = 0;

  try {
    const result = await SensorReading.insertMany(docs, {
      ordered: false,
      rawResult: true,
    });
    insertedCount = result.insertedCount;
    // rawResult ile insertedIds bir map döner; başarılı index'leri çıkar
    const insertedIndexes = new Set(
      Object.keys(result.insertedIds ?? {}).map(Number),
    );
    insertedDocs = docs.filter((_, i) => insertedIndexes.has(i));
  } catch (err) {
    // BulkWriteError: kısmi başarı olabilir
    const bulkErr = err as {
      result?: { insertedCount?: number; insertedIds?: Record<string, unknown> };
      insertedDocs?: unknown[];
    };

    if (bulkErr.result) {
      insertedCount = bulkErr.result.insertedCount ?? 0;
      const insertedIndexes = new Set(
        Object.keys(bulkErr.result.insertedIds ?? {}).map(Number),
      );
      insertedDocs = docs.filter((_, i) => insertedIndexes.has(i));
      logger.warn(
        { attempted: docs.length, inserted: insertedCount },
        'Sensor batch partially inserted',
      );
    } else {
      // Tamamen başarısız — gerçek bir hata, yukarı fırlat
      throw err;
    }
  }

  // Hiçbir okuma yazılamadıysa erken çık
  if (insertedCount === 0) {
    throw new HttpError(422, 'Sensör verileri kaydedilemedi');
  }

  // 4) Heartbeat — sadece başarıyla yazılan okumaların en yenisini kullan
  const latestTimestamp = insertedDocs.reduce(
    (max, d) => (d.timestamp > max ? d.timestamp : max),
    new Date(0),
  );
  await deviceService.touchLastSeen(body.deviceId, latestTimestamp);

  // 5) Analiz pipeline'ı için batch event yayınla (asenkron, fire-and-forget)
  //
  // emitBatchForAnalysis akıllı davranır:
  //  - Canlı broadcast: her okuma için (panel tüm veriyi görür)
  //  - Analiz: sensör tipi başına bir kez (israfı önler — bkz. fonksiyon dok.)
  emitBatchForAnalysis(
    insertedDocs.map((doc) => ({
      deviceId: device._id,
      userId: device.ownerId,
      sensorType: doc.meta.sensorType,
      timestamp: doc.timestamp,
      data: doc.data as unknown as Record<string, unknown>,
    })),
  );

  return { insertedCount, latestTimestamp };
}

/**
 * Okumaları sorgula.
 */
export async function listReadings(
  ctx: RequesterContext,
  query: ListReadingsQuery,
): Promise<{ items: SensorReadingDocument[]; total: number }> {
  const filter: Record<string, unknown> = {};

  // Ownership: admin değilse sadece kendi verisi
  if (ctx.role !== ROLES.ADMIN) {
    filter['meta.userId'] = new mongoose.Types.ObjectId(ctx.userId);
  }

  if (query.deviceId) {
    filter['meta.deviceId'] = new mongoose.Types.ObjectId(query.deviceId);

    // deviceId verilmişse erişimi de kontrol et (başkasının cihazını sorgulamaya çalışmasın)
    await deviceService.getDeviceById(ctx, query.deviceId); // 404 fırlatabilir
  }

  if (query.sensorType) {
    filter['meta.sensorType'] = query.sensorType;
  }

  if (query.from || query.to) {
    const timeFilter: Record<string, Date> = {};
    if (query.from) timeFilter.$gte = query.from;
    if (query.to) timeFilter.$lte = query.to;
    filter.timestamp = timeFilter;
  }

  const sortOrder = query.order === 'asc' ? 1 : -1;

  const [items, total] = await Promise.all([
    SensorReading.find(filter)
      .sort({ timestamp: sortOrder })
      .skip(query.skip)
      .limit(query.limit),
    SensorReading.countDocuments(filter),
  ]);

  return { items, total };
}

/**
 * Belirli cihazın son N okumasını getir (dashboard için pratik).
 */
export async function getLatestForDevice(
  ctx: RequesterContext,
  deviceId: string,
  limit = 20,
): Promise<SensorReadingDocument[]> {
  await deviceService.getDeviceById(ctx, deviceId); // ownership

  return SensorReading.find({
    'meta.deviceId': new mongoose.Types.ObjectId(deviceId),
  })
    .sort({ timestamp: -1 })
    .limit(limit);
}

/**
 * Test/seed amaçlı: bir cihazın tüm verisini temizle.
 * Time series koleksiyonu olduğu için tek tek silmez,
 * filtre ile bulup deleteMany ile siler.
 *
 * NOT: Production'da kullanıcıya açılmamalı; sadece admin/test.
 */
export async function purgeDeviceReadings(deviceId: string): Promise<number> {
  const result = await SensorReading.deleteMany({
    'meta.deviceId': new mongoose.Types.ObjectId(deviceId),
  });
  return result.deletedCount ?? 0;
}

// Re-export for convenience
export type { SensorReadingDocument };
