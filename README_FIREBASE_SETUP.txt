ZEE CAFE PERSONEL SİSTEMİ - FIREBASE KURULUMU

1) Firebase'e gir:
https://console.firebase.google.com/

2) Yeni proje oluştur.
Örnek isim: zee-cafe-attendance

3) Project Overview > Add app > Web seç.

4) Sana verilen firebaseConfig bilgilerini al.
attendance_firebase klasöründeki firebase-config.js dosyasına yapıştır.

5) Firestore Database aç.
Mode: Start in test mode seçebilirsin.
Region olarak sana yakın olanı seç.

6) Firestore Rules kısmını geçici olarak şununla değiştir:

rules_version = '2';
service cloud.firestore {
  match /databases/{database}/documents {
    match /attendance/{document=**} {
      allow read, write: if true;
    }
  }
}

NOT: Bu kural kolay kurulum için açık bırakır. İlerde istersen daha güvenli kural yazılabilir.

7) GitHub'a yükle ve Vercel'de deploy et.

8) Vercel'de site açıldıktan sonra:
- Personel QR sayfasından giriş / çıkış yap.
- Bilgisayardan admin paneline gir.
- Veriler ortak görünür.

Admin şifresi:
345678

Sayfalar:
- index.html = personel QR sayfası
- success.html = başarılı kayıt ekranı
- admin.html = şifre girişi
- dashboard.html = işveren paneli
- manual.html = manuel saat ekleme
- report.html = personel seçme
- report-detail.html = detaylı rapor tablosu

ÖNEMLİ:
Bu sistem artık localStorage değil Firebase kullanır.
Yani telefonda girilen kayıt bilgisayarda da görünür.
