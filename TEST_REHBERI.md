# SENTINEL — Test Mimarisi ve Çalıştırma Rehberi

> Bu doküman testleri çalıştırmak için BİLİNMESİ GEREKEN HER ŞEYİ içerir.

## Test Piramidi

```
                ┌──────────────────────┐
                │    YÜK TESTLERİ      │       manuel
                └──────────────────────┘
              ┌────────────────────────┐
              │   E2E (Playwright)     │       web/tests/e2e
              └────────────────────────┘
          ┌──────────────────────────────┐
          │   INTEGRATION (gerçek DB)    │     *.integration.test.ts
          └──────────────────────────────┘
      ┌────────────────────────────────────┐
      │       BİRİM TESTLER (Jest)         │   *.unit.test.ts
      └────────────────────────────────────┘
```

## Çalıştırma — Docker (Önerilen)

Backend zaten Docker'da çalışıyorsa, **lokal `npm install`'a gerek YOK**:

### Tüm testler
```bash
docker compose --profile test run --rm test-runner

# Daha detaylı çıktılar için
docker compose --profile test run --rm test-runner npm test -- --verbose 
```

İlk çalıştırmada test image build edilir (~2 dk). Sonraki koşular saniyeler.

### Yalnızca birim testler (en hızlı, ~5 sn)
```bash
docker compose --profile test run --rm test-runner npm run test:unit
```

### Yalnızca integration testler (gerçek MongoDB ile)
```bash
docker compose --profile test run --rm test-runner npm run test:integration
```

### Belirli bir suite
```bash
docker compose --profile test run --rm test-runner npm test -- pipeline
docker compose --profile test run --rm test-runner npm test -- ownership
docker compose --profile test run --rm test-runner npm test -- cascadeDelete
docker compose --profile test run --rm test-runner npm test -- socket
```

### Rate limit testleri
```bash
docker compose --profile test run --rm \
  -e RATE_LIMIT_TEST_OVERRIDE=true \
  test-runner npm test -- rateLimit
```

### Kod değiştirdiğinde
```bash
docker compose build test-runner
docker compose --profile test run --rm test-runner
```

## Çalıştırma — Lokal (Geliştirici Makinesi)

Lokal MongoDB kurulu DEĞİLSE bile, Docker'daki mongo-test servisini kullanabilirsin:

```bash
# 1) Test MongoDB'sini başlat (arka planda)
docker compose --profile test up -d mongo-test

# 2) Bağımlılıkları kur (ilk seferde)
npm install

# 3) Testleri çalıştır (gerçek mongo-test servisine bağlanır)
MONGODB_TEST_URI=mongodb://localhost:27018 npm test
```

> Not: mongo-test default olarak 27018'i dışarı açmıyor (güvenlik). Lokal'den
> bağlanmak istiyorsan `docker-compose.yml`'de mongo-test servisindeki
> `ports` satırını yorum dışına çıkar.

Veya MongoDB lokal kuruluysa:
```bash
npm install
npm test  # MONGODB_TEST_URI varsayılan: mongodb://localhost:27017
```

## Test Suite'leri

### Birim Testler (DB gerektirmez)

| Dosya | Test Sayısı | Kapsam |
|-------|-------------|--------|
| `auth.unit.test.ts` | 11 | JWT, bcrypt, validator |
| `sensor.unit.test.ts` | 20 | Discriminated union, batch sınırları |
| `analysis.unit.test.ts` | 35 | Matematik, strateji, registry |
| `socket.unit.test.ts` | 10 | JWT handshake |
| `batchAnalysis.unit.test.ts` | 6 | Batch dedup, peak seçimi |

**Toplam: 82 test, ~5 sn**

### Integration Testler (Gerçek MongoDB)

| Dosya | Kapsam |
|-------|--------|
| `pipeline.integration.test.ts` | **Uçtan uca:** ingest→analiz→alarm→DB |
| `ownership.integration.test.ts` | Cross-user erişim koruması |
| `cascadeDelete.integration.test.ts` | Cihaz silme cascade temizlik |
| `socket.integration.test.ts` | Socket.IO oda izolasyonu |
| `rateLimit.integration.test.ts` | Brute-force koruması |
| `auth.test.ts` | Auth endpoint'leri |

## E2E Testler

Web tarafında (Playwright):

```bash
docker compose up -d                # backend ayakta olmalı
docker compose run --rm seed-test-data
cd web
npm install
npm run test:e2e:install            # ilk seferde Chromium indirir
npm run test:e2e
```

## Yük Testi

```bash
docker compose up -d
docker compose run --rm seed-test-data
node tests/load/loadtest.mjs
```

## Sorun Giderme

### "Connection refused" hatası

Test MongoDB ayakta değil. Docker testleri için:
```bash
# test-runner otomatik bağımlılığı (depends_on) çözer ama emin olmak için:
docker compose --profile test up -d mongo-test
```

Lokal testler için `MONGODB_TEST_URI` doğru mu kontrol et.

### Tests artık 30+ saniye çalışıyor

Integration testleri ilk koşuda DB bağlantısı kurar. Her suite ~2-3 sn ekstra.

### CI/CD'ye taşıma

GitHub Actions örneği:
```yaml
- run: docker compose --profile test run --rm test-runner npm run test:unit
- run: docker compose --profile test run --rm test-runner npm run test:integration
```

## Bilinçli Tasarım Kararları

- **Production image (Dockerfile)**: Alpine, sadece `dist/`. devDependencies yok, testler yok. **Minimal ve güvenli.**
- **Test image (Dockerfile.test)**: Debian-slim, tüm devDependencies + tests. **Uyumluluk öncelikli.**
- **mongo-test tmpfs**: RAM disk üzerinde, hızlı + temiz. Disk'te iz bırakmaz.
- **Her test suite'i benzersiz DB adı**: Paralel testler birbirinin verisini etkilemez.
