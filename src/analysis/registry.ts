import { logger } from '../utils/logger.js';
import { FallDetectionStrategy } from './strategies/fallDetection.js';
import { InactivityDetectionStrategy } from './strategies/inactivityDetection.js';
import type {
  AnalysisStrategy,
  AnalysisInput,
  AnalysisContext,
  AnalysisResult,
} from './types.js';

/**
 * Analysis Registry
 *
 * Tüm analiz stratejilerini tutar. Bir okuma geldiğinde ilgili
 * stratejileri çalıştırır ve sonuçları toplar.
 *
 * Yeni strateji eklemek için:
 *   registry.register(new MyNewStrategy());
 */
export class AnalysisRegistry {
  private strategies: AnalysisStrategy[] = [];

  register(strategy: AnalysisStrategy): void {
    this.strategies.push(strategy);
    logger.info(
      { strategy: strategy.name },
      'Analysis strategy registered',
    );
  }

  /**
   * Bir okumayı tüm uygulanabilir stratejilerle analiz et.
   * Her strateji bağımsız çalışır; biri hata verirse diğerleri etkilenmez.
   */
  async analyze(
    input: AnalysisInput,
    context: AnalysisContext,
  ): Promise<AnalysisResult[]> {
    const applicable = this.strategies.filter((s) =>
      s.appliesTo(input.sensorType),
    );

    const results = await Promise.allSettled(
      applicable.map((s) => s.analyze(input, context)),
    );

    const anomalies: AnalysisResult[] = [];
    for (let i = 0; i < results.length; i++) {
      const r = results[i]!;
      const strategyName = applicable[i]!.name;

      if (r.status === 'rejected') {
        logger.error(
          { strategy: strategyName, err: r.reason },
          'Analysis strategy threw an error',
        );
        continue;
      }
      if (r.value !== null) {
        anomalies.push(r.value);
      }
    }
    return anomalies;
  }

  /** Test/teardown: tüm stratejileri sil. */
  clear(): void {
    this.strategies = [];
  }

  /** Kayıtlı strateji sayısı. */
  size(): number {
    return this.strategies.length;
  }
}

/**
 * Uygulama genelinde tek paylaşılan registry.
 * Bootstrap zamanında defaultları kaydet.
 */
export const analysisRegistry = new AnalysisRegistry();

/**
 * Default stratejileri kaydet. Server başlangıcında çağrılır.
 */
export function registerDefaultStrategies(): void {
  // Halihazırda kayıtlıysa tekrar kaydetme (test re-init sırasında)
  if (analysisRegistry.size() > 0) return;
  analysisRegistry.register(new FallDetectionStrategy());
  analysisRegistry.register(new InactivityDetectionStrategy());
}
