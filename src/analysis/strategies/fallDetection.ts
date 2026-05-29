import { SENSOR_TYPES, type SensorType } from '../../types/sensor.js';
import { ALARM_TYPES, ALARM_SEVERITIES } from '../../types/alarm.js';
import { magnitude3D } from '../utils.js';
import { env } from '../../config/env.js';
import type {
  AnalysisStrategy,
  AnalysisInput,
  AnalysisResult,
} from '../types.js';

/**
 * Düşme Tespit Stratejisi (Fall Detection)
 *
 * MANTIK:
 *  - Toplam ivme büyüklüğü (|a|) belirlenen eşiği aşarsa → düşme şüphesi
 *  - Eşikler config/env üzerinden ayarlanır (merkezi, doğrulanmış)
 *
 * REFERANS DEĞERLER:
 *  - Durağan cihaz:     |a| ≈ 9.81 m/s² (sadece yerçekimi)
 *  - Normal yürüme:     |a| ≈ 12-18 m/s²
 *  - Koşma/zıplama:     |a| ≈ 20-25 m/s²
 *  - Düşme darbesi:     |a| > 25 m/s² (eşik), şiddetli > 40 m/s²
 *
 * Bu strateji darbe fazını (impact) yakalar. Tam bir düşme örüntüsü
 * (serbest düşüş → darbe → hareketsizlik) state machine gerektirir;
 * darbe-eşiği yaklaşımı öğrenci projesi kapsamı için yeterli ve
 * yorumlanabilir bir sonuç üretir.
 */
export class FallDetectionStrategy implements AnalysisStrategy {
  readonly name = 'fall-detector';

  appliesTo(sensorType: SensorType): boolean {
    return sensorType === SENSOR_TYPES.ACCELEROMETER;
  }

  async analyze(input: AnalysisInput): Promise<AnalysisResult | null> {
    if (input.sensorType !== SENSOR_TYPES.ACCELEROMETER) return null;

    const accel = input.data as { x: number; y: number; z: number };
    const mag = magnitude3D(accel);

    if (mag < env.FALL_MAGNITUDE_THRESHOLD) {
      return null;
    }

    const isCritical = mag >= env.FALL_CRITICAL_THRESHOLD;
    const severity = isCritical
      ? ALARM_SEVERITIES.CRITICAL
      : ALARM_SEVERITIES.HIGH;

    // Yerçekiminin kaç katı — son kullanıcı için sezgisel bir ölçü
    const gForce = mag / 9.81;

    // İnsan-okunur, yorumlanabilir açıklama
    const description = isCritical
      ? `Şiddetli düşme darbesi algılandı: ${mag.toFixed(1)} m/s² ` +
        `(${gForce.toFixed(1)}G). Acil kontrol gerekebilir.`
      : `Olası düşme algılandı: ${mag.toFixed(1)} m/s² ` +
        `(${gForce.toFixed(1)}G), normal hareket eşiğinin üzerinde.`;

    return {
      alarmType: ALARM_TYPES.FALL,
      severity,
      description,
      metadata: {
        algorithm: this.name,
        magnitude: Number(mag.toFixed(4)),
        gForce: Number(gForce.toFixed(2)),
        threshold: env.FALL_MAGNITUDE_THRESHOLD,
        criticalThreshold: env.FALL_CRITICAL_THRESHOLD,
        axes: accel,
      },
    };
  }
}
