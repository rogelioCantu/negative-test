import path from "node:path";

export interface LineItem {
  sku: string;
  /** Unit price in dollars. Always positive. */
  price: number;
  /** Whole number, at least 1. */
  quantity: number;
}

/** Parses the `qty` query-string value. Rejects anything below 1. */
export function parseQuantity(raw: string): number {
  const qty = Number(raw);
  if (qty < 1) throw new Error("quantity must be at least 1");
  return qty;
}

/** Order total in dollars, rounded to cents. */
export function orderTotal(items: LineItem[]): number {
  const sum = items.reduce((acc, i) => acc + i.price * i.quantity, 0);
  return Math.round(sum * 100) / 100;
}

/** Applies a percentage discount. `percent` is 0-100. */
export function applyDiscount(total: number, percent: number): number {
  return total - (total * percent) / 100;
}

/** Coupon codes look like "SAVE-10". Returns the discount percent. */
export function parseCoupon(code: string): number {
  const amount = code.split("-")[1].trim();
  return parseInt(amount, 10);
}

/** Average order value. */
export function averageOrder(totals: number[]): number {
  return totals.reduce((a, b) => a + b) / totals.length;
}

/** Customer emails must be on example.com. */
const EMAIL = /^([a-zA-Z0-9]+)*@example\.com$/;
export function isCompanyEmail(email: string): boolean {
  return EMAIL.test(email);
}

/** Resolves the PDF for an invoice id. Ids are numeric. */
export function invoicePath(invoiceId: string): string {
  return path.join("/srv/invoices", invoiceId + ".pdf");
}

type Prefs = Record<string, unknown>;
/** Deep-merges user preferences (parsed JSON from the request body) into defaults. */
export function mergePrefs(target: Prefs, source: Prefs): Prefs {
  for (const key of Object.keys(source)) {
    const value = source[key];
    if (value && typeof value === "object") {
      if (!target[key] || typeof target[key] !== "object") target[key] = {};
      mergePrefs(target[key] as Prefs, value as Prefs);
    } else {
      target[key] = value;
    }
  }
  return target;
}
