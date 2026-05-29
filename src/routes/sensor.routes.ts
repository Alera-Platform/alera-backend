import { Router } from 'express';
import * as sensorController from '../controllers/sensor.controller.js';
import { authenticate } from '../middleware/authenticate.js';
import { validate } from '../middleware/validate.js';
import {
  ingestReadingsBodySchema,
  listReadingsQuerySchema,
} from '../validators/sensor.validators.js';
import { objectIdSchema } from '../validators/device.validators.js';
import { z } from 'zod';

const router = Router();

router.use(authenticate);

/**
 * @swagger
 * /api/sensor-readings:
 *   post:
 *     summary: Sensör verisi gönder (tek veya batch)
 *     tags: [Sensor Readings]
 *     security: [{ bearerAuth: [] }]
 *     description: >
 *       Tek okuma veya batch (çoklu okuma) kabul eder.
 *       Gönderilen veriler otomatik olarak analiz pipeline'ına iletilir.
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required: [deviceId]
 *             properties:
 *               deviceId: { type: string }
 *               sensorType: { type: string, enum: [accelerometer, gyroscope, gps, battery] }
 *               data: { type: object }
 *               readings:
 *                 type: array
 *                 items: { type: object }
 *     responses:
 *       201: { description: Veri kaydedildi }
 *       400: { description: Doğrulama hatası }
 *   get:
 *     summary: Sensör verilerini sorgula
 *     tags: [Sensor Readings]
 *     security: [{ bearerAuth: [] }]
 *     parameters:
 *       - { in: query, name: deviceId, schema: { type: string } }
 *       - { in: query, name: sensorType, schema: { type: string } }
 *       - { in: query, name: from, schema: { type: string, format: date-time } }
 *       - { in: query, name: to, schema: { type: string, format: date-time } }
 *       - { in: query, name: limit, schema: { type: integer } }
 *     responses:
 *       200: { description: Sensör verisi listesi }
 */

router.post(
  '/',
  validate(ingestReadingsBodySchema),
  sensorController.ingest,
);

router.get(
  '/',
  validate(listReadingsQuerySchema, 'query'),
  sensorController.list,
);

router.get(
  '/devices/:deviceId/latest',
  validate(z.object({ deviceId: objectIdSchema }), 'params'),
  sensorController.latestForDevice,
);

export default router;
