import type { Socket } from 'socket.io';
import { verifyToken } from '../services/auth.service.js';
import { logger } from '../utils/logger.js';
import type {
  ServerToClientEvents,
  ClientToServerEvents,
  InterServerEvents,
  SocketData,
} from '../types/socket.js';

export type AppSocket = Socket<
  ClientToServerEvents,
  ServerToClientEvents,
  InterServerEvents,
  SocketData
>;

/**
 * Authorization değerinden Bearer token'ı çıkar.
 *
 * İki kaynaktan token kabul edilir:
 *  1. socket.handshake.auth.token   (önerilen — socket.io standardı)
 *  2. socket.handshake.headers.authorization  (HTTP Bearer ile uyum)
 *
 * Format: "Bearer <token>" veya doğrudan "<token>"
 */
function extractToken(socket: AppSocket): string | null {
  const auth = socket.handshake.auth as { token?: string } | undefined;
  const fromAuth = auth?.token;
  if (typeof fromAuth === 'string' && fromAuth.length > 0) {
    return fromAuth.startsWith('Bearer ') ? fromAuth.slice(7) : fromAuth;
  }

  const headerAuth = socket.handshake.headers.authorization;
  if (typeof headerAuth === 'string' && headerAuth.startsWith('Bearer ')) {
    return headerAuth.slice(7);
  }

  return null;
}

/**
 * Socket.IO connection middleware.
 *
 * Handshake aşamasında JWT'yi doğrular.
 * Geçersiz token = bağlantı reddi (WebSocket bile açılmaz).
 * Başarılıysa socket.data.user doldurulur.
 *
 * Kullanım:
 *   io.use(authenticateSocket);
 */
export function authenticateSocket(
  socket: AppSocket,
  next: (err?: Error) => void,
): void {
  const token = extractToken(socket);

  if (!token) {
    logger.debug({ socketId: socket.id }, 'Socket auth failed: no token');
    return next(new Error('Authentication required'));
  }

  const payload = verifyToken(token);
  if (!payload) {
    logger.debug({ socketId: socket.id }, 'Socket auth failed: invalid token');
    return next(new Error('Invalid or expired token'));
  }

  socket.data.user = {
    id: payload.sub,
    role: payload.role,
  };

  next();
}
