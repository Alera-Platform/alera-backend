import { Router } from 'express';
import * as deviceController from '../controllers/device.controller.js';
import { authenticate } from '../middleware/authenticate.js';
import { validate } from '../middleware/validate.js';
import {
  createDeviceBodySchema,
  updateDeviceBodySchema,
  deviceIdParamSchema,
  listDevicesQuerySchema,
} from '../validators/device.validators.js';

const router = Router();

// Tüm device endpoint'leri auth gerektirir
router.use(authenticate);

/**
 * @swagger
 * /api/devices:
 *   get:
 *     summary: Cihazları listele
 *     tags: [Devices]
 *     security: [{ bearerAuth: [] }]
 *     responses:
 *       200:
 *         description: Cihaz listesi
 *   post:
 *     summary: Yeni cihaz oluştur
 *     tags: [Devices]
 *     security: [{ bearerAuth: [] }]
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required: [name]
 *             properties:
 *               name: { type: string }
 *               platform: { type: string, enum: [android, ios, other] }
 *               model: { type: string }
 *     responses:
 *       201: { description: Cihaz oluşturuldu }
 *       409: { description: Aynı isimde cihaz var }
 *
 * /api/devices/{id}:
 *   get:
 *     summary: Tek cihaz getir
 *     tags: [Devices]
 *     security: [{ bearerAuth: [] }]
 *     parameters:
 *       - in: path
 *         name: id
 *         required: true
 *         schema: { type: string }
 *     responses:
 *       200: { description: Cihaz detayı }
 *       404: { description: Cihaz bulunamadı }
 *   patch:
 *     summary: Cihaz güncelle
 *     tags: [Devices]
 *     security: [{ bearerAuth: [] }]
 *     parameters:
 *       - in: path
 *         name: id
 *         required: true
 *         schema: { type: string }
 *     responses:
 *       200: { description: Cihaz güncellendi }
 *   delete:
 *     summary: Cihaz sil
 *     tags: [Devices]
 *     security: [{ bearerAuth: [] }]
 *     parameters:
 *       - in: path
 *         name: id
 *         required: true
 *         schema: { type: string }
 *     responses:
 *       204: { description: Cihaz silindi }
 */

router.get(
  '/',
  validate(listDevicesQuerySchema, 'query'),
  deviceController.list,
);

router.post(
  '/',
  validate(createDeviceBodySchema),
  deviceController.create,
);

// ÖNEMLI: '/status/fleet' statik yolu, '/:id' dinamik yolundan ÖNCE
// tanımlanmalı. Aksi halde Express 'status' kelimesini bir :id sanar.

/**
 * @swagger
 * /api/devices/status/fleet:
 *   get:
 *     summary: Tüm cihazların durum özeti
 *     tags: [Devices]
 *     security: [{ bearerAuth: [] }]
 *     description: >
 *       Kullanıcının tüm cihazları için yorumlanmış durum listesi:
 *       bağlantı durumu, aktivite (hareketli/durağan), açık alarmlar
 *       ve genel sağlık değerlendirmesi.
 *     responses:
 *       200: { description: Cihaz durum özeti listesi }
 *
 * /api/devices/{id}/status:
 *   get:
 *     summary: Tek cihazın yorumlanmış durumu
 *     tags: [Devices]
 *     security: [{ bearerAuth: [] }]
 *     description: >
 *       Ham sensör verisini anlamlı bir duruma çevirir: bağlantı
 *       (online/idle/offline), aktivite durumu, son ivme analizi,
 *       açık alarm sayısı ve genel sağlık (ok/attention/critical).
 *     parameters:
 *       - in: path
 *         name: id
 *         required: true
 *         schema: { type: string }
 *     responses:
 *       200: { description: Cihaz durum özeti }
 *       404: { description: Cihaz bulunamadı }
 */
router.get('/status/fleet', deviceController.fleetStatus);

router.get(
  '/:id',
  validate(deviceIdParamSchema, 'params'),
  deviceController.getOne,
);

router.get(
  '/:id/status',
  validate(deviceIdParamSchema, 'params'),
  deviceController.status,
);

router.patch(
  '/:id',
  validate(deviceIdParamSchema, 'params'),
  validate(updateDeviceBodySchema),
  deviceController.update,
);

router.delete(
  '/:id',
  validate(deviceIdParamSchema, 'params'),
  deviceController.remove,
);

export default router;
