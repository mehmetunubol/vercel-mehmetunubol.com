// Money as integer kuruş — never floats, so sums reconcile to the kuruş.

// Accepts "1350.45", "1350,45", "1.350,45", "1,350.45", "-243", "+243,00 TL",
// or a number. Returns null for anything that isn't an amount.
export function parseKurus(value: unknown): number | null {
  if (typeof value === "number") {
    return Number.isFinite(value) ? Math.round(value * 100) : null;
  }
  if (typeof value !== "string") return null;
  let s = value.replace(/\s|TL|₺/gi, "");
  if (!s) return null;
  let sign = 1;
  if (s.startsWith("-") || s.startsWith("−")) {
    sign = -1;
    s = s.slice(1);
  } else if (s.startsWith("+")) {
    s = s.slice(1);
  }
  if (!/^[\d.,]+$/.test(s)) return null;

  // The last separator followed by exactly 1–2 digits is the decimal mark;
  // every other separator is a thousands separator.
  const match = s.match(/^(.*?)[.,](\d{1,2})$/);
  const whole = (match?.[1] ?? s).replace(/[.,]/g, "");
  const fraction = (match?.[2] ?? "").padEnd(2, "0");
  if (!/^\d+$/.test(whole || "0")) return null;
  return sign * (Number(whole || "0") * 100 + Number(fraction));
}

// 135045 → "1350.45" (CSV format: dot decimal, no thousands separator).
export function formatKurus(kurus: number): string {
  const sign = kurus < 0 ? "-" : "";
  const abs = Math.abs(kurus);
  return `${sign}${Math.floor(abs / 100)}.${String(abs % 100).padStart(2, "0")}`;
}

// 135045 → "1.350,45" (Turkish display).
export function formatKurusTr(kurus: number): string {
  const sign = kurus < 0 ? "-" : "";
  const abs = Math.abs(kurus);
  const whole = String(Math.floor(abs / 100)).replace(/\B(?=(\d{3})+(?!\d))/g, ".");
  return `${sign}${whole},${String(abs % 100).padStart(2, "0")}`;
}
