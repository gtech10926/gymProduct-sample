import type { Currency } from "./types";

const LOCALE: Record<Currency, string> = { INR: "en-IN", AED: "en-AE", USD: "en-US", GBP: "en-GB" };

export function formatMoney(minor: number, currency: Currency): string {
  return new Intl.NumberFormat(LOCALE[currency], {
    style: "currency",
    currency,
    maximumFractionDigits: minor % 100 === 0 ? 0 : 2,
  }).format(minor / 100);
}

/** Compact amounts for KPI tiles: ₹1.42L, ₹2.1Cr for INR; 12.4K for others. */
export function formatMoneyCompact(minor: number, currency: Currency): string {
  const major = minor / 100;
  if (currency === "INR") {
    if (Math.abs(major) >= 1e7) return `₹${trim(major / 1e7)}Cr`;
    if (Math.abs(major) >= 1e5) return `₹${trim(major / 1e5)}L`;
    if (Math.abs(major) >= 1e3) return `₹${trim(major / 1e3)}K`;
    return formatMoney(minor, currency);
  }
  return new Intl.NumberFormat(LOCALE[currency], {
    style: "currency",
    currency,
    notation: "compact",
    maximumFractionDigits: 1,
  }).format(major);
}

function trim(n: number): string {
  return n.toFixed(2).replace(/\.?0+$/, "");
}

/** Parses a user-entered major-unit amount ("1,500.50") into minor units. Returns NaN if invalid. */
export function parseMoneyInput(v: string): number {
  const clean = v.replace(/[,\s]/g, "");
  if (!/^\d+(\.\d{1,2})?$/.test(clean)) return NaN;
  return Math.round(parseFloat(clean) * 100);
}

export function currencySymbol(currency: Currency): string {
  return (
    new Intl.NumberFormat(LOCALE[currency], { style: "currency", currency })
      .formatToParts(0)
      .find((p) => p.type === "currency")?.value ?? currency
  );
}
