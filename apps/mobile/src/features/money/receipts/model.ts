/**
 * Reading a receipt (spec section 5, Attach receipt): the photo stays on the
 * phone; on-device text recognition gives lines of text, and this works out the
 * amount, the shop and the date to fill an expense. Pure, so it is unit-tested.
 * The user checks everything before saving.
 */

const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
const TOTAL_WORDS = /\b(grand\s*total|total\s*amount|net\s*amount|amount\s*payable|amount\s*due|net\s*payable|total|to\s*pay|paid)\b/i;
const NOT_TOTAL = /\b(sub\s*total|subtotal|total\s*items|total\s*qty|quantity|savings|discount|tax|gst|cgst|sgst|round)\b/i;
const NOT_SHOP = /\b(invoice|bill\s*no|receipt|gstin|gst|tax|date|time|phone|ph|tel|mob|cashier|table|order|token|www|http|@|thank)\b/i;

export type ReceiptRead = {
  amountPaise: number | null;
  merchant: string | null;
  /** YYYY-MM-DD, or null when no date was found (the form keeps today). */
  date: string | null;
};

/** Money-looking numbers on a line: "1,234.50", "₹ 499", "Rs.120.00". */
function amountsIn(line: string): number[] {
  const out: number[] = [];
  for (const m of line.matchAll(/(?:₹|rs\.?|inr)?\s*(\d{1,3}(?:,\d{2,3})+(?:\.\d{1,2})?|\d+\.\d{2}|\d{1,6})(?!\s*%)/gi)) {
    const n = Number(m[1].replace(/,/g, ''));
    if (Number.isFinite(n) && n > 0 && n < 10_000_000) out.push(Math.round(n * 100));
  }
  return out;
}

/** The total: the largest amount on a "Total" line; otherwise the largest money-like amount (with paise or ₹). */
export function readAmount(lines: string[]): number | null {
  const totals = lines.filter((l) => TOTAL_WORDS.test(l) && !NOT_TOTAL.test(l)).flatMap(amountsIn);
  if (totals.length) return Math.max(...totals);
  const moneyish = lines.flatMap((l) => (/(₹|rs\.?|inr|\d+\.\d{2})/i.test(l) && !NOT_TOTAL.test(l) ? amountsIn(l) : []));
  return moneyish.length ? Math.max(...moneyish) : null;
}

/** The shop: the first line near the top with words that isn't a heading like "Tax invoice". */
export function readMerchant(lines: string[]): string | null {
  for (const raw of lines.slice(0, 6)) {
    const line = raw.trim();
    const letters = line.replace(/[^a-z]/gi, '');
    if (letters.length < 3 || NOT_SHOP.test(line) || /\d{5,}/.test(line)) continue;
    const words = line.replace(/[^a-z0-9&' ]/gi, ' ').replace(/\s+/g, ' ').trim();
    return words
      .toLowerCase()
      .split(' ')
      .slice(0, 4)
      .map((w) => (w.length > 2 ? w[0].toUpperCase() + w.slice(1) : w))
      .join(' ');
  }
  return null;
}

const pad = (n: number) => String(n).padStart(2, '0');

/** The date: 12/11/2026, 12-11-26, 12 Nov 2026, Nov 12, 2026 or 2026-11-12. Never after today. */
export function readDate(lines: string[], today: string): string | null {
  const text = lines.join(' ').toLowerCase();
  const valid = (y: number, m: number, d: number) => {
    const year = y < 100 ? 2000 + y : y;
    const dt = new Date(Date.UTC(year, m - 1, d));
    if (dt.getUTCFullYear() !== year || dt.getUTCMonth() !== m - 1 || dt.getUTCDate() !== d) return null;
    const iso = `${year}-${pad(m)}-${pad(d)}`;
    return iso <= today && year >= 2000 ? iso : null;
  };
  const iso = /\b(20\d{2})-(\d{1,2})-(\d{1,2})\b/.exec(text);
  if (iso) {
    const r = valid(Number(iso[1]), Number(iso[2]), Number(iso[3]));
    if (r) return r;
  }
  const dmy = /\b(\d{1,2})[/.-](\d{1,2})[/.-](\d{2,4})\b/.exec(text);
  if (dmy) {
    // Indian receipts write the day first.
    const r = valid(Number(dmy[3]), Number(dmy[2]), Number(dmy[1]));
    if (r) return r;
  }
  const named = new RegExp(`\\b(\\d{1,2})[\\s-]*(${MONTHS.join('|')})[a-z]*[\\s,-]*(\\d{2,4})\\b`).exec(text);
  if (named) {
    const r = valid(Number(named[3]), MONTHS.indexOf(named[2]) + 1, Number(named[1]));
    if (r) return r;
  }
  const us = new RegExp(`\\b(${MONTHS.join('|')})[a-z]*\\s+(\\d{1,2}),?\\s+(\\d{4})\\b`).exec(text);
  if (us) {
    const r = valid(Number(us[3]), MONTHS.indexOf(us[1]) + 1, Number(us[2]));
    if (r) return r;
  }
  return null;
}

export function readReceipt(lines: string[], today: string): ReceiptRead {
  const clean = lines.map((l) => l.trim()).filter(Boolean);
  return { amountPaise: readAmount(clean), merchant: readMerchant(clean), date: readDate(clean, today) };
}
