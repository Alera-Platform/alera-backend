/**
 * Desteklenen sensör tipleri.
 * Yeni sensör eklemek için:
 *  1. Bu listeye ekle
 *  2. validators/sensor.validators.ts'te discriminated union'a ekle
 *  3. analiz servisinde işle (Faz 3)
 */
export const SENSOR_TYPES = {
  ACCELEROMETER: 'accelerometer',
  GYROSCOPE: 'gyroscope',
  GPS: 'gps',
  BATTERY: 'battery',
} as const;

export type SensorType = (typeof SENSOR_TYPES)[keyof typeof SENSOR_TYPES];

export const ALL_SENSOR_TYPES: readonly SensorType[] =
  Object.values(SENSOR_TYPES);

/**
 * Her sensör tipi için veri şekilleri.
 * Discriminated union — TypeScript ve Zod ile tip-güvenli.
 */
export interface AccelerometerData {
  x: number;
  y: number;
  z: number;
}

export interface GyroscopeData {
  x: number;
  y: number;
  z: number;
}

export interface GpsData {
  lat: number;
  lng: number;
  alt?: number;
  accuracy?: number;
}

export interface BatteryData {
  level: number; // 0-100
}

export type SensorData =
  | AccelerometerData
  | GyroscopeData
  | GpsData
  | BatteryData;

/**
 * Cihaz platformları.
 */
export const DEVICE_PLATFORMS = {
  ANDROID: 'android',
  IOS: 'ios',
  OTHER: 'other',
} as const;

export type DevicePlatform =
  (typeof DEVICE_PLATFORMS)[keyof typeof DEVICE_PLATFORMS];

export const ALL_DEVICE_PLATFORMS: readonly DevicePlatform[] =
  Object.values(DEVICE_PLATFORMS);
