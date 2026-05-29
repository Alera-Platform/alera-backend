import mongoose from 'mongoose';

/**
 * Test Database Helper
 *
 * MİMARİ KARARI:
 *
 * Önceki sürüm mongodb-memory-server kullanıyordu. Bu paket Alpine Linux'ta
 * resmi olarak DESTEKLENMİYOR (musl libc / glibc uyumsuzluğu) ve postinstall
 * lifecycle'da binary indirdiği için Docker build'lerinde HANG durumuna
 * neden oluyordu. Production-grade çözüm:
 *
 *   Gerçek bir MongoDB servisi (docker-compose) + her test suite kendi
 *   veritabanı adıyla izole edilir.
 *
 * AVANTAJLARI:
 *  - Üretim ortamına IDENTIK davranış (gerçek MongoDB özellikleri)
 *  - Reproducible (lokal, Docker, CI hepsinde aynı)
 *  - Alpine bağımlılığı yok
 *  - npm install lifecycle'da hiç external download yok
 *  - Time Series Collection, Transactions vs. gerçek davranır
 *
 * KULLANIM:
 *  - Lokal: MongoDB lokal kurulu olmalı VEYA docker compose up -d mongodb
 *  - Docker: docker compose --profile test ... otomatik mongo-test başlatır
 *
 * MONGODB_URI env değişkeniyle override edilebilir.
 */

const DEFAULT_TEST_URI = 'mongodb://localhost:27017';

/** Her suite için benzersiz DB adı — testler birbirine karışmaz. */
function makeUniqueDbName(): string {
  const random = Math.random().toString(36).slice(2, 8);
  return `sentinel_test_${process.pid}_${random}`;
}

let currentDbName: string | null = null;

/**
 * Test başlangıcında MongoDB'ye bağlan.
 *
 * Bağlantı string'i öncelik sırası:
 *   1. process.env.MONGODB_TEST_URI (varsa)
 *   2. process.env.MONGODB_URI (varsa)
 *   3. mongodb://localhost:27017 (varsayılan)
 *
 * Veritabanı adı bu fonksiyon tarafından benzersiz üretilir — paralel
 * test suite'leri birbirinin verisini etkilemez.
 */
export async function setupTestDatabase(): Promise<void> {
  const baseUri =
    process.env.MONGODB_TEST_URI ??
    process.env.MONGODB_URI?.replace(/\/[^/?]+(\?|$)/, '/$1') ??
    DEFAULT_TEST_URI;

  currentDbName = makeUniqueDbName();
  const uri = baseUri.endsWith('/')
    ? `${baseUri}${currentDbName}`
    : `${baseUri}/${currentDbName}`;

  // serverSelectionTimeoutMS düşük tutuluyor: MongoDB yoksa hızla hata ver
  await mongoose.connect(uri, {
    serverSelectionTimeoutMS: 5000,
  });
}

/**
 * Her test arasında koleksiyonları temizle (DB'yi silmez, içeriği siler).
 * Bu, suite ömrü boyunca aynı DB'yi kullanır → bağlantı kurma maliyeti
 * yalnızca bir kez ödenir.
 */
export async function clearTestDatabase(): Promise<void> {
  if (mongoose.connection.readyState !== 1) return;
  const collections = mongoose.connection.collections;
  for (const key of Object.keys(collections)) {
    try {
      await collections[key]!.deleteMany({});
    } catch (err) {
      // Time series collections deleteMany'ye tepki vermez — drop+recreate gerekir
      // Bu nadir senaryo, log'lamak yeter
      console.warn(`[test-db] clear ${key} failed:`, (err as Error).message);
    }
  }
}

/**
 * Test bitiminde bu suite'in DB'sini düşür ve bağlantıyı kapat.
 * Test DB'leri artık disk'te yer kaplamaz.
 */
export async function teardownTestDatabase(): Promise<void> {
  if (mongoose.connection.readyState === 1) {
    if (currentDbName) {
      try {
        await mongoose.connection.dropDatabase();
      } catch {
        // sessizce devam et
      }
    }
    await mongoose.disconnect();
  }
  currentDbName = null;
}
