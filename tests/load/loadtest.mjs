#!/usr/bin/env node
/**
 * SENTINEL — Yük Testi (Load Test)
 *
 * Bu script, backend'in gerçek dünyaya yakın yük altında nasıl davrandığını
 * ölçer. Saf Node.js — ek bağımlılık yok.
 *
 * SENARYOLAR:
 *  1. Concurrent ingest: N mobil cihaz aynı anda batch gönderiyor
 *  2. Sustained ingest: Belirli bir süre boyunca sürekli veri akışı
 *  3. Düşme darbesi: Cooldown davranışını kanıtla
 *
 * KULLANIM:
 *   node tests/load/loadtest.mjs
 *
 * ÖN GEREKSİNİMLER:
 *   - Backend çalışıyor (docker compose up -d)
 *   - seed-test-data ile test kullanıcısı oluşturuldu
 *
 * ENV DEĞİŞKENLERİ (opsiyonel):
 *   API_URL          - varsayılan http://localhost:3000
 *   TEST_EMAIL       - varsayılan test@btu.edu.tr
 *   TEST_PASSWORD    - varsayılan Test1Pass
 *   CONCURRENT_DEVICES - varsayılan 5
 *   DURATION_SECONDS - varsayılan 30
 */

const API_URL = process.env.API_URL ?? 'http://localhost:3000';
const TEST_EMAIL = process.env.TEST_EMAIL ?? 'test@btu.edu.tr';
const TEST_PASSWORD = process.env.TEST_PASSWORD ?? 'Test1Pass';
const CONCURRENT_DEVICES = Number(process.env.CONCURRENT_DEVICES ?? 5);
const DURATION_SECONDS = Number(process.env.DURATION_SECONDS ?? 30);
const BATCH_INTERVAL_MS = 1000; // her cihaz 1 sn'de bir batch atar
const READINGS_PER_BATCH = 15; // 5 sn × 3 sensör tipi

// ---------- Yardımcılar ----------
const colors = {
  reset: '\x1b[0m',
  green: '\x1b[32m',
  red: '\x1b[31m',
  yellow: '\x1b[33m',
  cyan: '\x1b[36m',
  dim: '\x1b[90m',
};

function log(msg, color = 'reset') {
  console.log(`${colors[color]}${msg}${colors.reset}`);
}

async function login() {
  const res = await fetch(`${API_URL}/api/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email: TEST_EMAIL, password: TEST_PASSWORD }),
  });
  if (!res.ok) {
    throw new Error(
      `Login başarısız: ${res.status}. seed-test-data çalıştırıldı mı?`,
    );
  }
  const json = await res.json();
  return json.data.token;
}

async function createDevice(token, name) {
  const res = await fetch(`${API_URL}/api/devices`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify({ name, platform: 'android' }),
  });
  if (!res.ok) throw new Error(`Device create failed: ${res.status}`);
  const json = await res.json();
  return json.data.id;
}

function randomNormalReading() {
  return {
    sensorType: 'accelerometer',
    timestamp: new Date().toISOString(),
    data: {
      x: (Math.random() - 0.5) * 2,
      y: (Math.random() - 0.5) * 2,
      z: 9.81 + (Math.random() - 0.5) * 2,
    },
  };
}

function fallReading() {
  return {
    sensorType: 'accelerometer',
    timestamp: new Date().toISOString(),
    data: { x: 5, y: 10, z: 28 }, // magnitude ~30
  };
}

async function sendBatch(token, deviceId, readings) {
  const start = Date.now();
  const res = await fetch(`${API_URL}/api/sensor-readings`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify({ deviceId, readings }),
  });
  const elapsed = Date.now() - start;
  return { ok: res.ok, status: res.status, elapsed };
}

async function getAlarmCount(token, deviceId) {
  const res = await fetch(
    `${API_URL}/api/alarms?deviceId=${deviceId}&limit=100`,
    { headers: { Authorization: `Bearer ${token}` } },
  );
  if (!res.ok) return 0;
  const json = await res.json();
  return json.meta?.total ?? json.data?.length ?? 0;
}

// ---------- SENARYO 1: Concurrent ingest ----------
async function scenarioConcurrent(token) {
  log('\n========== SENARYO 1: Concurrent Batch Ingest ==========', 'cyan');
  log(
    `${CONCURRENT_DEVICES} cihaz, ${DURATION_SECONDS} sn süreyle her sn batch gönderiyor`,
    'dim',
  );

  // Cihazları oluştur
  const deviceIds = [];
  for (let i = 0; i < CONCURRENT_DEVICES; i++) {
    deviceIds.push(await createDevice(token, `LoadTest-${Date.now()}-${i}`));
  }
  log(`✓ ${CONCURRENT_DEVICES} cihaz oluşturuldu`, 'green');

  const stats = {
    sent: 0,
    failed: 0,
    totalReadings: 0,
    latencies: [],
  };

  const endAt = Date.now() + DURATION_SECONDS * 1000;

  // Her cihaz için bağımsız yayın döngüsü
  const promises = deviceIds.map(async (deviceId) => {
    while (Date.now() < endAt) {
      const readings = Array.from({ length: READINGS_PER_BATCH }, () =>
        randomNormalReading(),
      );
      const result = await sendBatch(token, deviceId, readings).catch(() => ({
        ok: false,
        elapsed: 0,
      }));

      if (result.ok) {
        stats.sent++;
        stats.totalReadings += READINGS_PER_BATCH;
        stats.latencies.push(result.elapsed);
      } else {
        stats.failed++;
      }
      await new Promise((r) => setTimeout(r, BATCH_INTERVAL_MS));
    }
  });

  await Promise.all(promises);

  // Sonuçlar
  stats.latencies.sort((a, b) => a - b);
  const p50 = stats.latencies[Math.floor(stats.latencies.length * 0.5)] ?? 0;
  const p95 = stats.latencies[Math.floor(stats.latencies.length * 0.95)] ?? 0;
  const p99 = stats.latencies[Math.floor(stats.latencies.length * 0.99)] ?? 0;
  const avg =
    stats.latencies.reduce((s, n) => s + n, 0) / (stats.latencies.length || 1);

  log(`\nSonuç:`, 'cyan');
  log(`  Başarılı batch: ${stats.sent}`, 'green');
  log(`  Başarısız batch: ${stats.failed}`, stats.failed > 0 ? 'red' : 'dim');
  log(`  Toplam okuma: ${stats.totalReadings}`);
  log(`  Throughput: ${(stats.totalReadings / DURATION_SECONDS).toFixed(0)} okuma/sn`);
  log(`  Gecikme — ort: ${avg.toFixed(0)}ms, p50: ${p50}ms, p95: ${p95}ms, p99: ${p99}ms`);

  // Pass/Fail değerlendirmesi
  const errorRate = (stats.failed / (stats.sent + stats.failed)) * 100;
  if (errorRate > 1) {
    log(`✗ FAIL: Hata oranı %${errorRate.toFixed(2)} > %1`, 'red');
  } else if (p95 > 1000) {
    log(`⚠ UYARI: p95 gecikme ${p95}ms — 1000ms üzeri`, 'yellow');
  } else {
    log(`✓ PASS`, 'green');
  }

  return deviceIds;
}

// ---------- SENARYO 2: Cooldown davranışı ----------
async function scenarioCooldown(token, deviceIds) {
  log('\n========== SENARYO 2: Cooldown Doğrulaması ==========', 'cyan');
  log('Bir cihaza 5 düşme darbesi gönder, tek alarm üretilmeli', 'dim');

  const deviceId = deviceIds[0];

  // Önceki alarmları say
  const beforeCount = await getAlarmCount(token, deviceId);

  // 5 ardışık düşme darbesi
  for (let i = 0; i < 5; i++) {
    await sendBatch(token, deviceId, [fallReading()]);
    await new Promise((r) => setTimeout(r, 500));
  }

  // Pipeline'ın işlemesini bekle
  await new Promise((r) => setTimeout(r, 1000));

  const afterCount = await getAlarmCount(token, deviceId);
  const newAlarms = afterCount - beforeCount;

  log(`\nSonuç:`);
  log(`  Önceki alarm sayısı: ${beforeCount}`);
  log(`  Sonraki alarm sayısı: ${afterCount}`);
  log(`  Yeni alarm: ${newAlarms} (beklenen: 1)`);

  if (newAlarms === 1) {
    log(`✓ PASS: Cooldown düzgün çalışıyor`, 'green');
  } else if (newAlarms === 0) {
    log(`✗ FAIL: Hiç alarm üretilmedi`, 'red');
  } else {
    log(`✗ FAIL: ${newAlarms} alarm üretildi (cooldown çalışmıyor)`, 'red');
  }
}

// ---------- Ana ----------
async function main() {
  log('SENTINEL Yük Testi', 'cyan');
  log(`API: ${API_URL}`);
  log(`Test kullanıcısı: ${TEST_EMAIL}\n`);

  let token;
  try {
    token = await login();
    log('✓ Giriş başarılı', 'green');
  } catch (err) {
    log(`✗ Giriş başarısız: ${err.message}`, 'red');
    log(
      '\nBackend çalışıyor mu? seed-test-data ile test kullanıcısı oluşturuldu mu?',
      'yellow',
    );
    process.exit(1);
  }

  const deviceIds = await scenarioConcurrent(token);
  await scenarioCooldown(token, deviceIds);

  log('\n========== TEMİZLİK ==========', 'cyan');
  for (const id of deviceIds) {
    await fetch(`${API_URL}/api/devices/${id}`, {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${token}` },
    }).catch(() => null);
  }
  log(`✓ ${deviceIds.length} test cihazı temizlendi (cascade delete)`, 'green');

  log('\nYük testi tamamlandı.\n', 'cyan');
}

main().catch((err) => {
  log(`Beklenmeyen hata: ${err.message}`, 'red');
  process.exit(1);
});
