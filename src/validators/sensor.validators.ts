import { z } from 'zod';
import { SENSOR_TYPES, ALL_SENSOR_TYPES } from '../types/sensor.js';
import { objectIdSchema } from './device.validators.js';

/**
 * Her sensör tipi için ayrı veri şeması.
 * Zod discriminated union ile birleştirilecek.
 */

const accelerometerDataSchema = z.object({
  x: z.number().finite(),
  y: z.number().finite(),
  z: z.number().finite(),
});

const gyroscopeDataSchema = z.object({
  x: z.number().finite(),
  y: z.number().finite(),
  z: z.number().finite(),
});

const gpsDataSchema = z.object({
  lat: z.number().min(-90).max(90),
  lng: z.number().min(-180).max(180),
  alt: z.number().finite().optional(),
  accuracy: z.number().min(0).optional(),
});

const batteryDataSchema = z.object({
  level: z.number().min(0).max(100),
});

/**
 * Tek bir sensör okuması için discriminated union şeması.
 *
 * Avantajı: Zod, sensorType'a göre `data` alanını otomatik doğru şemaya
 * yönlendirir ve tip çıkarımı yapar.
 */
const singleReadingSchema = z.discriminatedUnion('sensorType', [
  z.object({
    sensorType: z.literal(SENSOR_TYPES.ACCELEROMETER),
    timestamp: z.coerce.date().optional(),
    data: accelerometerDataSchema,
  }),
  z.object({
    sensorType: z.literal(SENSOR_TYPES.GYROSCOPE),
    timestamp: z.coerce.date().optional(),
    data: gyroscopeDataSchema,
  }),
  z.object({
    sensorType: z.literal(SENSOR_TYPES.GPS),
    timestamp: z.coerce.date().optional(),
    data: gpsDataSchema,
  }),
  z.object({
    sensorType: z.literal(SENSOR_TYPES.BATTERY),
    timestamp: z.coerce.date().optional(),
    data: batteryDataSchema,
  }),
]);

/**
 * POST /api/sensor-readings body şeması.
 *
 * İki mod destekliyor:
 *  1. Tek okuma: { deviceId, sensorType, data, timestamp? }
 *  2. Batch: { deviceId, readings: [{ sensorType, data, timestamp? }, ...] }
 *
 * Batch, mobil cihazın çevrimdışı tamponladığı veriyi tek istekle göndermesini
 * sağlar (doküman bonus: "çevrimdışı veri tamponlama").
 */
export const ingestReadingsBodySchema = z.union([
  // Tek okuma
  z
    .object({
      deviceId: objectIdSchema,
    })
    .and(singleReadingSchema)
    .transform((data) => ({
      deviceId: data.deviceId,
      readings: [
        {
          sensorType: data.sensorType,
          data: data.data,
          timestamp: data.timestamp,
        },
      ],
    })),
  // Batch
  z.object({
    deviceId: objectIdSchema,
    readings: z
      .array(singleReadingSchema)
      .min(1, 'En az bir okuma içermelidir')
      .max(500, 'Tek istekte en fazla 500 okuma gönderilebilir'),
  }),
]);

/**
 * Sensor reading sorgulama query şeması.
 *
 * Örnekler:
 *   GET /api/sensor-readings?deviceId=...&sensorType=accelerometer&from=2026-01-01&to=2026-01-02
 *   GET /api/sensor-readings?limit=200
 */
export const listReadingsQuerySchema = z
  .object({
    deviceId: objectIdSchema.optional(),
    sensorType: z.enum(ALL_SENSOR_TYPES as [string, ...string[]]).optional(),
    from: z.coerce.date().optional(),
    to: z.coerce.date().optional(),
    limit: z.coerce.number().int().min(1).max(1000).default(100),
    skip: z.coerce.number().int().min(0).default(0),
    order: z.enum(['asc', 'desc']).default('desc'),
  })
  .refine(
    (q) => !(q.from && q.to) || q.from <= q.to,
    { message: 'from tarihi to tarihinden büyük olamaz', path: ['from'] },
  );

export type IngestReadingsBody = z.infer<typeof ingestReadingsBodySchema>;
export type ListReadingsQuery = z.infer<typeof listReadingsQuerySchema>;
