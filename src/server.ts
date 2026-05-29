import { createServer, type Server as HttpServer } from 'node:http';
import { createApp } from './app.js';
import { connectDatabase, disconnectDatabase } from './config/database.js';
import { env } from './config/env.js';
import { logger } from './utils/logger.js';
import { initializeAnalysisPipeline } from './events/analysisEventBus.js';
import { initSocketServer } from './sockets/socketServer.js';

/**
 * Uygulamayı başlat:
 * 1. DB'ye bağlan
 * 2. Analiz pipeline'ı başlat
 * 3. HTTP server oluştur (Express)
 * 4. Socket.IO'yu aynı HTTP server'a bağla
 * 5. Dinlemeye başla
 * 6. Graceful shutdown sinyallerini dinle
 *
 * Bu dosya sadece "yaşam döngüsü" yönetir; iş mantığı içermez.
 */
async function bootstrap(): Promise<void> {
  // 1) Veritabanına bağlan (başarısız olursa süreç sonlanır)
  await connectDatabase();

  // 2) Analiz pipeline'ı başlat (strateji kayıtları)
  initializeAnalysisPipeline();

  // 3) Express app + HTTP server
  // Socket.IO'nun aynı server'ı paylaşması için createServer manuel kullanılır.
  const app = createApp();
  const httpServer: HttpServer = createServer(app);

  // 4) Socket.IO'yu bağla
  const io = initSocketServer(httpServer);

  // 5) Dinlemeye başla
  httpServer.listen(env.PORT, () => {
    logger.info(
      {
        port: env.PORT,
        env: env.NODE_ENV,
        nodeVersion: process.version,
      },
      `Server listening on http://localhost:${env.PORT}`,
    );
  });

  // 6) Graceful shutdown
  const shutdown = async (signal: string): Promise<void> => {
    logger.info({ signal }, 'Shutdown signal received, releasing resources');

    // 30 sn içinde temiz kapanamazsa zorla çık (asılı kalmayı önle)
    const forceExitTimer = setTimeout(() => {
      logger.fatal('Graceful shutdown timed out, forcing exit');
      process.exit(1);
    }, 30_000);

    forceExitTimer.unref(); // event loop'u canlı tutmasın

    try {
      // Önce Socket.IO'yu kapat (mevcut bağlantıları bitir)
      await new Promise<void>((resolve) => {
        io.close(() => resolve());
      });
      logger.info('Socket.IO server closed');

      // Sonra HTTP server'ı kapat
      await new Promise<void>((resolve, reject) => {
        httpServer.close((err) => (err ? reject(err) : resolve()));
      });
      logger.info('HTTP server closed');

      // En son DB bağlantısı
      await disconnectDatabase();

      logger.info('Clean shutdown completed');
      process.exit(0);
    } catch (err) {
      logger.error({ err }, 'Error during shutdown');
      process.exit(1);
    }
  };

  // Sinyalleri dinle
  process.on('SIGTERM', () => void shutdown('SIGTERM'));
  process.on('SIGINT', () => void shutdown('SIGINT'));

  // Yakalanmamış hatalar — son çare
  process.on('uncaughtException', (err) => {
    logger.fatal({ err }, 'Uncaught exception');
    void shutdown('uncaughtException');
  });

  process.on('unhandledRejection', (reason) => {
    logger.fatal({ reason }, 'Unhandled promise rejection');
    void shutdown('unhandledRejection');
  });
}

// Uygulamayı başlat
bootstrap().catch((err) => {
  logger.fatal({ err }, 'Bootstrap failed');
  process.exit(1);
});
