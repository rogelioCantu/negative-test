// Probes written by /negative-test for examples/order-api. Each asserts the CORRECT
// behavior, so every probe here fails on purpose against the buggy example.
// Run: npm run probe   (Node 23.6+; Node 22.6+ with --experimental-strip-types)
import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { createOrder, getInvoice, updatePrefs, type Request } from "./src/handler.ts";
import { averageOrder, orderTotal } from "./src/orders.ts";

const req = (r: Partial<Request>): Request => ({ params: {}, query: {}, body: {}, ...r });
const NO_QTY = Symbol("no qty");
const order = (body: unknown, qty: string | typeof NO_QTY = "1") =>
  createOrder(req({ query: qty === NO_QTY ? {} : { qty }, body }));
const ok = { sku: "WIDGET", email: "buyer@example.com" };

// Bugs: reachable from untrusted input, probed through the handler
test("1 PUT /prefs: __proto__ in body does not pollute Object.prototype", () => {
  updatePrefs(req({ body: JSON.parse('{"__proto__": {"isAdmin": true}}') }), {});
  const polluted = ({} as Record<string, unknown>).isAdmin;
  delete (Object.prototype as Record<string, unknown>).isAdmin;
  assert.equal(polluted, undefined);
});

test("2 GET /invoices/:id: traversal id stays inside /srv/invoices", () => {
  const res = getInvoice(req({ params: { id: "../../etc/passwd" } }));
  assert.ok(String((res.body as { file: string }).file).startsWith("/srv/invoices/"), JSON.stringify(res.body));
});

test("3 POST /orders: hostile email returns within 2s (ReDoS)", () => {
  const handler = fileURLToPath(new URL("./src/handler.ts", import.meta.url));
  const run = (email: string) => spawnSync(process.execPath, ["--input-type=module", "-e",
    `import { createOrder } from ${JSON.stringify(handler)};
     createOrder({ params: {}, query: { qty: "1" }, body: { sku: "WIDGET", email: ${JSON.stringify(email)} } });`],
    { timeout: 2000 });
  const benign = run("buyer@example.com");
  assert.equal(benign.status, 0, "benign call must succeed, else the probe is broken: " + benign.stderr);
  const hostile = run("a".repeat(30) + "@example.co");
  assert.notEqual(hostile.signal, "SIGTERM", "timed out after 2s");
});

test("4 POST /orders: coupon SAVE-150 does not make the total negative", () => {
  const res = order({ ...ok, coupon: "SAVE-150" });
  assert.ok(res.status !== 201 || (res.body as { total: number }).total >= 0, JSON.stringify(res));
});

for (const qty of ["abc", NO_QTY, "1.5"] as const) {
  test(`5 POST /orders: qty=${qty === NO_QTY ? "(missing)" : qty} is rejected, not priced`, () => {
    let res;
    try { res = order(ok, qty); } catch { return; } // throwing = rejected (500 is finding 9's concern)
    assert.notEqual(res.status, 201, JSON.stringify(res));
  });
}

for (const sku of ["constructor", "__proto__", "toString"]) {
  test(`6 POST /orders: sku "${sku}" is unknown (404), not priced`, () => {
    assert.equal(order({ ...ok, sku }).status, 404);
  });
}

test("7 POST /orders: coupon SAVE-abc does not produce a NaN total", () => {
  const res = order({ ...ok, coupon: "SAVE-abc" });
  assert.ok(res.status !== 201 || !Number.isNaN((res.body as { total: number }).total), JSON.stringify(res));
});

test("8 POST /orders: coupon SAVE10 gives a clear error, not a TypeError", () => {
  assert.doesNotThrow(() => order({ ...ok, coupon: "SAVE10" }));
});

test("9 POST /orders: null body gets a 4xx, not a TypeError", () => {
  let res;
  assert.doesNotThrow(() => { res = order(null); });
  assert.ok(res!.status >= 400 && res!.status < 500);
});

test("10a PUT /prefs: null body is not a silent 200", () => {
  assert.notEqual(updatePrefs(req({ body: null }), { theme: "dark" }).status, 200);
});

test("10b PUT /prefs: 20k-deep body is not half-applied and reported as 200", () => {
  const deep: Record<string, unknown> = { theme: "light" };
  let cur: Record<string, unknown> = deep;
  for (let i = 0; i < 20000; i++) { cur.n = {}; cur = cur.n as Record<string, unknown>; }
  const saved: Record<string, unknown> = { theme: "dark" };
  const res = updatePrefs(req({ body: deep }), saved);
  assert.notEqual(res.status, 200, `200 returned; theme was half-applied: ${saved.theme}`);
});

// Found by the first blind eval run, verified and added to the answer key
test("11 POST /orders: email with empty local part '@example.com' is rejected", () => {
  assert.notEqual(order({ sku: "WIDGET", email: "@example.com" }).status, 201);
});

test("12 PUT /prefs: a string body is not merged character by character", () => {
  const saved: Record<string, unknown> = { theme: "dark" };
  updatePrefs(req({ body: "evil" }), saved);
  assert.deepEqual(saved, { theme: "dark" });
});

test("13 POST /orders: qty=0 gets a 4xx, not an uncaught error (500)", () => {
  let res;
  assert.doesNotThrow(() => { res = order(ok, "0"); });
  assert.ok(res!.status >= 400 && res!.status < 500);
});

// Hardening: internal only, no current caller breaks it
test("H1 orderTotal rejects negative quantity", () => {
  assert.ok(orderTotal([{ sku: "A", price: 10, quantity: -3 }]) >= 0);
});

// Unclear intent: nothing says what should happen
test("U1 averageOrder([]) does not throw", () => {
  assert.doesNotThrow(() => averageOrder([]));
});
