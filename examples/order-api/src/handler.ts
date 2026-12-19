import {
  applyDiscount,
  invoicePath,
  isCompanyEmail,
  mergePrefs,
  orderTotal,
  parseCoupon,
  parseQuantity,
} from "./orders.ts";

/** Framework-agnostic request, shaped like Express/Fastify after body parsing. */
export interface Request {
  params: Record<string, string>;
  query: Record<string, string>;
  body: unknown;
}

export interface Response {
  status: number;
  body: unknown;
}

const CATALOG: Record<string, number> = { WIDGET: 19.99, GADGET: 5 };

interface CreateOrderBody {
  sku: string;
  email: string;
  coupon?: string;
}

/** POST /orders?qty=2   body: { sku, email, coupon? } */
export function createOrder(req: Request): Response {
  const body = req.body as CreateOrderBody;
  if (!isCompanyEmail(body.email)) {
    return { status: 403, body: { error: "company accounts only" } };
  }
  const price = CATALOG[body.sku];
  if (price === undefined) {
    return { status: 404, body: { error: "unknown sku" } };
  }
  const quantity = parseQuantity(req.query.qty);
  let total = orderTotal([{ sku: body.sku, price, quantity }]);
  if (body.coupon) total = applyDiscount(total, parseCoupon(body.coupon));
  return { status: 201, body: { total } };
}

/** GET /invoices/:id */
export function getInvoice(req: Request): Response {
  return { status: 200, body: { file: invoicePath(req.params.id) } };
}

/** PUT /prefs   body: preferences JSON, merged into the user's saved prefs. */
export function updatePrefs(req: Request, saved: Record<string, unknown>): Response {
  try {
    mergePrefs(saved, req.body as Record<string, unknown>);
  } catch {
    // ignore malformed prefs
  }
  return { status: 200, body: saved };
}
