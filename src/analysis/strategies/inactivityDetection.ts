import { SENSOR_TYPES, type SensorType } from '../../types/sensor.js';
import { ALARM_TYPES, ALARM_SEVERITIES } from '../../types/alarm.js';
import { magnitude3D, variance } from '../utils.js';
import { env } from '../../config/env.js';
import { logger } from '../../utils/logger.js';
import type {
  AnalysisStrategy,
  AnalysisInput,
  AnalysisContext,
  AnalysisResult,
} from '../types.js';

/**
 * Hareketsizlik Tespit Stratejisi (Inactivity Detection)
 *
 * MANTIK:
 *  - Son N ivme okumasının magnitude'larının varyansı çok düşükse
 *    → cihaz hareketsiz (kişi yatıyor, baygın olabilir)
 *
 *  - Durağan cihaz: magnitude ≈ 9.81 (sabit), varyans ≈ 0
 *  - Hareketli cihaz: magnitude oynar, varyans yüksek
 *
 * ALGORİTMA:
 *  1. Bu okumayla birlikte son N okumayı al (context'ten)
 *  2. Pencere zamansal olarak yeterince geniş mi kontrol et
 *  3. Magnitude'ların varyansını hesapla
 *  4. Varyans eşiğin altındaysa → hareketsizlik alarmı
 *
 * EŞİKLER (config/env üzerinden, merkezi ve doğrulanmış):
 *  - INACTIVITY_WINDOW_SIZE: pencere kaç okuma içerir
 *  - INACTIVITY_MIN_WINDOW_MS: pencere kaç ms zaman dilimini kapsamalı
 *  - INACTIVITY_VARIANCE_THRESHOLD: bunun altı hareketsiz sayılır
 *
 * NOT: Pencere zamansal olarak kısaysa (örn. 30 okuma 100ms'ye sığmışsa)
 *      anlamlı sonuç vermez. Bu yüzden zaman aralığı da kontrol edilir.
 */
export class InactivityDetectionStrategy implements AnalysisStrategy {
  readonly name = 'inactivity-detector';

  appliesTo(sensorType: SensorType): boolean {
    return sensorType === SENSOR_TYPES.ACCELEROMETER;
  }

  async analyze(
    input: AnalysisInput,
    context: AnalysisContext,
  ): Promise<AnalysisResult | null> {
    if (input.sensorType !== SENSOR_TYPES.ACCELEROMETER) return null;

    const windowSize = env.INACTIVITY_WINDOW_SIZE;

    // Bu okumadan önceki okumaları çek (current = son okuma).
    // windowSize yeterince büyük seçilir ki MIN_WINDOW_MS zaman penceresini
    // kapsasın (örnekleme hızı × süre + marj).
    const previous = await context.fetchRecentReadings(
      input.deviceId,
      SENSOR_TYPES.ACCELEROMETER,
      windowSize - 1,
      input.timestamp,
    );

    // Mevcut okumayı da pencereye dahil et
    const window = [...previous, input];

    const oldest = window[0]!.timestamp.getTime();
    const newest = window[window.length - 1]!.timestamp.getTime();
    const spanMs = newest - oldest;

    // GÖZLEMLENEBİLİRLİK: her analiz denemesinin durumunu logla.
    // Test sırasında "neden alarm yok" sorusunu yanıtlanabilir kılar.
    // (debug seviyesi — production'da LOG_LEVEL=info ise görünmez)
    const deviceIdStr = input.deviceId.toString();

    // Pencere zamansal olarak yeterince geniş mi? (ASIL KRİTER)
    if (spanMs < env.INACTIVITY_MIN_WINDOW_MS) {
      logger.debug(
        {
          detector: this.name,
          deviceId: deviceIdStr,
          stage: 'span_too_short',
          spanMs,
          requiredMs: env.INACTIVITY_MIN_WINDOW_MS,
          windowReadings: window.length,
        },
        'Hareketsizlik: zaman penceresi henüz yeterli değil',
      );
      return null;
    }

    // Örnek yoğunluğu makul mü?
    const minSamples = Math.max(
      2,
      Math.floor(env.INACTIVITY_MIN_WINDOW_MS / 200),
    );
    if (window.length < minSamples) {
      logger.debug(
        {
          detector: this.name,
          deviceId: deviceIdStr,
          stage: 'too_few_samples',
          windowReadings: window.length,
          minSamples,
          spanMs,
        },
        'Hareketsizlik: zaman yeterli ama örnek sayısı düşük (sensör boşluğu?)',
      );
      return null;
    }

    // Magnitude'ları hesapla, varyansı bul
    const mags = window.map((r) =>
      magnitude3D(r.data as { x: number; y: number; z: number }),
    );
    const v = variance(mags);

    if (v >= env.INACTIVITY_VARIANCE_THRESHOLD) {
      logger.debug(
        {
          detector: this.name,
          deviceId: deviceIdStr,
          stage: 'variance_too_high',
          variance: Number(v.toFixed(6)),
          threshold: env.INACTIVITY_VARIANCE_THRESHOLD,
          spanMs,
          windowReadings: window.length,
        },
        'Hareketsizlik: varyans eşiğin üstünde (cihaz hareketli veya gürültülü)',
      );
      return null;
    }

    const durationSec = Math.round(spanMs / 1000);

    // BAŞARILI TESPİT — bilgi seviyesinde logla (her zaman görünür)
    logger.info(
      {
        detector: this.name,
        deviceId: deviceIdStr,
        stage: 'detected',
        variance: Number(v.toFixed(6)),
        threshold: env.INACTIVITY_VARIANCE_THRESHOLD,
        durationSec,
        windowReadings: window.length,
      },
      'Hareketsizlik TESPİT EDİLDİ',
    );

    return {
      alarmType: ALARM_TYPES.INACTIVITY,
      severity: ALARM_SEVERITIES.MEDIUM,
      description:
        `Uzun süreli hareketsizlik algılandı: yaklaşık ${durationSec} saniye ` +
        `boyunca cihaz neredeyse sabit kaldı. Kontrol edilmesi önerilir.`,
      metadata: {
        algorithm: this.name,
        windowSize: window.length,
        windowSpanMs: spanMs,
        durationSec,
        variance: Number(v.toFixed(6)),
        threshold: env.INACTIVITY_VARIANCE_THRESHOLD,
      },
    };
  }
}
