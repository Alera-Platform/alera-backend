import { z } from 'zod';
import mongoose from 'mongoose';
import { ALL_DEVICE_PLATFORMS } from '../types/sensor.js';

/**
 * MongoDB ObjectId doğrulayıcı (route params için).
 */
export const objectIdSchema = z
  .string()
  .refine((val) => mongoose.Types.ObjectId.isValid(val), {
    message: 'Geçersiz ID formatı',
  });

const deviceNameSchema = z
  .string()
  .trim()
  .min(1, 'Cihaz adı boş olamaz')
  .max(64, 'Cihaz adı en fazla 64 karakter olabilir');

const deviceModelSchema = z
  .string()
  .trim()
  .max(128, 'Model en fazla 128 karakter olabilir')
  .optional();

export const createDeviceBodySchema = z.object({
  name: deviceNameSchema,
  platform: z.enum(ALL_DEVICE_PLATFORMS as [string, ...string[]]).optional(),
  model: deviceModelSchema,
});

export const updateDeviceBodySchema = z
  .object({
    name: deviceNameSchema.optional(),
    platform: z.enum(ALL_DEVICE_PLATFORMS as [string, ...string[]]).optional(),
    model: deviceModelSchema,
    active: z.boolean().optional(),
  })
  .refine((data) => Object.keys(data).length > 0, {
    message: 'En az bir alan güncellenmelidir',
  });

export const deviceIdParamSchema = z.object({
  id: objectIdSchema,
});

export const listDevicesQuerySchema = z.object({
  active: z
    .enum(['true', 'false'])
    .optional()
    .transform((v) => (v === undefined ? undefined : v === 'true')),
  limit: z.coerce.number().int().min(1).max(100).default(50),
  skip: z.coerce.number().int().min(0).default(0),
});

export type CreateDeviceBody = z.infer<typeof createDeviceBodySchema>;
export type UpdateDeviceBody = z.infer<typeof updateDeviceBodySchema>;
export type ListDevicesQuery = z.infer<typeof listDevicesQuerySchema>;
