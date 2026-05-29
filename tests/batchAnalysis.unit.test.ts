import { describe, it, expect, beforeEach } from '@jest/globals';
import mongoose from 'mongoose';
import { analysisEventBus, emitBatchForAnalysis } from '../src/events/analysisEventBus.js';
import type { AnalysisInput } from '../src/analysis/types.js';

/**
 * Faz İyileştirme — Batch Analiz Birim Testleri
 *
 * emitBatchForAnalysis'in akıllı davranışını doğrular:
 *  - Canlı broadcast: HER okuma için bir event
 *  - Analiz: sensör tipi başına SADECE bir event (israf önleme)
 *  - İvmeölçer: en yüksek magnitude'lu okuma seçilir (düşme tepesi)
 *
 * DB gerektirmez — sadece event dağıtım mantığını test eder.
 */

const deviceId = new mongoose.Types.ObjectId();
const userId = new mongoose.Types.ObjectId();

function reading(
  sensorType: 'accelerometer' | 'gyroscope' | 'gps',
  data: Record<string, number>,
  timestampMs: number,
): {
  deviceId: mongoose.Types.ObjectId;
  userId: mongoose.Types.ObjectId;
  sensorType: 'accelerometer' | 'gyroscope' | 'gps';
  timestamp: Date;
  data: Record<string, number>;
} {
  return {
    deviceId,
    userId,
    sensorType,
    timestamp: new Date(timestampMs),
    data,
  };
}

describe('emitBatchForAnalysis — event dağıtımı', () => {
  let broadcastEvents: AnalysisInput[];
  let analyzeEvents: AnalysisInput[];

  beforeEach(() => {
    broadcastEvents = [];
    analyzeEvents = [];
    analysisEventBus.removeAllListeners('reading:broadcast');
    analysisEventBus.removeAllListeners('reading:analyze');
    analysisEventBus.on('reading:broadcast', (e: AnalysisInput) => {
      broadcastEvents.push(e);
    });
    analysisEventBus.on('reading:analyze', (e: AnalysisInput) => {
      analyzeEvents.push(e);
    });
  });

  it('her okuma için bir broadcast event yayar', () => {
    const batch = [
      reading('accelerometer', { x: 1, y: 2, z: 9 }, 1000),
      reading('accelerometer', { x: 1, y: 2, z: 10 }, 2000),
      reading('gyroscope', { x: 0, y: 0, z: 0 }, 1500),
    ];
    emitBatchForAnalysis(batch);
    expect(broadcastEvents).toHaveLength(3);
  });

  it('sensör tipi başına SADECE bir analiz event yayar', () => {
    const batch = [
      reading('accelerometer', { x: 1, y: 2, z: 9 }, 1000),
      reading('accelerometer', { x: 1, y: 2, z: 10 }, 2000),
      reading('accelerometer', { x: 1, y: 2, z: 11 }, 3000),
      reading('gyroscope', { x: 0, y: 0, z: 0 }, 1500),
      reading('gps', { lat: 40, lng: 29 }, 1800),
    ];
    emitBatchForAnalysis(batch);
    // 3 sensör tipi → 3 analiz event (5 okuma değil)
    expect(analyzeEvents).toHaveLength(3);
  });

  it('ivmeölçer için hem tepe hem en yeni okumayı analize gönderir', () => {
    // Düşme tepe ve hareketsizlik penceresi iki farklı analiz ihtiyacıdır:
    // - Tepe (peak magnitude): düşme tespiti için
    // - En yeni (latest): hareketsizlik penceresinin son okuması olarak
    // Peak ≠ latest olduğunda her ikisi de yayınlanır.
    const batch = [
      reading('accelerometer', { x: 0, y: 0, z: 9.8 }, 1000), // ~9.8
      reading('accelerometer', { x: 20, y: 20, z: 20 }, 2000), // ~34.6 ← TEPE
      reading('accelerometer', { x: 0, y: 0, z: 10 }, 3000), // ~10 ← EN YENİ
    ];
    emitBatchForAnalysis(batch);
    expect(analyzeEvents).toHaveLength(2);
    const timestamps = analyzeEvents.map((e) => e.timestamp.getTime()).sort();
    expect(timestamps).toEqual([2000, 3000]);
  });

  it('ivmeölçer peak ve latest aynı okumaysa TEK event yayınlanır', () => {
    // Peak okuma aynı zamanda en yeni ise iki kez yayınlamaya gerek yok.
    const batch = [
      reading('accelerometer', { x: 0, y: 0, z: 9.8 }, 1000),
      reading('accelerometer', { x: 0, y: 0, z: 10 }, 2000),
      reading('accelerometer', { x: 20, y: 20, z: 20 }, 3000), // hem peak hem latest
    ];
    emitBatchForAnalysis(batch);
    expect(analyzeEvents).toHaveLength(1);
    expect(analyzeEvents[0]!.timestamp.getTime()).toBe(3000);
  });

  it('ivmeölçer dışı sensörlerde en yeni okumayı seçer', () => {
    const batch = [
      reading('gyroscope', { x: 1, y: 1, z: 1 }, 1000),
      reading('gyroscope', { x: 2, y: 2, z: 2 }, 5000), // en yeni
      reading('gyroscope', { x: 3, y: 3, z: 3 }, 3000),
    ];
    emitBatchForAnalysis(batch);
    expect(analyzeEvents).toHaveLength(1);
    expect(analyzeEvents[0]!.timestamp.getTime()).toBe(5000);
  });

  it('boş batch hiçbir event yaymaz', () => {
    emitBatchForAnalysis([]);
    expect(broadcastEvents).toHaveLength(0);
    expect(analyzeEvents).toHaveLength(0);
  });

  it('tek okumalı batch: 1 broadcast + 1 analiz', () => {
    emitBatchForAnalysis([
      reading('accelerometer', { x: 1, y: 2, z: 9 }, 1000),
    ]);
    expect(broadcastEvents).toHaveLength(1);
    expect(analyzeEvents).toHaveLength(1);
  });
});
