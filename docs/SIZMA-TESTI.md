# Sızma testi raporu

Tarih: 2026-12-24. Hedef: yerel test örneği (`127.0.0.1`), sürüm 0.1.6. Testleri yazılımı geliştiren taraf yaptı; bu rapor
bağımsız denetimin yerini tutmaz.

## Sonuçlar

| Sınama | Araç | Sonuç |
| --- | --- | --- |
| Saldırı senaryoları | `security/pentest.py` | 562/562 geçti (hata ayıklama derlemesi) |
| Sürüm derlemesi, gerçek Argon2id | `pentest.py --timing` | 572/572 geçti |
| Sürüm yükseltme (v0.1.5 → 0.1.6) | `security/goc_testi.py` | 24/24 geçti: göç, şifreli veri, YİBF ve firmanın blokta korunması, bloktaki firmanın silinememesi, eski sürümde açılmış YİBF talebinin onaylanınca bloğa yansıması, eski yedeğin geri yüklenmesi, proje özelliklerinin boş ve "diğer hissedarlar"ın kapalı gelmesi |
| Sürüm yükseltme (v0.1.0 → 0.1.6) | `security/goc_testi.py` | 21/21 geçti |
| Kullanıcı numaralandırma süresi | `pentest.py --timing` | Olmayan hesap 68 ms, var olan hesap 69 ms |
| Güncelleme saldırıları | `security/update_test.py` | 18/18 geçti |
| SQL enjeksiyonu taraması | sqlmap 1.10 (seviye 3, risk 2) | İki turda toplam 8 farklı uç noktada enjeksiyon bulunmadı |
| Bilinen açıklar | `cargo audit`, `npm audit` | npm: 0 açık. cargo: 0 açık (`RUSTSEC-2026-0716`, ammonia 4.2.7 ile kapatıldı; `math` ve `set` etiketlerine izin verilmediği için dosyapı etkilenmiyordu), 2 istisna (biri geçici, aşağıda). `chrono` için "bakımı bırakıldı" uyarısı var (`RUSTSEC-2026-0543`); açık değildir |
| Statik denetim | clippy `-D warnings`, TypeScript, shellcheck | Temiz |
| Birim testleri | `cargo test` | 70/70 geçti |
| Temiz kopyadan derleme | `make build` | Geçti |

sqlmap kimliği doğrulanmış oturumla proje, müellif, not, profil uç noktalarını ve URL yolunu taradı. Uygulamaya binlerce yük
ulaştı (yalnızca işlenenler: 2.178 proje güncellemesi, 1.375 müellif, 329 not, 206 profil güncellemesi). Tablolar sağlam kaldı,
`PRAGMA integrity_check` temiz, sunucu günlüğünde hata yok.

Onay ve müteahhit değişikliklerinden sonra tarama güncel kodda yinelendi: proje, müteahhit, müellif güncellemesi, aydınlatma
metni ve URL yolu. İşlenen yük sayısı 1.128 proje, 969 müellif, 443 müteahhit, 230 aydınlatma güncellemesidir. Sonuç aynı.

`cargo audit` istisnası: `RUSTSEC-2023-0071` (`rsa`). Paket yalnızca kullanılmayan sqlx-mysql sürücüsü yüzünden `Cargo.lock`
içinde görünür, derlenmez. `cargo tree -i rsa` boş döner.

Açık bulgu (11 Kasım 2026): `RUSTSEC-2026-0459` (`libsqlite3-sys` 0.30.1, gömülü SQLite < 3.54). Saldırganın veri
klasörüne özel hazırlanmış bir veritabanı ve `-wal` dosyası koyabildiği durumda sorgular süreç belleğinden eski baytlar
döndürebilir (yerel saldırı, bilgi sızıntısı). dosyapı yalnızca kendi oluşturduğu veritabanını açar; geri yüklemede
yedekteki veritabanı ancak yedeğin tamamı `secret.key` ile doğrulandıktan sonra açılır, yani dışarıdan hazırlanmış bir
veritabanı anahtar olmadan içeri sokulamaz. Bu yüzden risk düşüktür. Düzeltme `libsqlite3-sys` ≥ 0.39 gerektirir; sqlx 0.9.0
bile `< 0.38` ile sınırlı olduğu için şu an yükseltilemiyor. CI'daki derleme ve sızma testi adımları bu yüzden durmasın
diye `.cargo/audit.toml` içinde geçici istisnadır; sqlx izin verdiğinde yükseltilip istisna kaldırılacak.

## Kapsanan saldırılar

| Alan | Senaryolar |
| --- | --- |
| Kurulum | Belirteçsiz kurulum, zayıf şifre, ikinci kez kurulum ile ele geçirme; 7 karakterlik ve tahmin edilebilir 8 karakterlik hesap şifresinin reddi, güçlü 8 karakterlik şifrenin kabulü, 12 karakterden kısa master şifrenin reddi |
| Erişim | Host başlığı zehirlenmesi (sayfa ve API), Docker iç ağından sağlık denetimi ve muafiyetin /healthz dışına taşmaması, 18 uç noktada oturumsuz erişim, uydurma çerez, kullanıcı ve master oturumunun birbirine geçmesi |
| Yetki | Dikey ve yatay yetki aşımı, IDOR, kendi talebini onaylama, kademe atlama, kişisel veri maskeleme |
| Onay akışı | Bekleyen kayıtta ikinci değişiklik, onay sırasında ezme, alan dışı değişiklik, kullanılan müteahhidi silme, projeyle görev silinmesi |
| KVKK | Aydınlatma onayı olmadan kayıt, onay zamanının saklanması, yetkisiz metin değişimi |
| Proje ayrıntısı | Toplamı 1/1 olmayan ya da kesir olmayan hisse; fotoğraf olarak SVG, HTML, çalıştırılabilir ve büyük dosya; onaylı ve salt okuma rolüyle fotoğraf değişimi; CSRF; diskte düz fotoğraf; proje silinince fotoğrafın kalması; kişisel notu başka kullanıcının okuması, bootstrap'a sızması, CSRF'siz ya da oturumsuz erişim, aşırı uzun ve denetim karakterli not, diskte düz not, proje silinince notun kalması |
| Görev ve iki adımlı doğrulama | Başkasının ya da atananın görevi düzenlemesi, düzenlemede üst kademeye atama, takvimde olmayan tarih (2030-13-45), bilinmeyen alan, CSRF; iki adımlı doğrulamayı yanlış kodla açma, açıkken kodsuz giriş, yanlış şifreyle ya da CSRF'siz kapatma, kapattıktan sonra normal giriş; aynı TOTP kodunu ikinci kez kullanma (kullanıcı ve master), kurulum kodunu girişte tekrar kullanma, kurtarma kodunun ikinci kullanımı, başka hesabın kurtarma kodu, yenilemeden sonra eski kod, açıkken şifresiz yeniden kurulum, diskte düz kurtarma kodu. 2FA senaryoları IP giriş sınırını paylaşmamak için ayrı bir test sunucusunda koşar. |
| Mesajlaşma | Üçüncü kişinin konuşmayı okuması (IDOR), listesine ya da bootstrap'ına sızma, oturumsuz okuma, CSRF'siz gönderim, kendine ve olmayan kişiye gönderim, SQL enjeksiyonlu alıcı kimliği, boş/aşırı uzun/denetim karakterli mesaj, gönderen alanını taklit, geçersiz sayfa parametresi, diskte düz mesaj, toplu gönderim (oran sınırı) |
| Hesap silme talebi | Üst yöneticinin talep açamaması, alt kademenin talep açması, ikinci talebin reddi, üst kademenin karar verebilmesi, talep edenin kendi talebine karar verememesi, geri çekme |
| Canlı güncelleme | Oturumsuz ve master oturumuyla akış açma, olayın veri taşımaması, reddedilen ve okuma isteklerinin olay üretmemesi, isteği yapan sekmenin kendi değişikliğini almaması, kullanıcı başına akış sınırı (9. akış 429) ve kapanan akışın yerinin boşalması, oturum kapanınca açık akışın kendiliğinden bitmesi, açık akış varken sunucunun hemen kapanabilmesi; Sistem Paneli akışının oturumsuz ve kullanıcı oturumuyla açılamaması, kullanıcı değişikliğinin panele ulaşması, panelde kendi sekmesinin süzülmesi, akışın veri taşımaması, panel kapatılınca açık akışın bitmesi |
| Onaylar | Başkasının ya da karar verenin talebi geri çekmesi (IDOR), CSRF'siz geri çekme, aynı talebin ikinci kez geri çekilmesi, geri çekilen değişikliğin uygulanmaması ve kilidin kalkması; sonuçlanan talebin yalnızca talep edene görünmesi ve kullanıcı kimliği sızdırmaması |
| Tutarlılık | Aynı kaydı eşzamanlı düzenleyen iki kişinin farklı alanlarının korunması, aynı alanda 409; aynı dosya ve meslek için ikinci talebin, tanımsız mesleğe atamanın, bekleyen dosyayı kaldırmanın ve bekleyen talebi olan projeyi silmenin reddi; hesap silme talebinin ve silinmiş kullanıcının talebinin hatasız sonuçlanması; projeye atanmış müellifi silme; adsız malik ve kontrol hanesi tutmayan TC |
| Toplu atama | Rol, durum ve kimlik alanlarını isteğe ekleme |
| CSRF | Belirteçsiz istek, başka oturumun belirteci, yabancı köken, giriş CSRF'si, CORS |
| Enjeksiyon | SQL yükleri, kalıcı XSS, CSS enjeksiyonu, e-posta başlık enjeksiyonu, denetim karakterleri, derin JSON, büyük gövde |
| Dosya | Sahte uzantı, çift uzantı, SVG, HTML, imzası bilinmeyen türde çalıştırılabilir/HTML içerik, belge tipine tehlikeli uzantı ekleme, boş dosya, yol geçişi, başlık enjeksiyonu, diskte düz veri araması |
| Oturum | Sabitleme, çıkış sonrası yeniden kullanım, şifre değişiminde oturum kapatma, belirteç tekrarı |
| Kaba kuvvet | Kademeli hesap kilidi (3/6/9/12 hata → 5 dk/15 dk/60 dk/süresiz), kilitliyken doğru şifre ve sayılmayan denemeler, süresiz kilidin zamanla ve şifre sıfırlamayla kalkmaması, Sistem Paneli'nde kilit görünürlüğü, kilit kaldırma (yetkisiz ve CSRF'siz denemeler dahil), süreli/süresiz yasak ve yasakla oturumun kapanması, master kilidi ve her 3 hatada artan 5 / 15 / 30 / 60 dk kademeleri, kilit ekranında IP sızmaması, `X-Forwarded-For` ile sınır aşma |
| Yapı denetim | Yetkisiz firma ekleme, bilinmeyen alan, bozuk ve adsız denetçi, 51 denetçi, onaylı rolün firma talebi ve üst kademe onayı; projeye uydurma ve bozuk firma kimliği, aşırı uzun YİBF no, kullanılan firmayı silme; müteahhit yetkilisinin bozuk TC'si; salt okuma rolünde yetkili ve denetçi TC'lerinin maskelenmesi, diskte düz TC araması |
| Çok meslekli müellif | Boş ve tanımsız meslek, tekrarların atılması, aynı müellifin iki meslek satırına atanması, taşımadığı mesleğe atanamama, meslek çıkarılınca atamanın kalkması |
| İletişim ve konum | Müteahhit telefonunun kaydı, bozuk telefonun reddi, salt okuma rolünde maskelenmesi, diskte düz telefon araması; proje il/ilçe/belediye alanlarında aşırı uzun değer ve denetim karakterinin reddi |
| Bloklar ve özellikler | Blokta uydurma ve bozuk firma kimliği, bilinmeyen alan, aşırı uzun blok adı, 51 blok, aynı YİBF'nin iki blokta yazılması, yalnız ikinci blokta kullanılan firmayı silme, salt okuma rolüyle blok yazma; listede olmayan arsa durumu, kentsel dönüşüm, yapı sınıfı ve ısınma değeri (`<script>` dahil), 0 ve 201 kat, negatif, üslü ve üç ondalıklı alan, aşırı uzun imar durumu, bilinmeyen özellik alanı; "diğer hissedarlar" seçiliyken toplamın 1/1 olması ya da hiç sahip girilmemesi, seçilmeden eksik toplam, mantıksal olmayan değer; bloksuz eski istemcinin YİBF'sinin tek bloğa dönüşmesi |
| Şablon | Paragraf aralığının 0–72 pt dışında reddi, geçerli değerin saklanması |
| Yedek | Panelden tam yedek ve doğrulama, yedekte düz metin (ad, TC, şirket, SQL şeması) araması, kullanıcı oturumuyla ve oturumsuz indirme, yol geçişi ve olmayan adlar, CSRF'siz anahtar indirme ve silme, yanlış master şifreyle anahtar, geçersiz ve bilinmeyen alanlı zamanlama; tek bayt değişikliği, kesilme, sona veri ekleme, başlık (zaman damgası) değişikliği, başka anahtar kimliği, sahte yedek dosyası, geçici dosya artığı |
| Konsol | Konsoldan yedek ve doğrulama, bozuk yedek ve yanlış anahtarla doğrulama, sunucu çalışırken geri yükleme, başka anahtarla ve bozuk yedekle geri yükleme (veri yerinde kalır), doğrulanmış geri yükleme ve önceki verinin kenara alınması; `master-disable` ile panelin kapanması, açık oturumun düşmesi, kapalıyken doğru şifre; 5 hatada geçici kilit ve kilit ekranı bilgileri, `master-enable` ile kilit ve sayacın sıfırlanması, denetim günlüğü kayıtları; etkileşimsiz fabrika ayarı denemesinin reddi |
| Denetim günlüğü | Değiştirme, silme, doğrudan veritabanı müdahalesinin tespiti |
| Güncelleme | Kurcalanmış bildirim, yabancı anahtar, sürüm geri alma, bozuk paket, sahte iş emri, yol geçişi, sembolik bağlantı, geri dönüş |

## Bulunan ve kapatılan sorunlar

| # | Önem | Sorun | Nasıl bulundu | Çözüm |
| --- | --- | --- | --- | --- |
| 1 | Yüksek | Güncelleyicide denetim ile kurulum arasında uygulama süreci paketi değiştirebiliyordu (TOCTOU, root yetkisine yükselme) | Kod incelemesi | Paket root'a ait klasöre kopyalanıp o kopya üzerinden özetlenir |
| 2 | Yüksek | Root, uygulamanın yazabildiği klasöre durum dosyası yazıyordu; sembolik bağlantıyla başka dosya ezilebilirdi | Kod incelemesi | Durum klasörü root'a ait; paket `O_NOFOLLOW` ile açılır |
| 3 | Orta | İstek zaman aşımı katmanı tanımlı ama bağlı değildi | Kod incelemesi | Yönlendiriciye bağlandı |
| 4 | Orta | Hızlı parola özeti bayrağı sürüm derlemesinde de açılabiliyordu | Kod incelemesi | Yalnızca hata ayıklama derlemesinde var |
| 5 | Orta | E-posta değişimi şifre istemiyordu; ele geçen oturum hesabı devralabilirdi | Kod incelemesi | Mevcut şifre zorunlu |
| 6 | Orta | Bilinen açıklı bağımlılıklar: `hickory-proto`, `time`, `ctutils`, `lodash.merge` | cargo audit, npm audit | Güncellendi; DNS kütüphanesi ve `html-docx-js` tamamen kaldırıldı |
| 7 | Düşük | Yanlış türde oturum çerezi denemesi geçerli oturumu siliyordu | pentest.py | Yalnızca süresi dolan oturum silinir |
| 8 | Düşük | Proje yetkisi olmayan rollere onay geçmişi gidiyordu | Kod incelemesi | Filtrelendi |
| 9 | Düşük | Bağlantısı kopan yüklemeler geçici dosya bırakıyordu | Kod incelemesi | Açılışta temizlenir |
| 10 | Düşük | HTTPS'ten HTTP'ye yönlendirme izleniyordu | Kod incelemesi | `https_only` |
| 11 | İşlev | Aynı saniyedeki iki yedek çakışıyordu | update_test.py | Ad benzersizleştirildi |
| 12 | İşlev | Geri dönüş durumu "başarısız" olarak yazılıyordu | update_test.py | Durumlar ayrıldı |
| 13 | İşlev | Geri dönen eski sürüm, yeni göçleri görünce açılamazdı | Kod incelemesi | Eksik göç yok sayılır; göçler eklemeli olmalı |
| 14 | Orta | Onay, talep açıldıktan sonra yapılan değişiklikleri tüm kaydı yazarak eziyordu | Tasarım incelemesi | Talep yalnızca değişen alanları taşır; kayıt talep açılınca kilitlenir, parmak izi tutmazsa onay reddedilir |
| 15 | Orta | Kişisel verilere erişim günlüğe yazılmıyordu | Tasarım incelemesi | Kişisel veri içeren açılış `pii.access` olarak en çok saatte bir denetim günlüğüne yazılır |
| 16 | Düşük | Müteahhit projeye metinle bağlıydı; adı değişen kayıt kopuyordu | Tasarım incelemesi | Yabancı anahtar, `ON DELETE RESTRICT` |
| 17 | Düşük | Silinen projenin görevleri sahipsiz kalıyordu | Tasarım incelemesi | `ON DELETE CASCADE` |
| 18 | Düşük | Arayüz yolları her HTTP yöntemine 200 dönüyordu | Yük testi | Yalnızca GET ve HEAD; diğerleri 405 |
| 19 | Düşük | Tarih doğrulayıcı yalnızca biçime bakıyordu; 2030-13-45 gibi takvimde olmayan günler görev tarihi olarak kaydedilebiliyordu | pentest.py | Ay ve gün (artık yıl dahil) denetleniyor; birim testi eklendi |
| 20 | Orta | Geçerli TOTP kodu ~90 sn içinde tekrar kullanılabiliyordu; oturumu ele geçiren biri iki adımlı doğrulamayı şifresiz yeniden kurarak kapatabiliyordu (kullanıcı ve master) | Kod incelemesi | Zaman adımı kaydediliyor ve yalnızca ileri gidiyor; açıkken yeniden kurulum reddediliyor |
| 21 | Düşük | Büyük gövde testi bağlantı erken kapandığında testi çökertiyordu | pentest.py | Kopan bağlantı da ret sayılıyor |
| 22 | Orta | Bilinen açıklı bağımlılıklar: `lettre` (SMTP komut ve başlık enjeksiyonu), `serde_json` (güvenilmeyen JSON'da yığın taşması), `dompurify` | cargo audit, npm audit | Güncellendi |
| 23 | İşlev | v0.1.4'te açılmış YİBF/firma talebi yükseltmeden sonra onaylanınca blok listesine yansımıyordu; ilk blok ile proje alanları ayrışıyordu | Kod incelemesi | Eski biçimdeki talep ilk bloğa yazılır; birim testi ve göç testi eklendi |
| 24 | Orta | İki kişi aynı kaydı düzenlerken son kaydeden, diğerinin değiştirdiği alanları eski değerleriyle eziyordu | Kod incelemesi | İstemci formun açıldığı andaki kaydı da gönderir; yalnızca değişen alanlar yazılır, aynı alan değiştiyse 409. Yazmalar sıraya alınır |
| 25 | Orta | Hesap silme talebini ya da silinmiş kullanıcının talebini onaylamak hata veriyordu; bazı talepler hiçbir zaman sonuçlandırılamıyordu | Kod incelemesi | Karar her durumda yazılır; karşılıksız kalacak talep baştan reddedilir |
| 26 | Düşük | Projeye atanmış müellif sessizce silinip projeden düşüyordu | Kod incelemesi | Atama kaldırılmadan silinemez |
| 27 | Düşük | TC kimlik numarasında yalnızca uzunluk denetleniyordu; adsız arsa sahibi kaydedilebiliyordu | Kod incelemesi | Yeni yazılan numarada kontrol haneleri denetlenir; malik adı zorunlu |

## Sınanamayanlar

Bu ortamda (macOS, Docker yok, genel alan adı yok) çalıştırılamadı. Üretimden önce gerçek ortamda deneyin:

- `install.sh` ve systemd birimleri Linux'ta hiç çalıştırılmadı; yalnızca shellcheck geçti.
- Docker kurulumu (`deploy/kur.sh`, `dosyapi-ctl`, `compose.yml`, `Dockerfile.release`) hiç çalıştırılmadı: geliştirme makinesinde Docker yok. Betikler shellcheck ve `bash -n`, compose dosyası YAML ayrıştırmasından geçti. İlk yayından önce gerçek bir sunucuda baştan sona denenmeli.
- Docker imajı derlenmedi.
- Let's Encrypt sertifika alımı denenmedi; genel alan adı gerekir.
- Cloudflare API yazımı denenmedi; DNS doğrulama gerçek DNS ile denendi.
- SMTP ile gerçek e-posta gönderimi denenmedi.
- Word çıktısı Microsoft Word ve LibreOffice ile açılmadı; python-docx ve macOS `textutil` ile okundu. PDF üretimi tarayıcıda çalıştı, sonuç pypdf ve macOS ile doğrulandı.
- GitHub Actions iş akışları çalıştırılmadı.
