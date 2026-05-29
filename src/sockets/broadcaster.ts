import { getIo } from './socketServer.js';
import { logger } from '../utils/logger.js';
import type {
  SensorReadingEvent,
  AlarmEvent,
  DeviceStatusEvent,
} from '../types/socket.js';

/**
 * Broadcaster
 *
 * Tüm Socket.IO yayınları buradan yapılır.
 * Diğer modüller (analiz pipeline, alarm service vb.) bu fonksiyonları çağırır.
 *
 * Avantaj: Yayın mantığı (hangi room'a gider, kimler dinler) tek yerden.
 * Yarın "admin tüm yayınları görsün" gibi politika değişikliği tek noktadan.
 *
 * GÜVENLİK: Bir kullanıcı asla başka kullanıcının verisini görmez.
 * Her broadcast hedef room'a sınırlı.
 */

/**
 * Yeni sensör okumasını yayınla.
 *
 * Hedef room'lar:
 *  - user:{userId}      → cihaz sahibi
 *  - device:{deviceId}  → cihaza abone olan paneller
 *  - admin              → tüm adminler
 *
 * "Volatile" KULLANMADIK çünkü dashboard'a giden veri güvenilir olmalı;
 * eski client'lar kaçırdıkları event'leri connectionStateRecovery ile alır.
 */
export function broadcastSensorReading(event: SensorReadingEvent): void {
  let io;
  try {
    io = getIo();
  } catch {
    // Server kapanırken event gelebilir — sessizce geç
    return;
  }

  io.to(`user:${event.userId}`)
    .to(`device:${event.deviceId}`)
    .to('admin')
    .emit('sensor:reading', event);
}

/**
 * Yeni alarm yayını.
 */
export function broadcastAlarmCreated(event: AlarmEvent): void {
  let io;
  try {
    io = getIo();
  } catch {
    return;
  }

  io.to(`user:${event.userId}`)
    .to(`device:${event.deviceId}`)
    .to('admin')
    .emit('alarm:new', event);

  logger.debug(
    { alarmId: event.id, type: event.type, severity: event.severity },
    'Alarm broadcast',
  );
}

/**
 * Alarm güncelleme (status change) yayını.
 */
export function broadcastAlarmUpdated(event: AlarmEvent): void {
  let io;
  try {
    io = getIo();
  } catch {
    return;
  }

  io.to(`user:${event.userId}`)
    .to(`device:${event.deviceId}`)
    .to('admin')
    .emit('alarm:updated', event);
}

/**
 * Cihaz durum değişikliği (online/offline).
 */
export function broadcastDeviceStatus(
  ownerId: string,
  event: DeviceStatusEvent,
): void {
  let io;
  try {
    io = getIo();
  } catch {
    return;
  }

  io.to(`user:${ownerId}`)
    .to(`device:${event.deviceId}`)
    .to('admin')
    .emit('device:status', event);
}
