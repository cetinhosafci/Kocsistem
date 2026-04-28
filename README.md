# TaskFlow — Kanban Proje Yönetim Tahtası

Küçük yazılım ekipleri için Trello benzeri, sürükle-bırak destekli görev yönetim uygulaması.

🔗 **Canlı Demo:** [netlify/vercel linkin buraya]

---

## Özellikler

### Kullanıcı Sistemi
- Email + şifre ile kayıt ve giriş
- Şifreler browser'ın yerleşik **Web Crypto API** ile SHA-256 hash'leniyor
- Her kullanıcının board verisi birbirinden izole — aynı tarayıcıda birden fazla hesap çalışır
- Oturum `localStorage`'da tutulur, sayfa yenilemede kaybolmaz

### Kanban Board
- Sütun oluşturma, silme, yeniden adlandırma (çift tık)
- Kart oluşturma, silme, düzenleme
- Kart detayları: başlık, açıklama, etiket, son teslim tarihi
- Son teslim tarihi geçmiş kartlar kırmızıya döner
- Her kart için aktivite geçmişi (hangi sütundan nereye taşındı)

### Sürükle-Bırak
- **Kartlar** sütunlar arasında sürüklenebilir
- **Sütunlar** kendi aralarında yeniden sıralanabilir
- Mouse ve **touch (uzun basma)** destekli — mobilde çalışır
- Sürükleme sırasında görsel ghost, animasyonlu drop placeholder, sütun highlight
- Haptic feedback (destekleyen cihazlarda titreşim)

### Kalıcı Sıralama
- Sıralama **Fractional Indexing** algoritması ile saklanır
- Her taşıma işlemi yalnızca **1 alan güncellemesi** yapar — tüm liste yeniden sıralanmaz
- Sayfa yenilemesinde kart ve sütun sırası korunur

---

## Teknik Kararlar

### Neden sıfır bağımlılık?

Tek `index.html` + `taskflow.js` dosyasıyla çalışan bir uygulama hedeflendi. `dnd-kit` veya `react-beautiful-dnd` gibi kütüphaneler React ekosistemi gerektiriyor. Bu projede:

- Bundle yok, build adımı yok
- CDN gerekmez, offline çalışır
- Custom drag engine: `mousedown/mousemove/mouseup` + `touchstart/touchmove/touchend`

### Neden Fractional Indexing?

```
Kart A: pos = 1000
Kart B: pos = 2000
Kart C: pos = 3000

A ile B arasına taşı → yeni pos = (1000 + 2000) / 2 = 1500
Yalnızca 1 kayıt güncellendi, diğerleri değişmedi.
```

Alternatif olan tam sayı indexleme (`1, 2, 3...`) her taşımada tüm listeyi yeniden numaralandırmayı gerektirir. Fractional indexing ile bu sorun ortadan kalkar.

### Veri Modeli

```
Board {
  boardName: string
  columns: Column[]
  cards: Card[]
}

Column {
  id: string
  title: string
  pos: float        ← sıralama pozisyonu
}

Card {
  id: string
  colId: string     ← hangi sütuna ait
  title: string
  desc: string
  tag: string | null
  due: string | null  ← ISO tarih
  pos: float          ← sütun içi sıralama
  activity: { msg, ts }[]
}
```

### Performans

- Drag sırasında DOM rebuild `requestAnimationFrame` ile throttle edilmiş — maksimum 60fps
- Ghost (sürüklenen kart önizlemesi) her event'te güncelleniyor, render yalnızca drop hedefi değişince tetikleniyor
- Touch listener leak kapatıldı: `touchend` olmadan iptal edilen long-press'lerde listener birikmiyor

---

## Kurulum

Sunucu gerekmez. Doğrudan tarayıcıda açılır:

```bash
# Klonla
git clone https://github.com/kullanici-adi/taskflow.git
cd taskflow

# Aç
open index.html   # Mac
start index.html  # Windows
```

### Vercel'e Deploy

```bash
npm i -g vercel
vercel
```

Veya [netlify.com/drop](https://netlify.com/drop) adresine klasörü sürükle-bırak.

---

## Demo Hesabı

Kayıt olmadan test etmek için:

```
Email:    demo@taskflow.com
Şifre:    demo123
```

---

## Dosya Yapısı

```
taskflow/
├── index.html    # Tüm CSS + HTML iskelet
├── taskflow.js   # Uygulama mantığı (auth, board, drag-and-drop)
└── README.md
```

---

## 48 Saatlik Geliştirme Öncelikleri

**Önce tamamlanan (kritik):**
1. Drag-and-drop engine — mouse + touch
2. Fractional indexing ile kalıcı sıralama
3. Kolon → kart veri modeli

**Sonra eklenen (önemli):**
4. Kullanıcı kayıt/giriş sistemi
5. Kart düzenleme modalı
6. Kolon sürükleme

**Son eklenen (bonus):**
7. Due date + overdue göstergesi
8. Aktivite geçmişi
9. Mobil responsive layout

---

## Bilinen Sınırlamalar

- Veri yalnızca `localStorage`'da tutulur — farklı cihazlar veya tarayıcılar arasında senkronizasyon yok
- Gerçek bir backend ile (Supabase, Firebase) çok kullanıcılı board paylaşımı eklenebilir
- Şifre hashleme client-side yapılıyor — production'da server-side bcrypt kullanılmalı
