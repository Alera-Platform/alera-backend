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

  /** Hareketsizlik analizi için pencere boyutu (okuma sayısı). */
  INACTIVITY_WINDOW_SIZE: z.coerce.number().int().min(2).default(30),

  /** Hareketsizlik penceresinin kapsaması gereken minimum süre (ms). */
  INACTIVITY_MIN_WINDOW_MS: z.coerce.number().int().positive().default(30_000),

  /** Bu değerin altındaki varyans hareketsizlik sayılır. */
  INACTIVITY_VARIANCE_THRESHOLD: z.coerce.number().positive().default(0.1),

  /** Aynı cihaz+tip için iki alarm arasındaki minimum süre (ms) — spam önleme. */
  ALARM_COOLDOWN_MS: z.coerce.number().int().min(0).default(15_000),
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
