import { Server as SocketIOServer } from 'socket.io';
import type { Server as HttpServer } from 'node:http';
import mongoose from 'mongoose';
import { Device } from '../models/Device.model.js';
import { authenticateSocket, type AppSocket } from './authenticateSocket.js';
import { logger } from '../utils/logger.js';
import { env } from '../config/env.js';
import { ROLES } from '../types/auth.js';
import type {
  ServerToClientEvents,
  ClientToServerEvents,
  InterServerEvents,
  SocketData,
} from '../types/socket.js';

export type AppIoServer = SocketIOServer<
  ClientToServerEvents,
  ServerToClientEvents,
  InterServerEvents,
  SocketData
>;

let ioInstance: AppIoServer | null = null;

/**
 * Tek bir Socket.IO server instance'ı (singleton).
 * server.ts başlangıçta initSocketServer çağırır;
 * broadcaster.ts ve diğer modüller getIo() ile alır.
 */
export function getIo(): AppIoServer {
  if (!ioInstance) {
    throw new Error(
      'Socket.IO server not initialized. Call initSocketServer first.',
    );
  }
  return ioInstance;
}

/**
 * Socket.IO server'ı HTTP server'a bağla.
 *
 * Aynı HTTP server'ı paylaşır → tek port (varsayılan 3000).
 * CORS env'den okunan whitelist'le sınırlanır.
 *
 * Room mimarisi:
 *  - user:{userId}    → her kullanıcı kendi room'una otomatik girer
 *  - device:{deviceId} → kullanıcı device:subscribe ile cihaz odasına girer
 *  - admin             → admin rolündeki kullanıcılar
 */
export function initSocketServer(httpServer: HttpServer): AppIoServer {
  const io: AppIoServer = new SocketIOServer(httpServer, {
    cors: {
      origin: env.CORS_ORIGINS,
      credentials: true,
    },
    // Disconnect olduğunda 30 sn süre tanı (mobil ağ kesintileri için)
    connectionStateRecovery: {
      maxDisconnectionDuration: 30_000,
      skipMiddlewares: false,
    },
  });

  // Handshake'te JWT doğrulama
  io.use(authenticateSocket);

  io.on('connection', (socket) => handleConnection(socket));

  ioInstance = io;
  logger.info('Socket.IO server initialized');
  return io;
}

/**
 * Yeni bir client bağlandığında çalışır.
 */
function handleConnection(socket: AppSocket): void {
  const { id: userId, role } = socket.data.user;

  logger.info(
    { socketId: socket.id, userId, role },
    'Socket client connected',
  );

  // Kullanıcı kendi room'una otomatik girer
  void socket.join(`user:${userId}`);

  // Adminse admin room'una da girer
  if (role === ROLES.ADMIN) {
    void socket.join('admin');
  }

  // === Client → Server: cihaz aboneliği ===
  socket.on('device:subscribe', async (payload, ack) => {
    try {
      if (!mongoose.Types.ObjectId.isValid(payload.deviceId)) {
        ack?.({ success: false, error: 'Geçersiz cihaz ID' });
        return;
      }

      // Ownership kontrolü
      const device = await Device.findById(payload.deviceId);
      if (!device) {
        ack?.({ success: false, error: 'Cihaz bulunamadı' });
        return;
      }

      const isOwner = device.ownerId.toString() === userId;
      const isAdmin = role === ROLES.ADMIN;
      if (!isOwner && !isAdmin) {
        ack?.({ success: false, error: 'Cihaza erişim yetkiniz yok' });
        return;
      }

      void socket.join(`device:${payload.deviceId}`);
      logger.debug(
        { socketId: socket.id, deviceId: payload.deviceId },
        'Socket subscribed to device room',
      );
      ack?.({ success: true });
    } catch (err) {
      logger.error({ err }, 'device:subscribe handler error');
      ack?.({ success: false, error: 'İç sunucu hatası' });
    }
  });

  socket.on('device:unsubscribe', (payload, ack) => {
    void socket.leave(`device:${payload.deviceId}`);
    ack?.({ success: true });
  });

  // === Ping/pong (basit canlılık testi) ===
  socket.on('ping', (ack) => {
    ack?.({ pong: true, serverTime: new Date().toISOString() });
  });

  // === Disconnect ===
  socket.on('disconnect', (reason) => {
    logger.info(
      { socketId: socket.id, userId, reason },
      'Socket client disconnected',
    );
  });

  // === Hata yakalama ===
  socket.on('error', (err) => {
    logger.error({ socketId: socket.id, err }, 'Socket error');
  });
}
