import mongoose from 'mongoose';
import { env } from './env.js';
import { logger } from '../utils/logger.js';

/**
 * MongoDB bağlantı durumu sabitleri (Mongoose readyState):
 *  0 = disconnected
 *  1 = connected
 *  2 = connecting
 *  3 = disconnecting
 */
export const DB_STATES = {
  DISCONNECTED: 0,
  CONNECTED: 1,
  CONNECTING: 2,
  DISCONNECTING: 3,
} as const;

/**
 * Mongoose bağlantı olaylarını logger'a bağla.
 * Sadece bir kez çağrılmalı.
 */
function attachConnectionListeners(): void {
  const connection = mongoose.connection;

  connection.on('connected', () => {
    logger.info('MongoDB connection established');
  });

  connection.on('error', (err) => {
    logger.error({ err }, 'MongoDB connection error');
  });

  connection.on('disconnected', () => {
    logger.warn('MongoDB connection closed');
  });

  connection.on('reconnected', () => {
    logger.info('MongoDB connection re-established');
  });
}

/**
 * MongoDB'ye bağlan. Tek seferlik çağrılır (uygulama başlangıcında).
 */
export async function connectDatabase(): Promise<void> {
  attachConnectionListeners();

  // Mongoose ayarları
  mongoose.set('strictQuery', true);

  try {
    await mongoose.connect(env.MONGODB_URI, {
      serverSelectionTimeoutMS: 10_000, // 10 sn içinde bağlanamazsa pes et
    });
  } catch (err) {
    logger.fatal({ err }, 'MongoDB connection failed, shutting down');
    process.exit(1);
  }
}

/**
 * Bağlantıyı düzgün şekilde kapat (graceful shutdown için).
 */
export async function disconnectDatabase(): Promise<void> {
  if (mongoose.connection.readyState !== DB_STATES.DISCONNECTED) {
    await mongoose.disconnect();
    logger.info('MongoDB connection terminated');
  }
}

/**
 * Bağlantı durumunu kontrol amaçlı döner (health endpoint için).
 */
export function getDatabaseStatus(): {
  state: number;
  stateLabel: string;
  host: string;
} {
  const labels: Record<number, string> = {
    0: 'disconnected',
    1: 'connected',
    2: 'connecting',
    3: 'disconnecting',
  };

  return {
    state: mongoose.connection.readyState,
    stateLabel: labels[mongoose.connection.readyState] ?? 'unknown',
    host: mongoose.connection.host ?? 'n/a',
  };
}
