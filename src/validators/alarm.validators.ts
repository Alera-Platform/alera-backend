import { z } from 'zod';
import {
  ALL_ALARM_TYPES,
  ALL_ALARM_SEVERITIES,
  ALL_ALARM_STATUSES,
} from '../types/alarm.js';
import { objectIdSchema } from './device.validators.js';

export const listAlarmsQuerySchema = z
  .object({
    status: z.enum(ALL_ALARM_STATUSES as [string, ...string[]]).optional(),
    type: z.enum(ALL_ALARM_TYPES as [string, ...string[]]).optional(),
    severity: z.enum(ALL_ALARM_SEVERITIES as [string, ...string[]]).optional(),
    deviceId: objectIdSchema.optional(),
    from: z.coerce.date().optional(),
    to: z.coerce.date().optional(),
    limit: z.coerce.number().int().min(1).max(200).default(50),
    skip: z.coerce.number().int().min(0).default(0),
  })
  .refine(
    (q) => !(q.from && q.to) || q.from <= q.to,
    { message: 'from tarihi to tarihinden büyük olamaz', path: ['from'] },
  );

export const alarmIdParamSchema = z.object({
  id: objectIdSchema,
});

/**
 * Durum güncelleme: sadece acknowledge ve resolve dışarıdan istenebilir.
 * 'open' dışarıdan set edilemez (sistem-içi başlangıç).
 */
export const updateAlarmStatusBodySchema = z.object({
  status: z.enum(['acknowledged', 'resolved']),
});

export type ListAlarmsQuery = z.infer<typeof listAlarmsQuerySchema>;
export type UpdateAlarmStatusBody = z.infer<typeof updateAlarmStatusBodySchema>;
