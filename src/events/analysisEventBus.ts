import { EventEmitter } from 'node:events';
import mongoose from 'mongoose';
import { SensorReading } from '../models/SensorReading.model.js';
import {
  analysisRegistry,
  registerDefaultStrategies,
} from '../analysis/registry.js';
import * as alarmService from '../services/alarm.service.js';
import { logger } from '../utils/logger.js';
import {
  broadcastSensorReading,
  broadcastAlarmCreated,
} from '../sockets/broadcaster.js';
import type { SensorType } from '../types/sensor.js';
import type {
  AnalysisInput,
  AnalysisContext,
} from '../analysis/types.js';

/**
 * Analysis Event Bus
 *
 * SensorReading kaydedildiğinde 'reading' event'i emit edilir.
 * Dinleyiciler asenkron çalışır; ingest tepkisini bloklamaz.
 *
 */
export const analysisEventBus = new EventEmitter();

// Yakalanmamış listener hataları logger'a düşsün
analysisEventBus.on('error', (err) => {
  logger.error({ err }, 'analysisEventBus error');
});

/**
 * Veritabanı tabanlı geçmiş veri sağlayıcı.
 * Strategy'lere (Inactivity gibi) tarihsel veri sağlar.
 */
const dbContext: AnalysisContext = {
  async fetchRecentReadings(deviceId, sensorType, limit, olderThan) {
    const filter: Record<string, unknown> = {
      'meta.deviceId': deviceId,
      'meta.sensorType': sensorType,
    };
    if (olderThan) {
      filter.timestamp = { $lt: olderThan };
    }

    const docs = await SensorReading.find(filter)
      .sort({ timestamp: -1 })
      .limit(limit)
      .lean();

    // Sondan başa sıralanmış geldi; kronolojik (eskiden yeniye) çevir
    return docs.reverse().map((d) => ({
      deviceId: d.meta.deviceId,
      userId: d.meta.userId,
      sensorType: d.meta.sensorType,
      timestamp: d.timestamp,
      data: d.data,
      readingId: d._id,
    }));
  },
};

/**
 * Listener 1: Sensor okumasını canlı yayın için broadcast et.
 *
 * Bu dinleyici analizden bağımsız. Veri geldiği an panele iletilmeli;
 * analizin bitmesini beklemez.
 *
 * Hem 'reading' (tekil/legacy) hem 'reading:broadcast' (batch) dinler.
 */
function handleBroadcast(input: AnalysisInput): void {
  try {
    broadcastSensorReading({
      deviceId: input.deviceId.toString(),
      userId: input.userId.toString(),
      sensorType: input.sensorType,
      timestamp: input.timestamp.toISOString(),
      data: input.data,
      readingId: input.readingId?.toString(),
    });
  } catch (err) {
    logger.error({ err }, 'Sensor reading broadcast failed');
  }
}

analysisEventBus.on('reading', handleBroadcast);
analysisEventBus.on('reading:broadcast', handleBroadcast);

/**
 * Listener 2: Analizi çalıştır ve anomali varsa alarm üret + broadcast.
 *
 * Hata fırlatırsa sadece loglanır — ingest tarafı asla etkilenmez.
 *
 * NOT: createAlarm cooldown nedeniyle null dönebilir (aynı olay için
 * tekrar alarm). Bu durumda broadcast atlanır.
 *
 * Hem 'reading' (tekil/legacy) hem 'reading:analyze' (batch) dinler.
 */
async function handleAnalysis(input: AnalysisInput): Promise<void> {
  try {
    const results = await analysisRegistry.analyze(input, dbContext);

    if (results.length === 0) return;

    // Alarm oluşturulurken o ANKİ son bilinen konumu yakala ve
    // metadata'ya GÖM. Böylece alarm, üretildiği andaki konumu KALICI olarak
    // saklar — sonradan GPS değişse/kaybolsa bile alarm kaydındaki konum
    // sabit kalır. Bir alarm için bir kez sorgulanır (tüm sonuçlar paylaşır).
    const lastLocation = await fetchLastKnownLocation(input.deviceId);

    for (const result of results) {
      const metadata = lastLocation
        ? { ...result.metadata, location: lastLocation }
        : result.metadata;

      const alarm = await alarmService.createAlarm({
        type: result.alarmType,
        severity: result.severity,
        deviceId: input.deviceId,
        userId: input.userId,
        description: result.description,
        metadata,
        triggeringReadingId: input.readingId,
        triggeredAt: input.timestamp,
      });

      // Cooldown nedeniyle bastırıldıysa alarm null döner — broadcast etme
      if (!alarm) continue;

      broadcastAlarmCreated({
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
    }
  } catch (err) {
    logger.error(
      { err, deviceId: input.deviceId.toString() },
      'Analysis pipeline failed',
    );
  }
}

/**
 * Alarm metadata'sına gömmek için kullanılır — alarm anındaki konumu
 * kalıcı kılar. Konum yoksa null döner.
 */
async function fetchLastKnownLocation(
  deviceId: mongoose.Types.ObjectId,
): Promise<{ lat: number; lng: number; capturedAt: string } | null> {
  try {
    const doc = await SensorReading.findOne({
      'meta.deviceId': deviceId,
      'meta.sensorType': 'gps',
    })
      .sort({ timestamp: -1 })
      .lean();

    if (!doc) return null;
    const data = doc.data as { lat?: number; lng?: number };
    if (typeof data.lat !== 'number' || typeof data.lng !== 'number') {
      return null;
    }
    return {
      lat: data.lat,
      lng: data.lng,
      capturedAt: doc.timestamp.toISOString(),
    };
  } catch {
    return null;
  }
}

analysisEventBus.on('reading', (input: AnalysisInput) => {
  void handleAnalysis(input);
});
analysisEventBus.on('reading:analyze', (input: AnalysisInput) => {
  void handleAnalysis(input);
});

/**
 * Bootstrap helper: stratejileri kaydet.
 * server.ts içinde uygulama açılışında çağrılır.
 */
export function initializeAnalysisPipeline(): void {
  registerDefaultStrategies();
  logger.info(
    { strategyCount: analysisRegistry.size() },
    'Analysis pipeline initialized',
  );
}

/**
 * Tekil okuma için event yay (canlı broadcast + analiz).
 *
 * Genelde sensor.service batch işler; emitBatchForAnalysis tercih edilmeli.
 * Bu fonksiyon tekil senaryolar ve geriye dönük uyumluluk için korunur.
 */
export function emitReadingForAnalysis(input: {
  deviceId: mongoose.Types.ObjectId;
  userId: mongoose.Types.ObjectId;
  sensorType: SensorType;
  timestamp: Date;
  data: Record<string, unknown>;
  readingId?: mongoose.Types.ObjectId;
}): void {
  analysisEventBus.emit('reading', input as unknown as AnalysisInput);
}

/**
 * Bir batch okumayı verimli şekilde işle.
 *
 * TASARIM GEREKÇESİ:
 *  - CANLI BROADCAST her okuma için yapılır — panel tüm veriyi görmeli.
 *  - ANALİZ ise her okuma için tekrarlanmaz. Bunun iki nedeni var:
 *
 *    1. Pencere-bazlı stratejiler (hareketsizlik) zaten geçmiş veriyi
 *       DB'den çeker; bir batch'teki 5 okumada 5 kez çalıştırmak aynı
 *       sonucu 5 kez hesaplamak demektir — israf.
 *
 *    2. Anlık stratejiler (düşme) için, batch içindeki EN YÜKSEK ivmeli
 *       okuma analiz edilir. Düşme darbesi zaten tepe değerdedir;
 *       tepe okumayı analiz etmek olayı yakalamak için yeterlidir.
 *       (Alarm cooldown zaten tekrarları bastırır, bu ek bir optimizasyon.)
 *
 * Sonuç: batch başına O(sensör tipi sayısı) analiz — O(okuma sayısı) değil.
 */
export function emitBatchForAnalysis(
  readings: Array<{
    deviceId: mongoose.Types.ObjectId;
    userId: mongoose.Types.ObjectId;
    sensorType: SensorType;
    timestamp: Date;
    data: Record<string, unknown>;
    readingId?: mongoose.Types.ObjectId;
  }>,
): void {
  if (readings.length === 0) return;

  // 1) CANLI BROADCAST — her okuma ayrı ayrı yayınlanır
  for (const r of readings) {
    analysisEventBus.emit('reading:broadcast', r as unknown as AnalysisInput);
  }

  // 2) ANALİZ — sensör tipine göre grupla, her grupta en kritik okumayı seç
  const byType = new Map<SensorType, typeof readings>();
  for (const r of readings) {
    const list = byType.get(r.sensorType) ?? [];
    list.push(r);
    byType.set(r.sensorType, list);
  }

  for (const [sensorType, group] of byType) {
    // Varsayılan: zaman damgası en yeni olan okuma.
    // Batch içindeki okumalar timestamp sırasında gelmek zorunda değil,
    // bu yüzden dizi indeksine değil timestamp'e göre seçiyoruz.
    const latest = group.reduce((acc, r) =>
      r.timestamp.getTime() > acc.timestamp.getTime() ? r : acc,
    );

    if (sensorType === 'accelerometer') {
      // İvmeölçer için iki farklı analiz ihtiyacı var:
      //
      // 1) ANI TEPE (düşme tespiti): batch içindeki EN YÜKSEK magnitude'lu
      //    okuma analiz edilir. Tek okumayla çalışır.
      //
      // 2) ZAMAN PENCERESİ (hareketsizlik): EN YENİ okuma analiz edilir.
      //    Strateji geçmiş okumaları DB'den çeker (timestamp < latest).
      //    En yeni okumayı seçmek penceredeki en güncel veriyi yansıtır.
      //
      // Bu iki ihtiyaç ZIT: düşme yüksek tepe ister, hareketsizlik düşük
      // varyans ister. Tek bir representative ikisini de besleyemez,
      // bu yüzden ikisini de yayınlıyoruz. Stratejiler kendi koşullarını
      // değerlendirir, ilgili olmayanlar null döner.

      let peak = group[0]!;
      let maxMag = -1;
      for (const r of group) {
        const d = r.data as { x?: number; y?: number; z?: number };
        const mag = Math.sqrt(
          (d.x ?? 0) ** 2 + (d.y ?? 0) ** 2 + (d.z ?? 0) ** 2,
        );
        if (mag > maxMag) {
          maxMag = mag;
          peak = r;
        }
      }

      // Tepe okuma (düşme tespiti)
      analysisEventBus.emit(
        'reading:analyze',
        peak as unknown as AnalysisInput,
      );

      // En yeni okuma (hareketsizlik tespiti) — peak ile aynı değilse
      if (peak !== latest) {
        analysisEventBus.emit(
          'reading:analyze',
          latest as unknown as AnalysisInput,
        );
      }
    } else {
      // Diğer sensörler: yalnızca en yeni okuma yeterli
      analysisEventBus.emit(
        'reading:analyze',
        latest as unknown as AnalysisInput,
      );
    }
  }
}
