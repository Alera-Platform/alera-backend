/**
 * Alarm tipleri.
 * Her tip, belirli bir anomali sınıfına karşılık gelir.
 */
export const ALARM_TYPES = {
  FALL: 'fall', // Düşme tespit edildi
  INACTIVITY: 'inactivity', // Uzun süreli hareketsizlik
  ANOMALY: 'anomaly', // Genel/sınıflandırılamayan anomali
} as const;

export type AlarmType = (typeof ALARM_TYPES)[keyof typeof ALARM_TYPES];

export const ALL_ALARM_TYPES: readonly AlarmType[] = Object.values(ALARM_TYPES);

/**
 * Alarm önem seviyeleri.
 */
export const ALARM_SEVERITIES = {
  LOW: 'low',
  MEDIUM: 'medium',
  HIGH: 'high',
  CRITICAL: 'critical',
} as const;

export type AlarmSeverity =
  (typeof ALARM_SEVERITIES)[keyof typeof ALARM_SEVERITIES];

export const ALL_ALARM_SEVERITIES: readonly AlarmSeverity[] =
  Object.values(ALARM_SEVERITIES);

/**
 * Alarm yaşam döngüsü:
 *  open         → yeni oluşturuldu, dikkate alınmadı
 *  acknowledged → görüldü/onaylandı ama henüz çözülmedi
 *  resolved     → çözüldü/kapatıldı
 */
export const ALARM_STATUSES = {
  OPEN: 'open',
  ACKNOWLEDGED: 'acknowledged',
  RESOLVED: 'resolved',
} as const;

export type AlarmStatus =
  (typeof ALARM_STATUSES)[keyof typeof ALARM_STATUSES];

export const ALL_ALARM_STATUSES: readonly AlarmStatus[] =
  Object.values(ALARM_STATUSES);
