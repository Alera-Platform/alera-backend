import pino from 'pino';
import { env } from '../config/env.js';

/**
 * Merkezi logger instance.
 * - development: pino-pretty ile okunabilir çıktı
 * - production:  JSON formatı (log aggregator'lar için)
 *
 * Usage:
 *   logger.info({ userId }, 'user logged in');
 *   logger.error({ err }, 'unexpected error');
 */
export const logger = pino({
  level: env.LOG_LEVEL,
  base: undefined, // pid, hostname gibi alanları log'a ekleme
  timestamp: pino.stdTimeFunctions.isoTime,
  ...(env.NODE_ENV === 'development' && {
    transport: {
      target: 'pino-pretty',
      options: {
        colorize: true,
        translateTime: 'SYS:HH:MM:ss.l',
        ignore: 'pid,hostname',
      },
    },
  }),
});

export type Logger = typeof logger;
