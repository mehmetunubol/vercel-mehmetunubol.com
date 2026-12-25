import { BANKS, CATEGORIES } from "@/lib/statements/rules";

// The `aylik-ekstre-analizi` skill's extraction and categorisation rules,
// as instructions for Gemini. Amount/category post-processing that can be
// done deterministically (restaurant/café threshold, reconciliation) is
// enforced again in analysis.ts rather than trusted.
export function buildStatementPrompt(donem: string): string {
  const cards = BANKS.map((b) => `- ${b.key}: ${b.cards.map((c) => `"${c}"`).join(", ")}`).join("\n");
  return `Sen bir kredi kartı ekstresi analiz asistanısın. Ekteki PDF, ${donem} dönemine ait bir bankanın kredi kartı ekstresi (asıl, sanal/dijital ve ek kartları içerebilir). Aşağıdaki kurallarla veriyi çıkar ve SADECE istenen JSON'u döndür.

## Veri çıkarma kuralları
- Sadece DÖNEM İÇİ harcamaları ve bu döneme YANSIYAN TAKSİTLERİ al. Önceki dönemden devreden borcu ve yapılan borç ödemelerini işlem olarak ALMA.
- Puan/kampanya indirimleri ve iadeler NEGATİF tutarlı ayrı satırlardır; açıklamasının sonuna " iade" veya " indirim" ekle.
- Dövizli işlemlerde TL karşılığını kullan.
- Ücret, faiz ve BSMV satırları ekstrede dönem içi harcamaya dahilse işlem olarak al.
- Her işlem tek satır; çift sayım yapma.

## statements (her ekstre için bir kayıt)
- bank: aşağıdaki anahtarlardan biri, tanınmayan banka için "other".
- dueDate: son ödeme tarihi, YYYY-MM-DD.
- statementBalance: ekstrenin dönem borcu / ödenecek toplam tutar (bankanın yazdığı).
- cards: o ekstredeki her kart AYRI kayıt (asıl, sanal/dijital, ek kart birleştirilmez). label tam olarak aşağıdaki etiketlerden biri olmalı; netSpending o kartın dönem içi net harcaması (iade/indirimler düşülmüş).

Kart etiketleri (tam metin, en dash "–" ile):
${cards}

## transactions (her ekstre satırı için bir kayıt)
- tarih: ekstredeki işlem tarihi, YYYY-MM-DD. Taksitlerde orijinal alışveriş tarihi.
- kart: yukarıdaki kart etiketlerinden biri.
- kategori: aşağıdaki 10 kategoriden birinin TAM adı.
- aciklama: normalize edilmiş işyeri adı (örn. "TRENDYOL", "KONTRBUS", "ANTHROPIC/CLAUDE").
- tutar_tl: "1350.45" biçiminde, nokta ondalıklı, binlik ayırıcı yok; iade/indirim negatif.
- taksit: taksitli işlemde "yansıyan/toplam" (örn. "2/10"), tek çekimde "".
- uncertain: işyeri/kişi aşağıdaki kurallarla net eşleşmiyorsa true (kullanıcı kontrol edecek), yoksa false.

Bir kartın işlemlerinin tutar_tl toplamı, o kartın netSpending değerine kuruşu kuruşuna eşit olmalı.

## Kategoriler ve eşleştirme kuralları
${CATEGORIES.map((c, i) => `${i + 1}. ${c}`).join("\n")}

1. Motosiklet, Akaryakıt & Ulaşım: FATURAMATİK ELEKTRON (motosiklet taksidi), KOLAT MOTOSİKLET, MOTOGAR ve diğer motosiklet/araç servisleri; tüm akaryakıt istasyonları (YÜKSEL PETROL, POAŞ, EGENAR, AYTEMİZ, BAŞARI AKARYAKIT, ATARLAR PETROL), HGS, UBER / OTOPARK.
2. Sigorta, BES & Poliçe: HDI FİBA EMEKLİLİK, ALLIANZ BES, ALLIANZ SİGORTA, UNICO SİGORTA, TÜMOPARSAN vb.
3. E-Ticaret & Giyim: TRENDYOL, HEPSİBURADA, DEFACTO, MAVİ, DEICHMANN, EBEBEK, AYDIN FORUM vb.
4. Restoran & Dışarıda Yemek (1.000 TL+): TEK SEFERDE 1.000 TL ve üzeri restoran, kafe ve online yemek siparişleri (AKKAYA ASPAVA, HARRABE CAFE, PARK KULÜP, KONYA SEFASI, ZİYAFET PİDE, AYDIN EFELER YEDİEYL, büyük YEMEKSEPETİ siparişleri vb.).
5. Günlük Kahve & Kafe (< 1.000 TL): 1.000 TL altındaki kahve, kafe ve atıştırmalık harcamaları (KONTRBÜS, THE COMPANY COFFEE, KÖZZZ, MACK BEAR, VOOBEE ARTİSAN, KAHVE DÜNYASI, SBX, CHOCOLABS, küçük YEMEKSEPETİ siparişleri vb.). Aynı mekanın 1.000 TL altı işlemleri buraya gelir.
6. Sağlık, Eczane & Spor: ÖZGÜR USLU (doktor — her zaman Sağlık), KLİNİK AYDIN, ÖZEL AYDINKENT SAĞLIK, tüm eczaneler (AKA, GÜLCE, KAYA), ARMY FIT.
7. Yazılım, Dijital Abonelik & Vergi/Resmi: ANTHROPIC / CLAUDE, APPLE.COM/BILL, FACEBOOK ADS, TUYA, TODTV, SGK PRİM TAHSİLATI, KORDON V.D., EFELER V.D.
8. Fatura & Telekomünikasyon: AYDEM (elektrik), ENERYA (doğalgaz), ASKİ (su), TÜRK TELEKOM, TURKCELL.
9. Market, Ev & Hırdavat: MİGROS HEMEN, BİM, FİLE, ŞOK, PEKDEMİR, BULUT HIRDAVAT, IKEA, TEKNOSA, HAYATSU, ALA SAĞLAM KURUYEMİŞ.
10. Ticari / Özel & Diğer: yukarıdakilere girmeyen özel transfer ve diğer kalemler (İyzico/SuitalSancak, Recep Cengiz, Melik Madencilik vb.). Bu kurallarda geçmeyen belirsiz bir işyeri veya şahıs ismi için uncertain=true yap.`;
}
