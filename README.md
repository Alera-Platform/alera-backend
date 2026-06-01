# Alera — Backend

> Mobil Güvenlik ve Davranış Analizi Platformu — Backend REST API + Real-time
> Bursa Teknik Üniversitesi — Bilgisayar Mühendisliği
> Node.js ile Web Programlama dönem projesi

Alera; akıllı telefon sensörlerinden gelen veriyi gerçek zamanlı toplayan,
düşme ve uzun süreli hareketsizlik gibi olayları tespit edip alarm üreten bir
güvenlik ve davranış analiz platformudur.

## Teknoloji Yığını

| Katman | Teknoloji |
|--------|-----------|
| Runtime | Node.js 20+ |
| Dil | TypeScript (strict mode, ESM) |
| Framework | Express.js |
| Real-time | Socket.IO |
| Veritabanı | MongoDB (Mongoose + Time Series) |
| Auth | JWT + bcryptjs |
| Doğrulama | Zod |
| Logger | Pino |
| API Dokümantasyon | Swagger / OpenAPI 3.0 |
| Güvenlik | Helmet, CORS, Rate Limiting |
| Test | Jest + Supertest (Docker mongo:7) |
| Container | Docker + docker-compose |

## Hızlı Başlangıç

### Seçenek A — Docker (önerilen)

Tek komutla backend + MongoDB:

```bash
docker compose up -d
```

Sunucu: `http://localhost:3000` · Swagger: `http://localhost:3000/api-docs`

### Seçenek B — Lokal geliştirme

```bash
npm install
cp .env.example .env          # JWT_SECRET'ı 32+ karakter yap
docker compose up -d mongodb  # sadece MongoDB
npm run dev
```

## Ortam Değişkenleri (.env)

| Değişken | Varsayılan | Açıklama |
|----------|-----------|----------|
| `PORT` | 3000 | Sunucu portu |
| `NODE_ENV` | development | Ortam |
| `MONGODB_URI` | mongodb://localhost:27017/alera | DB bağlantısı |
| `JWT_SECRET` | — | **Zorunlu**, en az 32 karakter |
| `JWT_EXPIRES_IN` | 1d | Token ömrü |
| `CORS_ORIGIN` | http://localhost:5173 | İzin verilen origin |
| `LOG_LEVEL` | info | `debug` = algılama tanılama logları görünür |
| **Algılama eşikleri** | | |
| `FALL_MAGNITUDE_THRESHOLD` | 25 | Düşme darbe eşiği (m/s²) |
| `FALL_CRITICAL_THRESHOLD` | 40 | Kritik darbe eşiği (m/s²) |
| `FALL_FREE_FALL_THRESHOLD` | 6 | Serbest düşüş eşiği (m/s²) |
| `FALL_PRE_IMPACT_WINDOW` | 5 | Darbe öncesi incelenen okuma sayısı |
| `FALL_PRE_MOTION_MIN_VARIANCE` | 1 | Darbe öncesi min. hareket varyansı |
| `INACTIVITY_MIN_WINDOW_MS` | 20000 | Hareketsizlik için min. süre (ms) — demo için 20sn |
| `INACTIVITY_VARIANCE_THRESHOLD` | 0.25 | Altındaki varyans = hareketsiz |
| `INACTIVITY_WINDOW_SIZE` | 400 | Çekilen okuma üst sınırı |
| `ALARM_COOLDOWN_MS` | 8000 | Düşme alarmı cooldown'u — ardışık düşmeler için 8sn |
| `INACTIVITY_COOLDOWN_MS` | 60000 | Hareketsizlik alarmı cooldown'u |

## Komutlar

| Komut | Açıklama |
|-------|----------|
| `npm run dev` | Geliştirme sunucusu (hot reload) |
| `npm run build` | TypeScript derle |
| `npm start` | Production modu |
| `npm run typecheck` | Tip kontrolü |
| `npm test` | Testler (Docker test ortamı gerektirir) |
| `npm run seed:admin` | İlk admin oluştur |
| `npm run seed:test-data` | Sahte test verisi |

### Docker ile veri oluşturma

```bash
docker compose run --rm seed-admin       # ilk admin kullanıcı
docker compose run --rm seed-test-data   # sahte test verisi
```

Detaylı talimatlar için `KULLANIM-REHBERI.md` dosyasına bak.

## Test

Testler gerçek bir MongoDB gerektirir (mongodb-memory-server Alpine/musl
uyumsuzluğu nedeniyle kaldırıldı). Docker test profili kullanılır:

```bash
docker compose --profile test run --rm test-runner
```

Rate limit testleri varsayılan olarak atlanır (CI hız için); çalıştırmak için:

```bash
docker compose --profile test run --rm \
  -e RATE_LIMIT_TEST_OVERRIDE=true test-runner npm test -- rateLimit
```

Detaylar için `TEST_REHBERI.md`.

## API Dokümantasyonu

Sunucu çalışırken interaktif Swagger:

```
http://localhost:3000/api-docs
```

## Endpoint Özeti

| Grup | Endpoint'ler |
|------|--------------|
| System | `GET /`, `GET /health` |
| Auth | `POST /api/auth/register`, `/login`, `GET /api/auth/me` |
| Devices | `GET/POST /api/devices`, `GET/PATCH/DELETE /api/devices/:id`, `GET /api/devices/:id/status` |
| Sensor | `POST/GET /api/sensor-readings`, `GET .../devices/:id/latest` |
| Alarms | `GET /api/alarms`, `GET/DELETE /api/alarms/:id`, `PATCH /api/alarms/:id/status` |

## Güvenlik

- **JWT** kimlik doğrulama (32+ karakter secret zorunlu)
- **bcryptjs** parola hash
- **Rate limiting (katmanlı):**
  - Sensör telemetrisi (`/api/sensor-readings`): kullanıcı başına dakikada 1200 istek — sürekli IoT akışına uygun
  - Genel API: IP başına 15 dk'da 300 istek
  - Auth (login/register): IP başına 15 dk'da 10 deneme — brute-force koruması
- **Helmet** güvenlik header'ları, **CORS** whitelist
- Parola asla loglanmaz / yanıtta dönmez
- Socket.IO room izolasyonu (kullanıcı verisi sızdırılmaz)

## Analiz Motoru

Strategy Pattern ile genişletilebilir anomali tespiti:

| Strateji | Yöntem |
|----------|--------|
| `fall-detector` | **Çok fazlı:** serbest düşüş (|a|<6) + darbe (|a|>25) imzası. Yalnızca yüksek ivme yeterli değildir — doğrulayıcı bağlam (serbest düşüş veya darbe + öncesi hareket) gerekir. Bu, false-positive'leri (sallama, masaya bırakma) eler. |
| `inactivity-detector` | Zaman penceresi (≥30sn) içinde ivme magnitude varyansı eşik altındaysa (durağan cihaz) alarm üretir. |

Pipeline: sensör verisi → EventEmitter → analiz → alarm (+ son bilinen konum metadata'ya gömülür) → Socket.IO broadcast

`LOG_LEVEL=debug` ile her algılama denemesi (geçiş/ret nedeni) loglanır —
saha testinde "neden alarm üretilmedi" sorusunu yanıtlamak için.

## Klasör Yapısı

```
backend/
├── src/
│   ├── config/      # env, database, swagger
│   ├── types/       # auth, sensor, alarm, socket tipleri
│   ├── models/      # User, Device, SensorReading, Alarm
│   ├── analysis/    # Strategy pattern analiz motoru
│   ├── events/      # EventEmitter pipeline
│   ├── sockets/     # Socket.IO server, auth, broadcaster
│   ├── services/    # iş mantığı
│   ├── validators/  # Zod şemaları
│   ├── middleware/  # auth, validate, errorHandler, rateLimiter
│   ├── controllers/ # HTTP işleyiciler
│   ├── routes/      # Express route'ları (Swagger anotasyonlu)
│   ├── utils/       # logger, HttpError
│   ├── scripts/     # seed, mock scriptleri
│   ├── app.ts
│   └── server.ts
├── tests/
├── Dockerfile / Dockerfile.test
├── docker-compose.yml
└── ...
```

## Docker Notları

- Multi-stage build → küçük production image
- Root olmayan kullanıcı ile çalışır
- Healthcheck dahil
- `docker compose down -v` ile veriler dahil temizlenir

> **Production'da:** `JWT_SECRET`'ı mutlaka güçlü bir değerle değiştir.

## Lisans

MIT
