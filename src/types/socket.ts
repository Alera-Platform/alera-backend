/**
 * Socket.IO Event Sözleşmesi
 *
 * Server ve client arasında değişen tüm event'lerin tip tanımı.
 * Client tarafında da bu tipler import edilerek end-to-end tip güvenliği
 * sağlanabilir (Faz 5'te paylaşılan paket olarak çıkarılabilir).
 */

import type { Role } from './auth.js';
import type { SensorType, SensorData } from './sensor.js';
import type { AlarmType, AlarmSeverity, AlarmStatus } from './alarm.js';

/**
 * Server → Client: yeni sensör okuması yayınlandı.
 */
export interface SensorReadingEvent {
  deviceId: string;
  userId: string;
  sensorType: SensorType;
  timestamp: string; // ISO 8601
  data: SensorData;
  readingId?: string;
}

/**
 * Server → Client: yeni alarm oluştu.
 */
export interface AlarmEvent {
  id: string;
  type: AlarmType;
  severity: AlarmSeverity;
  status: AlarmStatus;
  deviceId: string;
  userId: string;
  triggeredAt: string;
  description: string;
  metadata?: Record<string, unknown>;
}

/**
 * Server → Client: cihaz online/offline durum değişikliği.
 */
export interface DeviceStatusEvent {
  deviceId: string;
  online: boolean;
  lastSeenAt: string;
}

/**
 * Server → Client: sistem hata mesajı (kritik olmayan).
 */
export interface SystemNoticeEvent {
  level: 'info' | 'warning' | 'error';
  message: string;
}

/**
 * Client → Server: belirli cihazın room'una abone ol.
 */
export interface SubscribeDevicePayload {
  deviceId: string;
}

/**
 * Server → Client event map (Socket.IO typed events için).
 */
export interface ServerToClientEvents {
  'sensor:reading': (payload: SensorReadingEvent) => void;
  'alarm:new': (payload: AlarmEvent) => void;
  'alarm:updated': (payload: AlarmEvent) => void;
  'device:status': (payload: DeviceStatusEvent) => void;
  'system:notice': (payload: SystemNoticeEvent) => void;
}

/**
 * Client → Server event map.
 *
 * Ack callback'leri ile birlikte: client `socket.emit(evt, payload, ack)`
 * şeklinde çağırıp server'dan onay alabilir.
 */
export interface ClientToServerEvents {
  'device:subscribe': (
    payload: SubscribeDevicePayload,
    ack?: (response: { success: boolean; error?: string }) => void,
  ) => void;
  'device:unsubscribe': (
    payload: SubscribeDevicePayload,
    ack?: (response: { success: boolean }) => void,
  ) => void;
  'ping': (ack?: (response: { pong: true; serverTime: string }) => void) => void;
}

/**
 * Inter-server events (gerekirse cluster için — şimdilik kullanmıyoruz).
 */
export type InterServerEvents = Record<string, never>;

/**
 * Socket'a authenticate sonrası eklenen veri.
 * socket.data.user üzerinden erişilir.
 */
export interface SocketData {
  user: {
    id: string;
    role: Role;
  };
}
