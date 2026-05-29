import { SensorReading } from '../models/SensorReading.model.js';
import { Alarm } from '../models/Alarm.model.js';
import { ALARM_STATUSES } from '../types/alarm.js';
import { SENSOR_TYPES } from '../types/sensor.js';
import { magnitude3D, variance, mean } from '../analysis/utils.js';
import { env } from '../config/env.js';
import * as deviceService from './device.service.js';
import type { RequesterContext } from './device.service.js';

/**
 * Device Status Service
 *
 * Ham sensör verisini son kullanıcı için ANLAMLI bir duruma çevirir.
 *
 * Panel "x=1.2, y=9.8, z=0.3" göstermek yerine "Cihaz hareketsiz,
 * 5 dakikadır veri yok" gibi yorumlanmış bilgi sunabilsin diye bu
 * servis sensör verisini özetler ve sınıflandırır.
 *
 * Bu, projenin ana amacına (davranış analizi) doğrudan hizmet eder:
 * veriyi göstermek değil, YORUMLAMAK.
 */

/** Cihazın bağlantı durumu. */
export type ConnectivityState = 'online' | 'idle' | 'offline';

/** Cihaz taşıyıcısının hareket durumu. */
export type ActivityState =
  | 'active' // hareket ediyor (yürüme vb.)
  | 'still' // durağan ama veri akıyor
  | 'unknown'; // yeterli veri yok

export interface DeviceStatusSummary {
  deviceId: string;
  deviceName: string;
  /** Cihaz aktif mi (kullanıcı ayarı). */
  enabled: boolean;

  connectivity: {
    state: ConnectivityState;
    lastSeenAt: string | null;
    /** Son veriden bu yana geçen saniye (null = hiç veri yok). */
    secondsSinceLastReading: number | null;
  };

  activity: {
    state: ActivityState;
    /** Son ivme penceresinin ortalama büyüklüğü (m/s²). */
    averageMagnitude: number | null;
    /** Hareketliliğin sayısal ölçüsü (varyans). */
    movementVariance: number | null;
    /** İnsan-okunur açıklama. */
    description: string;
  };

  alarms: {
    /** Açık (çözülmemiş) alarm sayısı. */
    open: number;
    /** En yüksek önem derecesindeki açık alarm. */
    highestSeverity: string | null;
  };

  /** Genel sağlık değerlendirmesi: panel rengini bu belirler. */
  overall: 'ok' | 'attention' | 'critical' | 'no-data';
}

/** Online sayılma sınırı (ms) — bu süre içinde veri geldiyse online. */
const ONLINE_THRESHOLD_MS = 30_000;
/** Idle sınırı (ms) — bu süreden eskiyse offline. */
const IDLE_THRESHOLD_MS = 5 * 60_000;

/**
 * Bir cihazın güncel durumunu özetle.
 */
export async function getDeviceStatus(
  ctx: RequesterContext,
  deviceId: string,
): Promise<DeviceStatusSummary> {
  // Ownership kontrolü + cihaz bilgisi
  const device = await deviceService.getDeviceById(ctx, deviceId);
  const deviceObjId = device._id;

  // Son ivme okumalarını çek (aktivite analizi için)
  const recentAccel = await SensorReading.find({
    'meta.deviceId': deviceObjId,
    'meta.sensorType': SENSOR_TYPES.ACCELEROMETER,
  })
    .sort({ timestamp: -1 })
    .limit(env.INACTIVITY_WINDOW_SIZE)
    .lean();

  // En son okuma (herhangi bir sensör tipi) — bağlantı durumu için
  const lastReading = await SensorReading.findOne({
    'meta.deviceId': deviceObjId,
  })
    .sort({ timestamp: -1 })
    .lean();

  // Açık alarmları say
  const openAlarms = await Alarm.find({
    deviceId: deviceObjId,
    status: { $ne: ALARM_STATUSES.RESOLVED },
  })
    .select('severity')
    .lean();

  // --- Bağlantı durumu ---
  const now = Date.now();
  const lastSeenMs = lastReading
    ? new Date(lastReading.timestamp).getTime()
    : null;
  const ageMs = lastSeenMs !== null ? now - lastSeenMs : null;

  let connectivityState: ConnectivityState;
  if (ageMs === null) {
    connectivityState = 'offline';
  } else if (ageMs <= ONLINE_THRESHOLD_MS) {
    connectivityState = 'online';
  } else if (ageMs <= IDLE_THRESHOLD_MS) {
    connectivityState = 'idle';
  } else {
    connectivityState = 'offline';
  }

  // --- Aktivite durumu ---
  let activityState: ActivityState = 'unknown';
  let avgMag: number | null = null;
  let movVar: number | null = null;
  let activityDesc = 'Hareket durumu için yeterli veri yok';

  if (recentAccel.length >= 3) {
    const mags = recentAccel.map((r) =>
      magnitude3D(r.data as { x: number; y: number; z: number }),
    );
    avgMag = Number(mean(mags).toFixed(2));
    movVar = Number(variance(mags).toFixed(4));

    if (movVar < env.INACTIVITY_VARIANCE_THRESHOLD) {
      activityState = 'still';
      activityDesc = 'Cihaz durağan — belirgin bir hareket algılanmıyor';
    } else {
      activityState = 'active';
      activityDesc = 'Cihaz hareket halinde — normal aktivite';
    }
  }

  // --- Açık alarm özeti ---
  const severityRank: Record<string, number> = {
    low: 1,
    medium: 2,
    high: 3,
    critical: 4,
  };
  let highestSeverity: string | null = null;
  let highestRank = 0;
  for (const a of openAlarms) {
    const rank = severityRank[a.severity] ?? 0;
    if (rank > highestRank) {
      highestRank = rank;
      highestSeverity = a.severity;
    }
  }

  // --- Genel değerlendirme ---
  let overall: DeviceStatusSummary['overall'];
  if (ageMs === null) {
    overall = 'no-data';
  } else if (highestSeverity === 'critical' || highestSeverity === 'high') {
    overall = 'critical';
  } else if (openAlarms.length > 0 || connectivityState === 'offline') {
    overall = 'attention';
  } else {
    overall = 'ok';
  }

  return {
    deviceId: deviceObjId.toString(),
    deviceName: device.name,
    enabled: device.active,
    connectivity: {
      state: connectivityState,
      lastSeenAt: lastReading
        ? new Date(lastReading.timestamp).toISOString()
        : null,
      secondsSinceLastReading:
        ageMs !== null ? Math.round(ageMs / 1000) : null,
    },
    activity: {
      state: activityState,
      averageMagnitude: avgMag,
      movementVariance: movVar,
      description: activityDesc,
    },
    alarms: {
      open: openAlarms.length,
      highestSeverity,
    },
    overall,
  };
}

/**
 * İstek yapan kullanıcının TÜM cihazları için özet durum listesi.
 * Dashboard'ın "filo görünümü" için optimize — her cihaz için tek özet.
 */
export async function getFleetStatus(
  ctx: RequesterContext,
): Promise<DeviceStatusSummary[]> {
  const { items } = await deviceService.listDevices(ctx, {
    limit: 100,
    skip: 0,
  } as Parameters<typeof deviceService.listDevices>[1]);

  // Her cihaz için durum özetini paralel hesapla
  const summaries = await Promise.all(
    items.map((device) =>
      getDeviceStatus(ctx, device._id.toString()),
    ),
  );

  return summaries;
}
