# SENTINEL — Backend

> Mobil Güvenlik ve Davranış Analizi Platformu — Backend REST API + Real-time
> Bursa Teknik Üniversitesi — Bilgisayar Mühendisliği
> Node.js ile Web Programlama dönem projesi

## 🧱 Teknoloji Yığını

| Katman | Teknoloji |
|--------|-----------|
| Runtime | Node.js 18+ |
| Dil | TypeScript (strict mode) |
| Framework | Express.js |
| Real-time | Socket.IO |
| Veritabanı | MongoDB (Mongoose + Time Series) |
| Auth | JWT + bcryptjs |
| Doğrulama | Zod |
| Logger | Pino |
| API Dokümantasyon | Swagger / OpenAPI 3.0 |
| Güvenlik | Helmet, CORS, Rate Limiting |
| Test | Jest + Supertest |
| Container | Docker + docker-compose |

## 🚀 Hızlı Başlangıç

### Seçenek A — Docker (önerilen)

Tek komutla backend + MongoDB:

```bash
docker compose up -d
```

Sunucu: `http://localhost:3000`

### Seçenek B — Lokal geliştirme

```bash
npm install
cp .env.example .env
docker compose up -d mongodb   # sadece MongoDB
npm run dev
```

## 📜 Komutlar

| Komut | Açıklama |
|-------|----------|
| `npm run dev` | Geliştirme sunucusu (hot reload) |
| `npm run build` | TypeScript derle |
| `npm start` | Production modu |
| `npm run typecheck` | Tip kontrolü |
| `npm test` | Tüm testler (cross-env ile) |
| `npm run seed:admin` | İlk admin oluştur (lokal kurulum) |
| `npm run seed:test-data` | Sahte test verisi (lokal kurulum) |

### Docker ile veri oluşturma

Docker kullanıyorsan seed işlemini konteyner üzerinden çalıştır (backend ayaktayken):

```bash
docker compose run --rm seed-admin       # ilk admin kullanıcı
docker compose run --rm seed-test-data   # sahte test verisi
```

Detaylı adım adım talimatlar için `KULLANIM-REHBERI.md` dosyasına bak.
| `npm run mock:dashboard` | Terminal Socket.IO test client |

## 📚 API Dokümantasyonu

Sunucu çalışırken interaktif Swagger dokümantasyonu:

```
http://localhost:3000/api-docs
```

Buradan tüm endpoint'leri tarayıcıdan deneyebilirsin (Bearer token girerek).

## 🔌 Endpoint Özeti

| Grup | Endpoint'ler |
|------|--------------|
| System | `GET /`, `GET /health` |
| Auth | `POST /api/auth/register`, `/login`, `GET /api/auth/me` |
| Devices | `GET/POST /api/devices`, `GET/PATCH/DELETE /api/devices/:id` |
| Sensor | `POST/GET /api/sensor-readings`, `GET .../devices/:id/latest` |
| Alarms | `GET /api/alarms`, `GET/DELETE /api/alarms/:id`, `PATCH /api/alarms/:id/status` |

## 🛡️ Güvenlik

- **JWT** kimlik doğrulama (32+ karakter secret zorunlu)
- **bcryptjs** parola hash (production'da 12 round)
- **Rate limiting:**
  - Genel API: IP başına 15 dk'da 300 istek
  - Auth (login/register): IP başına 15 dk'da 10 deneme — brute-force koruması
- **Helmet** güvenlik header'ları
- **CORS** whitelist
- Parola asla loglanmaz / yanıtta dönmez
- Enumeration koruması (404-yerine-403, login hata mesajı ayrımı yok)
- Socket.IO room izolasyonu (kullanıcı verisi sızdırılmaz)

## 🧠 Analiz Motoru

Strategy Pattern ile genişletilebilir anomali tespiti:

| Strateji | Yöntem |
|----------|--------|
| `fall-detector` | İvme magnitude eşiği (>25 m/s² yüksek, >40 kritik) |
| `inactivity-detector` | Hareketli pencerede varyans analizi |

Pipeline: sensör verisi → EventEmitter → analiz → alarm → Socket.IO broadcast

## 📂 Klasör Yapısı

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
├── Dockerfile
├── docker-compose.yml
└── ...
```

## 📊 Test Sonuçları

- ✅ TypeScript strict: **0 hata**
- ✅ Birim testler: **76/76 geçti**
- ✅ Socket.IO entegrasyon: 8/8
- ✅ Swagger + rate limit smoke: 5/5

## 🐳 Docker Notları

- Multi-stage build → küçük production image
- Root olmayan kullanıcı ile çalışır (güvenlik)
- Healthcheck dahil
- `docker compose down -v` ile veriler dahil temizlenir

> **Production'da:** `docker-compose.yml`'deki `JWT_SECRET`'ı mutlaka güçlü bir değerle değiştir (env değişkeni veya `.env` dosyası ile).

## 🗺️ Proje Yol Haritası

- ✅ Faz 0-3: İskelet, auth, cihaz/sensör API, analiz motoru
- ✅ Faz 4: Socket.IO real-time
- ✅ Faz 5: Web paneli (ayrı repo)
- ✅ Faz 6: Mobil istemci (ayrı repo)
- ✅ **Faz 7:** Swagger, Docker, rate limiting — **proje tamamlandı**

## 📝 Lisans

MIT
