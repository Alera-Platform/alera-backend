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
 * Düşme Tespit Stratejisi (Fall Detection) — ÇOK FAZLI DOĞRULAMA
 *
 * GERÇEK DÜŞMENİN FİZİKSEL İMZASI (literatür: SisFall, MobiFall):
 *   1. SERBEST DÜŞÜŞ: kısa süre |a| yerçekiminin ALTINA düşer (→ 0'a yakın)
 *   2. DARBE: ani yüksek tepe (|a| >> yerçekimi)
 *   3. SONRASI: darbe sonrası göreli hareketsizlik (kişi yerde)
 *
 * ALGORİTMA:
 *   Bir okuma darbe eşiğini aştığında, o okumadan ÖNCEKİ kısa pencereye
 *   bakılır. Aşağıdaki kanıtlar puanlanır:
 *     - Serbest düşüş kanıtı: pencerede |a| < FREE_FALL_THRESHOLD görüldü mü?
 *     - Darbe şiddeti: tepe ne kadar yüksek?
 *   Serbest düşüş + darbe BİRLİKTE görülürse güçlü düşme sinyali (kritik).
 *   Yalnız çok yüksek darbe (serbest düşüş yok) → olası düşme (yüksek).
 *   Düşük tepe + serbest düşüş yok → ALARM YOK (false-positive elenir).
 *
 * Bu, hem yumuşak düşmeleri (serbest düşüş imzasıyla) yakalar hem de
 * gündelik hareketleri (serbest düşüş yok + orta tepe) eler.
 */
export class FallDetectionStrategy implements AnalysisStrategy {
  readonly name = 'fall-detector';

  appliesTo(sensorType: SensorType): boolean {
    return sensorType === SENSOR_TYPES.ACCELEROMETER;
  }

  async analyze(
    input: AnalysisInput,
    context: AnalysisContext,
  ): Promise<AnalysisResult | null> {
    if (input.sensorType !== SENSOR_TYPES.ACCELEROMETER) return null;

    const accel = input.data as { x: number; y: number; z: number };
    const mag = magnitude3D(accel);

    // Aşama 0: Bu okuma darbe eşiğini aşmıyorsa düşme yok.
    // (Hareketsizlik ayrı strateji tarafından ele alınır.)
    if (mag < env.FALL_MAGNITUDE_THRESHOLD) {
      return null;
    }

    // Aşama 1: Darbe öncesi kısa pencereyi çek (serbest düşüş kanıtı için).
    const preWindow = await context.fetchRecentReadings(
      input.deviceId,
      SENSOR_TYPES.ACCELEROMETER,
      env.FALL_PRE_IMPACT_WINDOW,
      input.timestamp,
    );

    const preMags = preWindow.map((r) =>
      magnitude3D(r.data as { x: number; y: number; z: number }),
    );

    // Serbest düşüş kanıtı: darbe öncesi pencerede yerçekiminin belirgin
    // altına inen bir okuma var mı? (serbest düşüşte |a| → 0)
    const minPreMag = preMags.length > 0 ? Math.min(...preMags) : null;
    const hadFreeFall =
      minPreMag !== null && minPreMag < env.FALL_FREE_FALL_THRESHOLD;

    // Darbe öncesi hareketlilik: pencere tamamen sabitse (örn. cihaz masada
    // dururken biri masaya vurduysa) bu gerçek düşme değildir.
    const preVariance = preMags.length >= 2 ? variance(preMags) : 0;
    const wasMoving = preVariance > env.FALL_PRE_MOTION_MIN_VARIANCE;

    const gForce = mag / 9.81;
    const isHighImpact = mag >= env.FALL_CRITICAL_THRESHOLD;

    // --- KARAR MANTIĞI (Faz 1: daha az hassas, daha güçlü kanıt) ---
    //
    // Bir düşme alarmı için DOĞRULAYICI KANIT şart. Tek bir yüksek ivme
    // okuması YETERLİ DEĞİL (telefonu sallamak, masaya bırakmak, çarpmak
    // bunu üretebilir). Bu, false-positive'leri elemenin anahtarıdır.

    // 1) GÜÇLÜ KANIT: serbest düşüş + darbe → gerçek düşme imzası.
    //    Serbest düşüş fazı gündelik hareketlerde GÖRÜLMEZ; bu yüzden
    //    en güvenilir ayırt edici. Kritik darbe ile birleşince yüksek
    //    güven; orta darbe ile yüksek (high) güven.
    if (hadFreeFall) {
      return this.buildResult(mag, gForce, accel, {
        confidence: isHighImpact ? 'high' : 'medium',
        freeFall: true,
        minPreMag,
        critical: isHighImpact,
      });
    }

    // 2) ORTA KANIT: serbest düşüş yakalanamadı AMA darbe KRİTİK eşiğin
    //    üstünde VE öncesinde belirgin hareket vardı. Kısa düşüşlerde
    //    serbest düşüş okuması (örnekleme aralığında) kaçabilir; yüksek
    //    darbe + hareketlilik yine de olası düşmeye işaret eder.
    //
    //    NOT: wasMoving şartı kritik — cihaz öncesinde SABİTSE (masada),
    //    bu bir çarpma/vurma olayıdır, düşme değil → elenir.
    if (isHighImpact && wasMoving) {
      return this.buildResult(mag, gForce, accel, {
        confidence: 'medium',
        freeFall: false,
        minPreMag,
        critical: false, // kritik değil — doğrulama gerektiren olası düşme
      });
    }

    // Aksi halde ALARM YOK. Gerçek düşme ya serbest düşüş
    // imzası ya da darbe öncesi hareket bağlamı taşır; ikisi de yoksa olay
    // güvenle düşme sayılamaz.
    logger.debug(
      {
        detector: this.name,
        deviceId: input.deviceId.toString(),
        stage: 'impact_without_evidence',
        magnitude: Number(mag.toFixed(2)),
        isHighImpact,
        hadFreeFall,
        wasMoving,
        minPreMag: minPreMag !== null ? Number(minPreMag.toFixed(2)) : null,
      },
      'Düşme: darbe eşiği aşıldı ama doğrulayıcı kanıt yok (false-positive elendi)',
    );
    return null;
  }

  private buildResult(
    mag: number,
    gForce: number,
    accel: { x: number; y: number; z: number },
    ctx: {
      confidence: 'low' | 'medium' | 'high';
      freeFall: boolean;
      minPreMag: number | null;
      critical: boolean;
    },
  ): AnalysisResult {
    const severity = ctx.critical
      ? ALARM_SEVERITIES.CRITICAL
      : ALARM_SEVERITIES.HIGH;

    logger.info(
      {
        detector: this.name,
        stage: 'detected',
        magnitude: Number(mag.toFixed(2)),
        gForce: Number(gForce.toFixed(2)),
        confidence: ctx.confidence,
        freeFall: ctx.freeFall,
        severity,
      },
      'Düşme TESPİT EDİLDİ',
    );

    const phaseDesc = ctx.freeFall
      ? 'serbest düşüş ardından darbe'
      : 'yüksek şiddetli darbe';

    const description =
      ctx.confidence === 'high'
        ? `Yüksek olasılıklı düşme algılandı (${phaseDesc}): ${mag.toFixed(1)} m/s² ` +
          `(${gForce.toFixed(1)}G). Acil kontrol gerekebilir.`
        : ctx.confidence === 'medium'
          ? `Olası düşme algılandı (${phaseDesc}): ${mag.toFixed(1)} m/s² ` +
            `(${gForce.toFixed(1)}G). Kontrol önerilir.`
          : `Şiddetli darbe algılandı: ${mag.toFixed(1)} m/s² ` +
            `(${gForce.toFixed(1)}G). Düşme olabilir, doğrulama gerekir.`;

    return {
      alarmType: ALARM_TYPES.FALL,
      severity,
      description,
      metadata: {
        algorithm: this.name,
        magnitude: Number(mag.toFixed(4)),
        gForce: Number(gForce.toFixed(2)),
        confidence: ctx.confidence,
        freeFallDetected: ctx.freeFall,
        minPreImpactMagnitude:
          ctx.minPreMag !== null ? Number(ctx.minPreMag.toFixed(4)) : null,
        threshold: env.FALL_MAGNITUDE_THRESHOLD,
        criticalThreshold: env.FALL_CRITICAL_THRESHOLD,
        axes: accel,
      },
    };
  }
}
