import express, { type Express } from 'express';
import helmet from 'helmet';
import cors from 'cors';
import pinoHttp from 'pino-http';
import swaggerUi from 'swagger-ui-express';
import { env } from './config/env.js';
import { logger } from './utils/logger.js';
import { swaggerSpec } from './config/swagger.js';
import healthRoutes from './routes/health.routes.js';
import authRoutes from './routes/auth.routes.js';
import deviceRoutes from './routes/device.routes.js';
import sensorRoutes from './routes/sensor.routes.js';
import alarmRoutes from './routes/alarm.routes.js';
import { generalLimiter, sensorLimiter } from './middleware/rateLimiter.js';
import {
  errorHandler,
  notFoundHandler,
} from './middleware/errorHandler.js';

/**
 * Express uygulamasını oluştur ve middleware/route'ları bağla.
 *
 * Middleware sırası kritik:
 * 1. Güvenlik header'ları (helmet)
 * 2. CORS politikası
 * 3. Body parser (JSON + URL-encoded)
 * 4. HTTP request logger
 * 5. API dokümantasyonu (Swagger UI)
 * 6. Rate limiting (/api altında)
 * 7. Route'lar
 * 8. 404 handler
 * 9. Global error handler (en son)
 */
export function createApp(): Express {
  const app = express();

  // 1) Güvenlik header'ları
  // Swagger UI'ın çalışması için contentSecurityPolicy gevşetilir
  app.use(
    helmet({
      contentSecurityPolicy: false,
    }),
  );

  // 2) CORS — sadece env'de izin verilen origin'ler
  app.use(
    cors({
      origin: (origin, callback) => {
        if (!origin) return callback(null, true);
        if (env.CORS_ORIGINS.includes(origin)) return callback(null, true);
        return callback(new Error(`CORS: izin verilmeyen origin → ${origin}`));
      },
      credentials: true,
    }),
  );

  // 3) Body parser'lar
  app.use(express.json({ limit: '1mb' }));
  app.use(express.urlencoded({ extended: true, limit: '1mb' }));

  // 4) HTTP request logger
  app.use(
    pinoHttp({
      logger,
      customLogLevel: (req, res, err) => {
        if (err || res.statusCode >= 500) return 'error';
        if (res.statusCode >= 400) return 'warn';
        if (req.url === '/health') return 'debug';
        return 'info';
      },
    }),
  );

  // 5) API dokümantasyonu — Swagger UI
  app.use(
    '/api-docs',
    swaggerUi.serve,
    swaggerUi.setup(swaggerSpec, {
      customSiteTitle: 'Alera API Dokümantasyonu',
    }),
  );

  // 6) Rate limiting
  //
  // Sensör telemetrisi GENEL limiterdan MUAFTIR ve kendi (cihaz/kullanıcı
  // bazlı, yüksek tavanlı) limiterini kullanır. Bu sıralama önemlidir:
  // sensör limiter'ı genel '/api' kuralından ÖNCE bağlanır, böylece
  // sürekli telemetri akışı genel brute-force tavanına takılmaz.
  app.use('/api/sensor-readings', sensorLimiter);

  // Diğer tüm /api istekleri için genel tavan (CRUD, sorgu vb.)
  app.use('/api', generalLimiter);

  // 7) Route'lar
  app.use('/', healthRoutes);
  app.use('/api/auth', authRoutes);
  app.use('/api/devices', deviceRoutes);
  app.use('/api/sensor-readings', sensorRoutes);
  app.use('/api/alarms', alarmRoutes);

  // 8) 404 handler
  app.use(notFoundHandler);

  // 9) Global error handler (4 parametreli olmalı)
  app.use(errorHandler);

  return app;
}
