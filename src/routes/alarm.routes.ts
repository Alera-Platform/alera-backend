import { Router } from 'express';
import * as alarmController from '../controllers/alarm.controller.js';
import { authenticate } from '../middleware/authenticate.js';
import { validate } from '../middleware/validate.js';
import {
  listAlarmsQuerySchema,
  alarmIdParamSchema,
  updateAlarmStatusBodySchema,
} from '../validators/alarm.validators.js';

const router = Router();

router.use(authenticate);

/**
 * @swagger
 * /api/alarms:
 *   get:
 *     summary: Alarmları listele
 *     tags: [Alarms]
 *     security: [{ bearerAuth: [] }]
 *     parameters:
 *       - { in: query, name: status, schema: { type: string, enum: [open, acknowledged, resolved] } }
 *       - { in: query, name: type, schema: { type: string, enum: [fall, inactivity, anomaly] } }
 *       - { in: query, name: severity, schema: { type: string } }
 *     responses:
 *       200: { description: Alarm listesi }
 *
 * /api/alarms/{id}:
 *   get:
 *     summary: Tek alarm getir
 *     tags: [Alarms]
 *     security: [{ bearerAuth: [] }]
 *     parameters:
 *       - { in: path, name: id, required: true, schema: { type: string } }
 *     responses:
 *       200: { description: Alarm detayı }
 *       404: { description: Alarm bulunamadı }
 *   delete:
 *     summary: Alarm sil
 *     tags: [Alarms]
 *     security: [{ bearerAuth: [] }]
 *     parameters:
 *       - { in: path, name: id, required: true, schema: { type: string } }
 *     responses:
 *       204: { description: Alarm silindi }
 *
 * /api/alarms/{id}/status:
 *   patch:
 *     summary: Alarm durumunu güncelle
 *     tags: [Alarms]
 *     security: [{ bearerAuth: [] }]
 *     parameters:
 *       - { in: path, name: id, required: true, schema: { type: string } }
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required: [status]
 *             properties:
 *               status: { type: string, enum: [acknowledged, resolved] }
 *     responses:
 *       200: { description: Durum güncellendi }
 */

router.get(
  '/',
  validate(listAlarmsQuerySchema, 'query'),
  alarmController.list,
);

router.get(
  '/:id',
  validate(alarmIdParamSchema, 'params'),
  alarmController.getOne,
);

/**
 * PATCH /api/alarms/:id/status
 * Body: { status: 'acknowledged' | 'resolved' }
 */
router.patch(
  '/:id/status',
  validate(alarmIdParamSchema, 'params'),
  validate(updateAlarmStatusBodySchema),
  alarmController.updateStatus,
);

router.delete(
  '/:id',
  validate(alarmIdParamSchema, 'params'),
  alarmController.remove,
);

export default router;
