import { Router, type Request, type Response } from 'express';
import { getDatabaseStatus, DB_STATES } from '../config/database.js';

const router = Router();

/**
 * GET /
 *
 * API kök yolu — geliştirici/kullanıcı tarayıcıyla geldiğinde
 * neye baktığını anlasın diye basit bir bilgi yanıtı.
 */
router.get('/', (_req: Request, res: Response) => {
  res.status(200).json({
    success: true,
    name: 'Mobil Guvenlik ve Davranis Analizi Platformu - Backend API',
    version: '0.2.0',
    docs: '/api-docs',
    health: '/health',
    endpoints: {
      auth: '/api/auth',
      devices: '/api/devices',
      sensorReadings: '/api/sensor-readings',
      alarms: '/api/alarms',
    },
  });
});

/**
 * @swagger
 * /health:
 *   get:
 *     summary: Sistem sağlık kontrolü
 *     tags: [System]
 *     responses:
 *       200:
 *         description: Sistem sağlıklı (DB bağlı)
 *       503:
 *         description: Sistem bozuk (DB bağlı değil)
 */
router.get('/health', (_req: Request, res: Response) => {
  const dbStatus = getDatabaseStatus();
  const isHealthy = dbStatus.state === DB_STATES.CONNECTED;

  res.status(isHealthy ? 200 : 503).json({
    success: isHealthy,
    status: isHealthy ? 'healthy' : 'degraded',
    timestamp: new Date().toISOString(),
    uptime: process.uptime(),
    services: {
      database: dbStatus,
    },
  });
});

export default router;
