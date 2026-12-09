// The fixed vocabulary of the monthly statement analysis — the same rules as
// the `aylik-ekstre-analizi` skill, so its CSVs and ours are interchangeable.

export const CATEGORIES = [
  "Motosiklet, Akaryakıt & Ulaşım",
  "Sigorta, BES & Poliçe",
  "E-Ticaret & Giyim",
  "Restoran & Dışarıda Yemek (1.000 TL+)",
  "Günlük Kahve & Kafe (< 1.000 TL)",
  "Sağlık, Eczane & Spor",
  "Yazılım, Dijital Abonelik & Vergi/Resmi",
  "Fatura & Telekomünikasyon",
  "Market, Ev & Hırdavat",
  "Ticari / Özel & Diğer",
] as const;

export type Category = (typeof CATEGORIES)[number];

export const RESTAURANT: Category = "Restoran & Dışarıda Yemek (1.000 TL+)";
export const CAFE: Category = "Günlük Kahve & Kafe (< 1.000 TL)";
export const OTHER: Category = "Ticari / Özel & Diğer";
// The restaurant/café split is by single-transaction amount (skill rule 3.4/3.5).
export const RESTAURANT_THRESHOLD_KURUS = 1000_00;

export type BankKey = "vakifbank" | "enpara" | "yapikredi" | "denizbank";

// Each bank's cards are reported separately (main / virtual / extra), but a
// bank sends one statement and is paid once — that's the Payments entry.
export const BANKS: { key: BankKey; name: string; appCardId: string; cards: string[] }[] = [
  {
    key: "vakifbank",
    name: "VakıfBank World",
    appCardId: "card-vakifbank",
    cards: ["VakıfBank World – Asıl Kart (4799)", "VakıfBank World – İkinci Kart (6501)"],
  },
  {
    key: "enpara",
    name: "Enpara.com",
    appCardId: "card-enpara",
    cards: ["Enpara.com – Asıl Kart (8024)", "Enpara.com – Sanal Kart (3054)"],
  },
  {
    key: "yapikredi",
    name: "Yapı Kredi World Platinum",
    appCardId: "card-yapikredi",
    cards: ["Yapı Kredi World Platinum – Fiziki (2592)", "Yapı Kredi World Platinum – Dijital (4014)"],
  },
  {
    key: "denizbank",
    name: "DenizBank",
    appCardId: "card-denizbank",
    cards: ["DenizBank – Asıl Kart (3728)", "DenizBank – Ek Kart (7007)"],
  },
];

export const CARD_LABELS = BANKS.flatMap((b) => b.cards);

export function bankOfCard(label: string): BankKey | undefined {
  return BANKS.find((b) => b.cards.includes(label))?.key;
}
