# SENTINEL — Çalıştırma ve Test Rehberi

> Bu rehber, projeyi sıfırdan çalıştırıp test etmek için adım adım talimatlar içerir.
> Docker dışında hiçbir şey kurmana gerek yok.

---

## 📦 Ön Gereksinimler

Bilgisayarında şunlar kurulu olmalı:

- **Docker Desktop** (backend + veritabanı için) — https://www.docker.com/products/docker-desktop
- **Node.js 18+** (web paneli ve mobil için) — https://nodejs.org

Docker Desktop'ın **çalışır durumda** olduğundan emin ol (sistem tepsisinde ikonu yeşil/aktif olmalı).

---

## 🚀 1. BÖLÜM — Backend'i Başlatma

### Adım 1.1 — Backend klasörüne gir

```bash
cd backend
```

### Adım 1.2 — Her şeyi başlat

```bash
docker compose up -d
```

İlk çalıştırmada Docker, image'ları indirip backend'i derler — **2-5 dakika** sürebilir, bu normaldir. Sonraki başlatmalar saniyeler sürer.

> `-d` ne demek? "detached" = arka planda çalıştır. Terminal sana geri döner, konteynerler arkada çalışmaya devam eder.

### Adım 1.3 — Çalışıyor mu kontrol et

```bash
docker compose ps
```

Şuna benzer bir çıktı görmelisin — her iki satırda da **running** ve mongodb'de **healthy** yazmalı:

```
NAME                STATUS
sentinel-backend    Up 2 minutes
sentinel-mongodb    Up 2 minutes (healthy)
```

### Adım 1.4 — KESİN kontrol: Health endpoint

Tarayıcını aç ve şu adrese git:

```
http://localhost:3000/health
```

Şunu görüyorsan **backend tam çalışıyor demektir**:

```json
{
  "success": true,
  "status": "healthy",
  ...
}
```

`success: false` görüyorsan veya sayfa açılmıyorsa → "Sorun Giderme" bölümüne bak.

---

## 📋 2. BÖLÜM — Logları Görme

Docker arka planda çalıştığı için terminal çıktısını otomatik göremezsin. Görmek için:

### Canlı log takibi (en çok kullanacağın)

```bash
docker compose logs -f backend
```

`-f` = canlı takip. Yeni loglar geldikçe ekranda akar.
**Çıkmak için `Ctrl + C`** — bu sadece log takibini durdurur, backend çalışmaya devam eder.

Loglar renkli ve okunabilir formatta gelir (örnek):

```
[2025-05-26 17:00:00.000] INFO: Server listening on http://localhost:3000
[2025-05-26 17:00:05.120] INFO: request completed
```

### Loglar JSON / karışık görünüyorsa

Eğer loglar `{"level":30,"time":...}` gibi ham JSON görünüyorsa, okunabilir format kapalı demektir. Açmak için `docker-compose.yml`'de `LOG_PRETTY: true` ayarlı olduğundan emin ol (varsayılan açık). Değiştirdiysen konteyneri yeniden oluştur:

```bash
docker compose up -d --build
```

> Okunabilir loglar geliştirme/demo içindir. Projeyi gerçek bir sunucuya kurarsan ve log toplama aracı kullanırsan `LOG_PRETTY: false` yapman önerilir — JSON loglar makineler için daha uygundur.

### Son 50 satır (hızlı bakış)

```bash
docker compose logs --tail 50 backend
```

### MongoDB loglarını görme

```bash
docker compose logs mongodb
```

---

## 👤 3. BÖLÜM — Admin ve Test Verisi Oluşturma

> **ÖNEMLİ:** Eski `npm run seed:admin` komutu Docker ile çalışmaz — o komut lokal kurulum içindi.
> Docker'da aşağıdaki komutları kullan.

Backend ayaktayken (Adım 1.2'yi yaptıysan), yeni bir terminal aç, `backend` klasöründe ol:

### Admin kullanıcı oluştur

```bash
docker compose run --rm seed-admin
```

Bu komut şu bilgilerle bir admin oluşturur:
- E-posta: `admin@btu.edu.tr`
- Parola: `Admin1Pass`

Çıktıda `New admin user created` görmelisin.

### Test verisi oluştur (sahte cihaz + sensör verisi)

```bash
docker compose run --rm seed-test-data
```

Bu komut şunları oluşturur:
- Test kullanıcısı — E-posta: `test@btu.edu.tr`, Parola: `Test1Pass`
- "Test Telefonu" adında bir cihaz
- Sahte ivme verileri (düşme ve hareketsizlik örnekleri dahil)

Çıktıda `Seed complete` görmelisin.

> `--rm` ne demek? İş bitince geçici konteyneri otomatik siler. Temiz kalır.

### Kendi bilgilerinle oluşturmak istersen

```bash
ADMIN_EMAIL=kendi@mail.com ADMIN_PASSWORD=Sifre1Guvenli docker compose run --rm seed-admin
```

---

## 🌐 4. BÖLÜM — Web Panelini Başlatma

Yeni bir terminal aç, `web` klasörüne gir:

```bash
cd web
npm install        # sadece ilk seferde
npm run dev
```

Tarayıcıdan aç: **http://localhost:5173**

Adım 3'te oluşturduğun bilgilerle giriş yap:
- E-posta: `admin@btu.edu.tr` — Parola: `Admin1Pass`

---

## 📱 5. BÖLÜM — Mobil Uygulamayı Başlatma

Yeni bir terminal aç, `mobile` klasörüne gir:

```bash
cd mobile
npm install        # sadece ilk seferde
npm start
```

### Backend adresini ayarla (ÖNEMLİ)

Mobil uygulama backend'e ulaşabilmeli. `mobile/src/config.ts` dosyasını aç ve `API_BASE_URL`'i ayarla:

- **Telefonda Expo Go ile test:** Bilgisayarının yerel IP'sini yaz, örn: `http://192.168.1.42:3000`
  - IP'ni öğrenmek için: Windows'ta `ipconfig`, Mac/Linux'ta `ifconfig`
  - Telefon ve bilgisayar **aynı Wi-Fi**'da olmalı
- **Android emülatör:** `http://10.0.2.2:3000`

Açılan QR kodu telefondaki **Expo Go** uygulamasıyla tara.

---

## 🧪 6. BÖLÜM — Sistemi Test Etme

### Test 1 — Web panelinde giriş

1. http://localhost:5173 → giriş yap (`test@btu.edu.tr` / `Test1Pass`)
2. "Cihazlar" sayfasına git → "Test Telefonu" görünmeli (seed verisinden)
3. "Alarmlar" sayfasına git → seed verisi düşme/hareketsizlik alarmları üretmişse görünür

### Test 2 — Canlı düşme alarmı (en etkileyici test)

1. Web panelinde **Genel Bakış** sayfasını aç, açık tut
2. Mobil uygulamada giriş yap → cihaz seç → **"İZLEMEYİ BAŞLAT"**
3. Telefonu hafifçe salla veya (güvenli şekilde, yatağa) düşür
4. Web panelinde **canlı grafik** hareket etmeli, yüksek darbede **alarm** belirmeli

### Test 3 — API'yi doğrudan deneme (Swagger)

Backend çalışırken tarayıcıdan:

```
http://localhost:3000/api-docs
```

Buradan tüm API endpoint'lerini tarayıcıdan deneyebilirsin.

---

## 🛑 7. BÖLÜM — Durdurma ve Temizleme

### Backend'i durdur (veriler korunur)

```bash
docker compose down
```

### Backend'i durdur + TÜM verileri sil (sıfırdan başlamak için)

```bash
docker compose down -v
```

`-v` volume'ları da siler — admin, cihazlar, alarmlar dahil her şey silinir.
Sıfırdan başlamak istersen bunu kullan, sonra Adım 1.2 ve 3'ü tekrarla.

### Web / Mobil durdurma

Çalıştıkları terminalde `Ctrl + C`.

---

## 🔧 8. BÖLÜM — Sorun Giderme

### "Backend çalışmıyor / health açılmıyor"

```bash
# 1. Konteyner durumunu gör
docker compose ps

# 2. Hata loglarını incele
docker compose logs --tail 80 backend

# 3. Yeniden başlat
docker compose restart backend
```

### "Port 3000 zaten kullanımda" hatası

Başka bir program 3000 portunu kullanıyor. O programı kapat veya:
- `docker-compose.yml`'de backend `ports` kısmını `'3001:3000'` yap
- Web ve mobil ayarlarında da portu 3001 yap

### "seed-admin çalışmıyor / mongodb bağlantı hatası"

Backend ve MongoDB'nin ayakta olduğundan emin ol:
```bash
docker compose ps
```
`mongodb` satırında `healthy` yazmıyorsa biraz bekle (ilk açılış ~20 sn) ve tekrar dene.

### "Mobil uygulama backend'e bağlanamıyor"

- `mobile/src/config.ts`'teki `API_BASE_URL` doğru mu?
- Telefon ve bilgisayar aynı Wi-Fi'da mı?
- Bilgisayarının güvenlik duvarı 3000 portunu engelliyor olabilir

### Kod değiştirdim, Docker eski halini gösteriyor

Docker image'ı yeniden derle:
```bash
docker compose up -d --build
```

---

## 📞 Hızlı Komut Özeti

| Ne yapmak istiyorsun | Komut |
|----------------------|-------|
| Backend başlat | `docker compose up -d` |
| Durumu gör | `docker compose ps` |
| Logları izle | `docker compose logs -f backend` |
| Admin oluştur | `docker compose run --rm seed-admin` |
| Test verisi oluştur | `docker compose run --rm seed-test-data` |
| Backend durdur | `docker compose down` |
| Her şeyi sıfırla | `docker compose down -v` |
| Kod değişikliğini uygula | `docker compose up -d --build` |

| Servis | Adres |
|--------|-------|
| Backend API | http://localhost:3000 |
| Sağlık kontrolü | http://localhost:3000/health |
| API dokümantasyonu | http://localhost:3000/api-docs |
| Web paneli | http://localhost:5173 |

| Hesap | E-posta | Parola |
|-------|---------|--------|
| Admin | admin@btu.edu.tr | Admin1Pass |
| Test kullanıcısı | test@btu.edu.tr | Test1Pass |
