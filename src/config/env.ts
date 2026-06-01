import 'dotenv/config';
import { z } from 'zod';

/**
 * Ortam değişkenleri şeması.
 * Uygulama başlamadan önce zorunlu değişkenlerin varlığı ve tipi doğrulanır.
 * Eksik veya hatalı değişken varsa süreç fail-fast şekilde sonlanır.
 */
const envSchema = z.object({
  NODE_ENV: z
    .enum(['development', 'production', 'test'])
    .default('development'),

  PORT: z.coerce.number().int().positive().default(3000),

  MONGODB_URI: z
    .string()
    .min(1, 'MONGODB_URI boş olamaz')
    .refine(
      (val) => val.startsWith('mongodb://') || val.startsWith('mongodb+srv://'),
      { message: 'MONGODB_URI geçerli bir MongoDB bağlantı dizesi olmalıdır' },
    ),

  LOG_LEVEL: z
    .enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent'])
    .default('info'),

  CORS_ORIGINS: z
    .string()
    .default('http://localhost:5173')
    .transform((val) =>
      val
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean),
    ),

  JWT_SECRET: z
    .string()
    .min(32, 'JWT_SECRET en az 32 karakter olmalıdır (güvenlik)'),

  JWT_EXPIRES_IN: z.string().default('1d'),

  BCRYPT_ROUNDS: z.coerce.number().int().min(4).max(15).default(10),

  // ===== Analiz Motoru Eşikleri =====
  // Bu değerler analiz stratejilerinin davranışını belirler.
  // Tek bir merkezde (burada) doğrulanır; stratejiler env objesinden okur.

  /** Düşme şüphesi için ivme büyüklüğü eşiği (m/s²). Yürüme ~12-15. */
  FALL_MAGNITUDE_THRESHOLD: z.coerce.number().positive().default(25),

  /** Kritik düşme için ivme büyüklüğü eşiği (m/s²). */
  FALL_CRITICAL_THRESHOLD: z.coerce.number().positive().default(40),

  /** Düşme öncesi serbest düşüş kanıtı için bakılacak okuma sayısı. */
  FALL_PRE_IMPACT_WINDOW: z.coerce.number().int().min(1).default(5),

  /** Serbest düşüş eşiği (m/s²): |a| bunun altına inerse serbest düşüş. */
  FALL_FREE_FALL_THRESHOLD: z.coerce.number().positive().default(6),

  /** Darbe öncesi minimum hareket varyansı (sabit zemine vurma elenir). */
  FALL_PRE_MOTION_MIN_VARIANCE: z.coerce.number().min(0).default(1),

  /**
   * Hareketsizlik analizi için pencere boyutu (okuma sayısı).
   *
   * KRİTİK HİZALAMA: Bu değer, MIN_WINDOW_MS zaman penceresini kapsayacak
   * KADAR BÜYÜK olmalıdır, yoksa zaman koşulu asla sağlanmaz ve alarm
   * HİÇ tetiklenmez.
   *
   * Hesap: ivmeölçer ~10Hz (ACCEL_INTERVAL_MS=100) → saniyede ~10 okuma.
   * 30 saniyelik pencere (MIN_WINDOW_MS) için en az 300 okuma gerekir.
   * Güvenli marjla 400 (≈40sn kapasite) seçildi: örnekleme hızındaki
   * küçük sapmalar veya kayıp okumalar zaman koşulunu bozmasın.
   *
   * Gerçek tetikleme yine MIN_WINDOW_MS (zaman) ve varyans koşullarına
   * bağlıdır; bu sayı yalnızca "yeterli veri çek" üst sınırıdır.
   */
  INACTIVITY_WINDOW_SIZE: z.coerce.number().int().min(2).default(400),

  /**
   * Hareketsizlik penceresinin kapsaması gereken minimum süre (ms).
   */
  INACTIVITY_MIN_WINDOW_MS: z.coerce.number().int().positive().default(20_000),

  /**
   * Bu değerin altındaki varyans hareketsizlik sayılır.
   *
   */
  INACTIVITY_VARIANCE_THRESHOLD: z.coerce.number().positive().default(0.25),

  /** Aynı cihaz+tip için iki alarm arasındaki minimum süre (ms) — spam önleme. */
  /**
   * Düşme alarmı cooldown'u (ms). Aynı cihaz+tip için iki alarm arası
   * minimum süre — spam (tek darbenin 5-10 okuması) önleme.
   */
  ALARM_COOLDOWN_MS: z.coerce.number().int().min(0).default(8_000),

  /**
   * Hareketsizlik alarmı için ayrı (daha uzun) cooldown.
   * Düşme anlık bir olaydır; hareketsizlik ise SÜREKLİ bir durumdur.
   * Sabit kalan bir cihaz her pencerede yeniden tetiklenir — bu yüzden
   * hareketsizlik alarmının tekrarı, pencere süresiyle uyumlu daha uzun
   * bir aralıkta olmalı (varsayılan: pencere + pay).
   */
  INACTIVITY_COOLDOWN_MS: z.coerce.number().int().min(0).default(60_000),
}).refine(
  (data) => data.FALL_CRITICAL_THRESHOLD > data.FALL_MAGNITUDE_THRESHOLD,
  {
    message:
      'FALL_CRITICAL_THRESHOLD, FALL_MAGNITUDE_THRESHOLD değerinden büyük olmalıdır',
    path: ['FALL_CRITICAL_THRESHOLD'],
  },
);

/**
 * Şemayı process.env üzerinde çalıştır.
 * Hata varsa anlaşılır mesajla çık.
 */
const parsed = envSchema.safeParse(process.env);

if (!parsed.success) {
  // eslint-disable-next-line no-console
  console.error('Invalid environment variables:');
  // eslint-disable-next-line no-console
  console.error(parsed.error.flatten().fieldErrors);
  process.exit(1);
}

export const env = parsed.data;

export type Env = typeof env;
