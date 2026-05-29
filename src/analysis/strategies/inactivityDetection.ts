import { SENSOR_TYPES, type SensorType } from '../../types/sensor.js';
import { ALARM_TYPES, ALARM_SEVERITIES } from '../../types/alarm.js';
import { magnitude3D, variance } from '../utils.js';
import { env } from '../../config/env.js';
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

    // Bu okumadan önceki N-1 okumayı çek (current = N. okuma)
    const previous = await context.fetchRecentReadings(
      input.deviceId,
      SENSOR_TYPES.ACCELEROMETER,
      windowSize - 1,
      input.timestamp,
    );

    // Mevcut okumayı da pencereye dahil et
    const window = [...previous, input];

    // Yeterli okuma yoksa → analiz yapma (graceful degradation)
    if (window.length < windowSize) return null;

    // Pencere zamansal olarak yeterince geniş mi?
    const oldest = window[0]!.timestamp.getTime();
    const newest = window[window.length - 1]!.timestamp.getTime();
    const spanMs = newest - oldest;

    if (spanMs < env.INACTIVITY_MIN_WINDOW_MS) return null;

    // Magnitude'ları hesapla, varyansı bul
    const mags = window.map((r) =>
      magnitude3D(r.data as { x: number; y: number; z: number }),
    );
    const v = variance(mags);

    if (v >= env.INACTIVITY_VARIANCE_THRESHOLD) return null;

    const durationSec = Math.round(spanMs / 1000);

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
