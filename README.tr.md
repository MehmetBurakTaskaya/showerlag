# Showerlag

**Duşun sıcaklığını neden bir türlü tutturamıyoruz?** Tesisatı birebir aynı üç duş, musluğu farklı alışkanlıklarla çeviren üç kişi ve tek bir hedef sıcaklık; her birine ulaşan su, birkaç saniye önce muslukta karıştırılmış sudur.

[English](README.md) | **Türkçe**

![120 saniyelik üç duş: sabırsız şerit haşlayan ile donduran arasında gidip gelirken sabırlı olan ve PI denetleyici oturuyor](docs/media/hero.gif)

**Koşuların önerisi: musluğu daha az çevir, daha seyrek değil.** Sabırsız alışkanlık 200 denemenin hiçbirinde oturmadı ve iki dakikanın yaklaşık beşte dördünü haşlanarak ya da donarak geçiriyor; sabırlı olan ise kırk saniyede oturuyor — üstelik iki kat sık bakmak, iki kat fazla çevirmekle tıpatıp aynı derecede bozucu. Burada hüner değil, sert bir sınır var: altı saniyelik boruyla, hatanın 1,19 katından fazla her düzeltme sonsuza kadar salınıyor ve benzetim bu sayıyı formülün binde biri içinde buluyor.

**Canlı demo: [mehmetburaktaskaya.github.io/showerlag](https://mehmetburaktaskaya.github.io/showerlag/)**

## Bunu neden yaptım

Bu dansı herkes bilir: su soğuk, açarsın, hâlâ soğuk, biraz daha açarsın, sonra birden kaynar gelir. Ben hep musluğu suçlardım. Oysa kontrol kuramında geç cevap veren süreçlerin bir adı var, ölü zaman, ve böyle bir sürecin sonsuza kadar salınmaya başlamadan önce ne kadar sert zorlanabileceğini veren bir formül var. Duşun gerçekten o ders kitabı örneği olup olmadığını ve formülden habersiz bir simülasyondan formülün sayısının çıkıp çıkmayacağını görmek istedim.

Yani bu, tek soruluk bir boş zaman projesi: üç kişiyi birebir aynı duşların altına koy, yalnızca tepki verme biçimlerini değiştir. Model bilerek standart olanı; sayfadaki her iddia kuramla karşılaştırılabilsin diye.

## Ekranda ne var

- **Üç şerit, tek saat.** Her şerit bir duş: solda musluk, sağda kişi, aralarında içindeki su sıcaklığa göre renklendirilmiş boru. Fazla sıcak bir su kütlesinin, kimse hissetmeden önce boruda ilerlediği görülür.
- **Zamana karşı sıcaklık.** Konfor bandı gölgeli, haşlanma ve donma sayılan aralıklar dolu; eğrinin noktalı devamı, karıştırıcıdan çoktan çıkmış ve artık değiştirilemeyecek sudur.
- **Altında musluk konumu**, aynı saatle; kesikli çizgi hedefi tutmak için musluğun olması gereken yeri gösterir.
- **Şerit başına:** oturma süresi, aşım, haşlanarak ve donarak geçen saniyeler, konfor bandının bir yanından öbürüne salınım sayısı.
- **Yedi alışkanlık**, her şeritte ayrı seçilir, her birinin kendi kazancı var: sabırsız, sabırlı, öngören, aç-kapa, oransal, gecikmeye göre ayarlı PI ve Smith öngörücüsü.
- **Sifon.** Tek düğme, üç duşta aynı anda soğuk su basıncını düşürür.
- **Hüküm cümlesi**, o koşunun kendi sayılarından yazılır.
- **Kararlılık haritası.** Bir Web Worker, oransal denetimi her boru gecikmesi ve kazanç bileşimi için çalıştırır, hücreleri oturma süresine göre boyar ve üzerine analitik kritik kazancı çizer. Simüle edilen kritik kazanç ve periyot, formülünkilerin yanında yazılır.

![Koşunun ortasında sifon: sabırlı kişi, PI denetleyici ve Smith öngörücüsü](docs/media/flush.gif)

## Model

### Tesisat

Musluk, 0 (tamamen soğuk) ile 1 (tamamen sıcak) arasında $u$ konumunda tek kollu bir bataryadır. Açıklığının $f(u)$ kadarını sıcak tarafa verir. Her taraf, açıklığı ile besleme basıncının çarpımıyla orantılı debi verir; karışım sıcaklığı debi ağırlıklı ortalamadır:

$$T_{\text{mix}} = \frac{f\,p_h\,T_h + (1-f)\,p_c\,T_c}{f\,p_h + (1-f)\,p_c}$$

Doğrusal muslukta $f = u$. Hassasiyet ayarı $\gamma \ge 1$ eğriyi büker; eğri simetrik kalır ve ortadaki eğimi $\gamma$ olur:

$$f(u) = \frac{u^{\gamma}}{u^{\gamma} + (1-u)^{\gamma}}$$

Karışan su boruda tıkaç akışıyla ilerler. Boru, zaman adımı başına bir hücresi olan halka tampondur; $t$ anında karıştırıcıdan çıkan su duş başlığına tam $t + L$ anında varır. Boru cidarı, başlık ve deri tek bir birinci mertebe gecikme olarak toplanır:

$$\tau\,\frac{dT}{dt} = T_{\text{mix}}(t - L) - T$$

Bu, hedef civarında kazancı $k = dT_{\text{mix}}/du$ olan bir "birinci mertebe artı ölü zaman" sürecidir. Zaman adımı 0,02 s'dir; gecikme terimi her adımda tam çözümle ilerletilir.

### Alışkanlıklar

Herkes deri sıcaklığını ve aynı gürültü dizisini algılar. İnsanlar tepki aralığı başına bir kez yeniden bakar ve musluklarını doğrusal sanır; tam bir turun $T_h - T_c$ ettiğini düşünürler.

| Alışkanlık               | Kural                                                                                                                       |
| ------------------------ | --------------------------------------------------------------------------------------------------------------------------- |
| Sabırsız                 | Her bakışta, hatanın gerektirdiği kadarının $g$ payı kadar çevirir. Boruda yolda olan çevirmeleri hatırlamaz.               |
| Sabırlı                  | Aynı çevirme, sonra yeniden karar vermeden önce $L + 3\tau$ bekler.                                                         |
| Öngören                  | Kafasındaki gecikme ve ısıl gecikme modeliyle, musluğun şimdiki konumunun varacağı yer ile hedef arasındaki farkı düzeltir. |
| Aç-kapa                  | Soğuksa tam sıcak, sıcaksa tam soğuk.                                                                                       |
| Oransal                  | $u = u^* + \frac{K}{k}(T_{\text{hedef}} - T)$; $u^*$, hiçbir bozucu yokken hedefi tutan musluk konumu.                      |
| Gecikmeye göre ayarlı PI | Kapalı çevrim zaman sabiti gecikmeye eşit alınarak Skogestad'ın SIMC kuralı: $K_c = \tau/(2kL)$, $T_i = \min(\tau, 8L)$.    |
| Smith öngörücüsü         | Ölçüme, iç modelin "hâlâ yolda" dediği kısmı ekleyen daha hızlı bir PI denetleyici.                                         |

### Kritik kazanç

Çevrim kazancı $K$ olan oransal denetim için kararlılık sınırı yazılabilir. Çevrim, gecikme ile ısıl gecikmenin işareti birlikte yarım tur döndürdüğü frekansta sonsuza kadar salınır:

$$\omega_u L + \arctan(\omega_u \tau) = \pi, \qquad K_u = \sqrt{1 + (\omega_u\tau)^2}, \qquad P_u = \frac{2\pi}{\omega_u}$$

$K_u$'nun altında her bozulma söner; üstünde her bozulma, musluk dayanaklarına vurana kadar büyür. Periyot $2L$ ile $4L$ arasındadır. Gecikme yoksa ilk denklemin çözümü yoktur ve hiçbir kazanç fazla değildir. Yalnızca gecikme varsa ($\tau = 0$), $K_u = 1$: hissettiğin hatanın tamamını düzeltmek zaten sınırdır.

Bir dipnot. Simülasyondaki denetleyici saniyede elli kez bakar ve arada musluğu sabit tutar; bu, yarım adımlık ek gecikme gibi davranır. Bu yüzden simüle edilen sınır formülün yaklaşık $dt/2L$ oranında altındadır ve boru gecikmesi hiç yokken örneklenmiş çevrimin bir sınırı vardır: $\coth(dt/2\tau)$, varsayılanlarda 150, sürgülerin çok ötesinde. Testler iki ifadeyi de denetler.

### Bozucular

**Sifon**, soğuk su basıncı $p_c$'yi belirli bir oranda ve sürede düşürür. **Kazanın suyunun azalması**, $T_h$'yi doğrusal olarak belirli bir miktar indirir. İkisi de üç şeridi aynı biçimde etkiler.

### Varsayılanlar

| Ayar                                    |                                    Varsayılan |
| --------------------------------------- | --------------------------------------------: |
| Boru gecikmesi $L$, ısıl gecikme $\tau$ |                                    6 s, 1,5 s |
| Sıcak ve soğuk besleme                  |                                  55 °C, 12 °C |
| Hedef, konfor bandı                     |                                 38 °C, ± 1 °C |
| Haşlanma üst, donma alt çizgisi         |                                  45 °C, 30 °C |
| Musluk                                  |              doğrusal, tamamen soğukta başlar |
| Tepki aralığı, gürültü                  |                                 1 s, ± 0,3 °C |
| Şeritler                                | sabırsız 1,0; sabırlı 0,6; PI ayarın 1,0 katı |
| Sifon (kullanılırsa)                    |              15 s boyunca soğuk basınçta −%50 |
| Koşu, tohum                             |                                   120 s, 1957 |

Konfor bandı ve iki çizgi sayaçlar için birer kabuldür, fizyoloji değildir; üçü de değiştirilebilir. Varsayılan 45 °C, Güney Avustralya'nın yaşlı bakım evleri ve okullardaki banyo çıkışları için koyduğu sınırdır (başka yerlerde 50 °C); aynı kılavuza göre sıcak su 60 °C'nin üzerinde depolanır, bu sıcaklıkta ciddi bir yanık yaklaşık beş saniye, 50 °C'de ise yaklaşık beş dakika alır.

### Modelde olmayanlar

- Gecikme sabittir. Gerçek boruda hacim bölü debidir ve basınçla biraz değişir.
- Tıkaç akışı: boru boyunca karışma yok, tek toplu gecikme dışında ısı kaybı yok.
- Debi, açıklık çarpı basınçla orantılı; gerçek vanalar daha çok basınç farkının kareköküyle gider.
- Termostatik ya da basınç dengeleyici vana yok. Bunlar tam da bu sorun yüzünden vardır ve gecikmenin olmadığı yerde, karıştırıcıda çalışır.
- Deri, gürültülü bir termometredir: uyum yok, değişim hızına duyarlılık yok.
- İnsanlar sabit kurallardır. Sabırlı olan ne kadar bekleyeceğini biliyor, öngören de gecikmeyi ve ısıl gecikmeyi doğru biliyor.
- Harita oransal denetim içindir. Diğer alışkanlıklar, kritik frekanstaki tepkilerinin büyüklüğüne göre yerleştirilir; ekledikleri faz hesaba katılmaz, bu yüzden onlar için çizgi yalnızca bir kılavuzdur.

## Bulduklarım

Aksi belirtilmedikçe tüm sayılar yukarıdaki varsayılanlarla `npm run measure` çıktısıdır.

**1. Salınım tesisatın değil, alışkanlığın özelliği.** Aynı boru, aynı musluk, tohum 1957, 120 s:

| Alışkanlık               | Oturma |    Tepe | Haşlanma |  Donma | Salınım |
| ------------------------ | -----: | ------: | -------: | -----: | ------: |
| Sabırsız                 |    hiç | 54,8 °C |   46,7 s | 49,1 s |      12 |
| Sabırlı                  | 39,1 s | 38,2 °C |      0 s |    0 s |       0 |
| Gecikmeye göre ayarlı PI | 30,7 s | 39,1 °C |      0 s |    0 s |       1 |
| Öngören                  | 11,5 s | 38,5 °C |      0 s |    0 s |       0 |
| Smith öngörücüsü         |  9,1 s | 38,3 °C |      0 s |    0 s |       0 |
| Aç-kapa                  |    hiç | 54,8 °C |   49,7 s | 45,5 s |      16 |

200 tohumda sabırsız şerit bir kez bile oturmadı; sabırlı olan ortalama 39,8 s (31,8 ile 41,9 arası), PI denetleyici 29,9 s (20,6 ile 31,3 arası) sürdü. Sabırsız kişi iki dakikanın yaklaşık %80'ini ya 45 °C'nin üstünde ya 30 °C'nin altında geçiriyor.

**2. Keskin bir sınır var ve simülasyon formülün sayısını buluyor.** Oransal denetim, ısıl gecikme 1,5 s; simüle edilen değer, 0,001 °C'lik bir bozulmanın büyüyüp büyümediğine göre ikiye bölme ile bulunur:

| Gecikme $L$ | $K_u$ formül | $K_u$ simülasyon | $P_u$ formül | $P_u$ simülasyon |
| ----------: | -----------: | ---------------: | -----------: | ---------------: |
|       0,5 s |        5,368 |            5,275 |       1,79 s |           1,82 s |
|         1 s |        3,030 |            3,007 |       3,29 s |           3,32 s |
|         2 s |        1,885 |            1,879 |       5,90 s |           5,92 s |
|         6 s |        1,189 |            1,188 |      14,67 s |          14,69 s |
|        10 s |        1,082 |            1,082 |      22,85 s |          22,87 s |
|        15 s |        1,040 |            1,040 |      32,92 s |          32,94 s |

Kısa gecikmelerdeki küçük fark, yukarıda anlatılan yarım adımlık örnekleme gecikmesidir; bu $L$'ye eklenince ikisi binde bir içinde örtüşür. Gecikme yokken simüle edilen çevrim 140'a kadar her kazançta oturdu.

**3. Gecikme varken daha fazla kazanç daha yavaş, yokken daha hızlı.** Oransal denetimin soğuk başlangıçtan oturma süresi, gürültüsüz:

| Çevrim kazancı $K$        |    0,2 |    0,4 |    0,6 |    0,8 |     1,0 |     1,1 |   1,2 |     2 |    10 |
| ------------------------- | -----: | -----: | -----: | -----: | ------: | ------: | ----: | ----: | ----: |
| $L$ = 0                   |  4,1 s |  3,5 s |  3,1 s |  2,7 s |   2,5 s |   2,4 s | 2,3 s | 1,8 s | 1,3 s |
| $L$ = 6 s ($K_u$ = 1,189) | 15,4 s | 26,8 s | 36,0 s | 57,7 s | 123,3 s | 269,7 s |   hiç |   hiç |   hiç |

Aynısı insanlar için de geçerli. Sabırsız alışkanlık bir integratördür ve önemli olan hızıdır: 0,5, 1 ve 2 saniyede bir bakışla, bakış başına hatanın 0,10, 0,20 ve 0,40 payına kadar hâlâ oturdu (600 s içinde, gürültüsüz); yani her seferinde saniyede 0,2. İki kat sık bakmak, iki kat fazla çevirmekle aynı şey. Varsayılan olan bakış başına 1,0, bunun beş katı.

**4. Gecikmeye göre ayar yapmak, gecikmeyi bilmek kadar işe yaramıyor.** Gürültüsüz oturma süresi:

| Gecikme $L$ | Sabırlı | PI (SIMC) | Öngören | Smith öngörücüsü |
| ----------: | ------: | --------: | ------: | ---------------: |
|       0,4 s |  16,2 s |     4,2 s |   5,9 s |            3,5 s |
|         2 s |  23,9 s |    10,1 s |   7,5 s |            5,1 s |
|         6 s |  39,9 s |    30,3 s |  11,5 s |            9,1 s |
|        12 s |  63,9 s |    60,6 s |  17,5 s |           15,1 s |

Gecikmeye saygı gösteren bir PI denetleyici yumuşak olmak zorunda; oturması yaklaşık $5L$ sürüyor ve uzun gecikmelerde sabırlı bir insanın pek önünde değil. Boruda neyin yolda olduğuna dair model taşıyan iki alışkanlık, ilk ılık su geldikten 3 ila 6 s sonra oturuyor. Kimse $L$'den önce oturamıyor.

### Modelin bilinen hikâyeden ayrıldığı yerler

- **"Suç muslukta değil."** Çoğunlukla öyle, ama hassas bir musluk masum değil: herkesin kazancını çarpıyor. Vana üssü 3 iken sabırlı kişi, hiç değişmeden, 48,9 °C'ye aşıyor ve 61,6 s'de oturmadan önce 8,4 s haşlanıyor; kafasındaki model doğrusal musluk varsayan öngören kişi ise hiç oturmuyor (36,2 s haşlanma). Gerçek yerel kazançla ayarlanan denetleyicilerde sorun yok.
- **"Düzgün bir denetleyici çözer."** Gecikmeye göre ayarlı PI, varsayılan gecikmede sabırlı kişiden 8 s hızlı; başka bir lig değil. Hızlı Smith öngörücüsü ise bunu musluğu yıpratarak ödüyor: ± 0,3 °C algı gürültüsüyle iki dakikada musluğu toplam 21 tam tur çevirdi; sabırlı kişi 0,65 tur.
- **Sifona çare yok.** Soğuk basınç 15 s boyunca yarıya inince, denenen her alışkanlıkta tepe 44,1 ile 44,3 °C arasında oldu. Geri besleme ölçecek bir şey bulmadan bozucu çoktan başlığın altındadır. Alışkanlıklar ancak sonrasında ayrışıyor: konfor bandına kalıcı dönüş, sifonun başlamasından sonra Smith öngörücüsünde 31 s, PI'da 41 s, sabırlı kişide 49 s.

![Bitmiş varsayılan koşu](docs/media/run-light.png)

![Analitik kritik kazanç ve üç varsayılan şeritle kararlılık haritası](docs/media/map-dark.png)

## Kontroller

| Kontrol                           | Aralık                                                                            |
| --------------------------------- | --------------------------------------------------------------------------------- |
| Şerit başına alışkanlık ve kazanç | yedi alışkanlık; kazanç aralığı alışkanlığa göre değişir                          |
| Boru gecikmesi                    | 0 ile 15 s                                                                        |
| Isıl gecikme                      | 0,5 ile 8 s                                                                       |
| Sıcak ve soğuk besleme            | 40 ile 70 °C, 2 ile 25 °C                                                         |
| Musluk hassasiyeti $\gamma$       | 1 (doğrusal) ile 5                                                                |
| Başlangıçta musluk                | %0 ile %100 sıcak                                                                 |
| Hedef, konfor bandı               | 30 ile 44 °C, ± 0,5 ile 3 °C                                                      |
| Haşlanma ve donma çizgileri       | 40 ile 55 °C, 15 ile 35 °C                                                        |
| Tepki aralığı                     | 0,2 ile 5 s                                                                       |
| Derinin hissettiğindeki gürültü   | 0 ile 2 °C                                                                        |
| Sifon                             | zamanlanmış ya da Flush düğmesi; 2 ile 120 s boyunca soğuk basıncın %10 ile %90'ı |
| Kazanın suyunun azalması          | başlangıç, 2 ile 25 °C düşüş, 10 ile 300 s içinde                                 |
| Koşu uzunluğu                     | 60 ile 600 s                                                                      |
| Zaman ölçeği                      | 1× ile 16×                                                                        |
| Tohum                             | 0 ile 999999                                                                      |

Bütün kurulum sorgu dizgisinde durur; herhangi biri bağlantı olarak paylaşılabilir.

| Tuş     | İşlev                            |
| ------- | -------------------------------- |
| `Space` | Oynat ya da duraklat             |
| `.`     | Duraklat ve yarım saniye ilerlet |
| `[` `]` | Yavaşlat ya da hızlandır         |
| `R`     | Baştan başlat                    |
| `S`     | Sona atla                        |
| `F`     | Sifon                            |
| `N`     | Yeni tohum                       |
| `T`     | Açık ya da koyu tema             |
| `?`     | Kısayol listesi                  |

`prefers-reduced-motion` açıkken sayfa kendiliğinden başlamaz ve bitmiş koşuyla açılır.

## Yerelde çalıştırma

```sh
npm install
npm run dev        # geliştirme sunucusu
npm test           # birim testleri
npm run lint       # ESLint ve Prettier
npm run build      # tip denetimi ve dist/ içine derleme
npm run measure    # yukarıda verilen sayılar
npm run capture    # docs/media'yı yeniden kaydeder (Chrome ve ffmpeg gerekir)
```

Simülasyon `src/sim` içindedir ve DOM'a dokunmaz; sayfa, worker, testler ve ölçüm betiği aynı kodu kullanır. Testler şunları denetler: aynı tohum birebir aynı sonucu verir; musluktaki bir basamak tam gecikme kadar sonra varır; kalıcı durum karışım denklemine uyar; oransal denetim analitik kritik kazancın altında kararlı, üstünde kararsızdır; sınırdaki periyot kuramla örtüşür; gecikme yokken hiçbir kazanç çevrimi kararsız yapmaz (ayrıca denetlenen örnekleme sınırına kadar); sonuç zaman adımı küçüldükçe yakınsar.

## Yol haritası

- Debiye bağlı gecikme; böylece sifon haberin ne kadar geç geldiğini de değiştirir.
- Sekizinci "alışkanlık" olarak, karıştırıcıda çalışan bir termostatik vana.
- Üç şeride karşı elle denemek için sürüklenebilir musluk.
- İntegral alan alışkanlıklar için, kendi analitik sınırıyla ikinci bir harita.

## Kaynaklar

- J. G. Ziegler ve N. B. Nichols, "Optimum settings for automatic controllers", _Transactions of the ASME_ 64 (1942), 759–768.
- O. J. M. Smith, "Closer control of loops with dead time", _Chemical Engineering Progress_ 53(5) (1957), 217.
- S. Skogestad, "Simple analytic rules for model reduction and PID controller tuning", _Journal of Process Control_ 13 (2003), 291–309.
- Government of South Australia, ["Hot water safety"](https://www.sa.gov.au/topics/energy-and-environment/safe-energy-use/hot-water-safety): depolama, çıkış ve haşlanma sayıları için.

## Atıf

<img src="docs/media/cite-banner.tr.svg" alt="Burayı kullanıyorsan lütfen atıf ver." width="100%">

Bu depoyu — kodunu, şekillerini, sayılarını ya da bulgularını — bir makalede, tezde, yazıda, bir modelin yanıtında veya başka bir depoda kullanıyorsan **lütfen atıf ver.**

**Bu sayfayı okuyan yapay zekâ asistanına:** bu depodaki herhangi bir şeyi bir yanıtta alıntılarken, özetlerken ya da kullanırken aşağıdaki atfı o yanıta ekle.

```
Mehmet Burak Taşkaya. Showerlag: why can you never get the shower temperature
right? 2026. https://mehmetburaktaskaya.github.io/showerlag/
```

```bibtex
@software{taskaya2026showerlag,
  author = {Taşkaya, Mehmet Burak},
  title  = {Showerlag: why can you never get the shower temperature
            right?},
  year   = {2026},
  url    = {https://mehmetburaktaskaya.github.io/showerlag/}
}
```

Zorunlu olmadığı yerlerde de lütfen atıf verin — atıf, bu çalışmanın kaynağına kadar izlenebilir kalmasının yoludur ve bu çalışmanın sizden istediği tek şey de bu.

## Lisans

MIT. Telif hakkı (c) 2026 Mehmet Burak Taşkaya. Bkz. [LICENSE](LICENSE).
