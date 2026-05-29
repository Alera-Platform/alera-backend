import type { SensorType, SensorData } from '../types/sensor.js';
import type { AlarmType, AlarmSeverity } from '../types/alarm.js';
import type mongoose from 'mongoose';

/**
 * Bir analiz stratejisinin işleyeceği "kendi içine yeterli" okuma temsili.
 *
 * Service katmanından bağımsız tutuyoruz ki strategy'leri DB olmadan
 * birim test edebilelim. Sadece saf veri gönderiyoruz.
 */
export interface AnalysisInput {
  deviceId: mongoose.Types.ObjectId;
  userId: mongoose.Types.ObjectId;
  sensorType: SensorType;
  timestamp: Date;
  data: SensorData;
  /** Eğer kaydedildiyse, ilgili SensorReading'in _id'si */
  readingId?: mongoose.Types.ObjectId;
}

/**
 * Stratejilerin tarihsel veriye erişmesi gerekirse bu context'i kullanır.
 * (Hareketsizlik tespiti gibi pencere bazlı algoritmalar için.)
 *
 * historyProvider null dönerse → strateji geçmiş veri olmadan çalışacak şekilde
 * tasarlanmalıdır (graceful degradation).
 */
export interface AnalysisContext {
  /** Belirli bir cihaz/sensör için son N okumayı çek. */
  fetchRecentReadings(
    deviceId: mongoose.Types.ObjectId,
    sensorType: SensorType,
    limit: number,
    olderThan?: Date,
  ): Promise<AnalysisInput[]>;
}

/**
 * Bir stratejinin anomali tespitinde döndürdüğü sonuç.
 */
export interface AnalysisResult {
  alarmType: AlarmType;
  severity: AlarmSeverity;
  description: string;
  metadata?: Record<string, unknown>;
}

/**
 * Strategy Pattern: Tüm analiz algoritmalarının uyguladığı sözleşme.
 *
 * Open-Closed Principle:
 *  - Yeni algoritma eklemek için bu interface'i implement et
 *  - Mevcut kodu değiştirme
 */
export interface AnalysisStrategy {
  /** Strateji adı (loglarda ve alarm metadata'sında görünür). */
  readonly name: string;

  /**
   * Bu strateji verilen sensör tipiyle ilgili mi?
   * Registry, ilgisiz okumalarda analyze çağırmaz.
   */
  appliesTo(sensorType: SensorType): boolean;

  /**
   * Okumayı analiz et. Anomali yoksa null dön.
   * Bu metod **async** olabilir (context.fetchRecentReadings için).
   */
  analyze(
    input: AnalysisInput,
    context: AnalysisContext,
  ): Promise<AnalysisResult | null>;
}
