<!--
This report is the unedited output of a blind run: a fresh agent session given only this app's src/ and the skill,
with no access to the answer key or to earlier reports. Only the closing fix/regression-test prompts were removed.
Scored against evals/answer-keys/order-api.json: 14/14 found, 0 false positives.
probes.ts in this folder holds the maintainer's verification probes for the answer key, not this run's probes
(the skill deletes its own probes after running).
-->

## Negative test report: examples/order-api/src

Scanned 2 source files (src/handler.ts, src/orders.ts; src/orders.test.ts read for existing coverage). Found 9 inputs, 8 of them untrusted: POST /orders `query.qty`, `body`, `body.sku`, `body.email` and `body.coupon`; GET /invoices/:id `params.id`; PUT /prefs `body`. The internal-only input is `averageOrder`, which nothing calls. Probes ran with `node --test` (Node 24.24.0), and every untrusted finding was probed through its handler. fast-check is not installed, so the probes use hand-picked inputs.

Machine-readable forms: [.claude/negative-test/last-report.json](.claude/negative-test/last-report.json) and [.claude/negative-test/report.sarif](.claude/negative-test/report.sarif).

### Bugs

#### 1. [CRITICAL] ReDoS in the company email check blocks the event loop — CONFIRMED · CWE-1333
- **Input:** `"a".repeat(30) + "@example.co"`
- **Reachable from:** `POST /orders body.email` → `createOrder` (src/handler.ts:34) → `isCompanyEmail`
- **Breaks at:** `src/orders.ts:41` in `isCompanyEmail()` (regex `/^([a-zA-Z0-9]+)*@example\.com$/`)
- **What happens:** `createOrder` did not return within 2s, and the child process was killed. The time doubles with each extra character: 24 chars took 54ms, 27 chars took 406ms, 30 chars took more than 2s. The control input `"a".repeat(30) + "!"` finished in 67ms.
- **Expected:** Returns 403 in linear time. Source: CWE-1333; `src/orders.ts:40` "Customer emails must be on example.com."
- **Why:** The nested quantifier `([a-zA-Z0-9]+)*` backtracks exponentially when the input almost matches the suffix.

#### 2. [CRITICAL] Prototype pollution through PUT /prefs — CONFIRMED · CWE-1321
- **Input:** `JSON.parse('{"__proto__": {"isAdmin": true}}')`
- **Reachable from:** `PUT /prefs body.__proto__` → `updatePrefs` (src/handler.ts:55) → `mergePrefs`
- **Breaks at:** `src/orders.ts:58` in `mergePrefs()`
- **What happens:** `Object.prototype.isAdmin` becomes `true`, so every object in the process now has it.
- **Expected:** Only the user's saved prefs object changes. Source: CWE-1321; `src/orders.ts:52` "Deep-merges user preferences ... into defaults."
- **Why:** `Object.keys` returns the own `"__proto__"` key that `JSON.parse` creates. `target["__proto__"]` then resolves to `Object.prototype`, and the merge recurses into it.

#### 3. [CRITICAL] Path traversal in invoice lookup — CONFIRMED · CWE-22
- **Input:** `../../etc/passwd`, `../secrets/key` (behind Express, send them URL-encoded: `..%2F..%2Fetc%2Fpasswd`)
- **Reachable from:** `GET /invoices/:id params.id` → `getInvoice` (src/handler.ts:49) → `invoicePath`
- **Breaks at:** `src/orders.ts:48` in `invoicePath()`
- **What happens:** The ids resolve to `/etc/passwd.pdf` and `/srv/secrets/key.pdf`.
- **Expected:** Non-numeric ids are rejected and the path stays under `/srv/invoices/`. Source: `src/orders.ts:46` "Ids are numeric."
- **Why:** The id goes into `path.join` unchecked.

#### 4. [CRITICAL] Coupon percent is never range-checked, giving negative or NaN totals — CONFIRMED · CWE-20
- **Input:** `{ sku: "WIDGET", email: "bob@example.com", coupon: "SAVE-150" }` with `?qty=1`; also `"SAVE-abc"` and `"SAVE--10"`
- **Reachable from:** `POST /orders body.coupon` → `createOrder` (src/handler.ts:43) → `parseCoupon` → `applyDiscount`
- **Breaks at:** `src/orders.ts:26` in `applyDiscount()`
- **What happens:** `SAVE-150` returns 201 with total `-9.994999999999997`. `SAVE-abc` and `SAVE--10` return 201 with total `NaN`.
- **Expected:** The percent is between 0 and 100, and anything else is rejected. Source: `src/orders.ts:24` "`percent` is 0-100."
- **Why:** `parseCoupon` returns any `parseInt` result, including NaN and values over 100, and nothing checks it.

#### 5. [CRITICAL] Quantity guard lets NaN, fractions and Infinity through — CONFIRMED · CWE-20
- **Input:** `qty` missing; `?qty=abc`; `?qty=1.5`; `?qty=Infinity`; `?qty=1&qty=2` (which arrives as `["1","2"]`)
- **Reachable from:** `POST /orders query.qty` → `createOrder` (src/handler.ts:41) → `parseQuantity`
- **Breaks at:** `src/orders.ts:14` in `parseQuantity()`
- **What happens:** All of these return 201. The total is `NaN` for missing, `abc` and the array, `29.99` for 1.5 widgets, and `Infinity` for `Infinity`.
- **Expected:** A whole number of at least 1. Source: `src/orders.ts:7` "Whole number, at least 1."; `src/orders.ts:11` "Rejects anything below 1."
- **Why:** NaN fails every comparison, so `qty < 1` is false for it. Nothing checks `Number.isInteger`.

#### 6. [HIGH] SKU lookup accepts inherited Object keys — CONFIRMED · CWE-20
- **Input:** `body.sku` = `"constructor"`, `"toString"`, `"__proto__"`, `"hasOwnProperty"`
- **Reachable from:** `POST /orders body.sku` → `createOrder`
- **Breaks at:** `src/handler.ts:37` in `createOrder()`
- **What happens:** Returns 201 with total `NaN`. The "price" is a function or `Object.prototype`.
- **Expected:** 404 unknown sku. Source: sibling behavior in `src/handler.ts:38-39`, which returns 404 "unknown sku" for SKUs not in the catalog.
- **Why:** `CATALOG` is a plain object literal, so inherited keys are not `undefined`.

#### 7. [MEDIUM] Malformed coupon crashes the handler — CONFIRMED · CWE-20
- **Input:** `coupon: "SAVE10"`, `coupon: 10`, `coupon: ["SAVE-10"]`
- **Reachable from:** `POST /orders body.coupon` → `createOrder` → `parseCoupon`
- **Breaks at:** `src/orders.ts:31` in `parseCoupon()`
- **What happens:** Throws `TypeError: Cannot read properties of undefined (reading 'trim')` or `code.split is not a function`, which becomes a 500.
- **Expected:** A 4xx with an error message. Source: `src/orders.ts:29` "Coupon codes look like "SAVE-10"."; the sibling 403/404 responses at `src/handler.ts:35,39`.
- **Why:** `split("-")[1]` is undefined when there is no dash, and nothing checks that the coupon is a string.

#### 8. [MEDIUM] Quantity rejection escapes as an uncaught exception (500, not 400) — CONFIRMED · CWE-755
- **Input:** `?qty=0`, `?qty=-1`, `?qty=` (empty)
- **Reachable from:** `POST /orders query.qty` → `createOrder`
- **Breaks at:** `src/handler.ts:41` in `createOrder()`
- **What happens:** `Error: quantity must be at least 1` is thrown out of the handler.
- **Expected:** A 4xx, like the handler's other validation failures. Source: `src/orders.ts:11` "Rejects anything below 1."; sibling 403/404 at `src/handler.ts:35,39`.
- **Why:** `createOrder` never catches the error from `parseQuantity` or maps it to a status.

#### 9. [MEDIUM] Missing or null body crashes createOrder — CONFIRMED · CWE-20
- **Input:** `body: null`, `body: undefined`
- **Reachable from:** `POST /orders body`
- **Breaks at:** `src/handler.ts:34` in `createOrder()`
- **What happens:** `TypeError: Cannot read properties of null (reading 'email')`.
- **Expected:** A 4xx. Source: `src/handler.ts:15` `body: unknown`; sibling 403/404 responses.
- **Why:** `req.body` is cast to `CreateOrderBody` with no runtime check.

#### 10. [MEDIUM] Deeply nested prefs are half-applied, the error is swallowed, and 200 is returned — CONFIRMED · CWE-755
- **Input:** `{"theme":"light","nest":{"d":{"d": ... }}}`, 100000 levels deep. Overflow starts at about 4.8k levels, which is about 25KB of JSON and under body-parser's 100KB default limit.
- **Reachable from:** `PUT /prefs body` → `updatePrefs` (src/handler.ts:55-57) → `mergePrefs`
- **Breaks at:** `src/orders.ts:58` in `mergePrefs()`
- **What happens:** `RangeError: Maximum call stack size exceeded` at about 4785 levels. The empty catch hides it and the handler returns 200. Saved prefs now have `theme: "light"` and a 4785-level-deep `nest`.
- **Expected:** Malformed prefs are ignored, with nothing applied, or rejected. Source: `src/handler.ts:57` "// ignore malformed prefs"
- **Why:** The recursion has no depth limit and changes `target` as it goes. The empty `catch {}` hides the failure after those partial writes.

#### 11. [LOW] Non-object prefs body is merged index by index — CONFIRMED · CWE-20
- **Input:** `body: "evil"` (also `["x"]`)
- **Reachable from:** `PUT /prefs body` → `updatePrefs` → `mergePrefs`
- **Breaks at:** `src/orders.ts:54` in `mergePrefs()`
- **What happens:** Saved prefs become `{"0":"e","1":"v","2":"i","3":"l","theme":"dark"}`.
- **Expected:** Only a JSON object is accepted. Source: `src/orders.ts:51` `type Prefs = Record<string, unknown>`; `src/handler.ts:52` "body: preferences JSON"
- **Why:** `Object.keys` works on strings and arrays, and nothing checks that the body is a plain object.

#### 12. [LOW] Email check accepts an empty local part — CONFIRMED · CWE-20
- **Input:** `@example.com`
- **Reachable from:** `POST /orders body.email` → `createOrder` → `isCompanyEmail`
- **Breaks at:** `src/orders.ts:41` in `isCompanyEmail()`
- **What happens:** Returns 201 and the order is created.
- **Expected:** 403. Source: RFC 5321 §4.1.2 (a local part has at least one atom).
- **Why:** The group uses `*`, so zero repetitions still match.

### Hardening (internal only, no current caller breaks it)

None. The unenforced preconditions found (LineItem price and quantity, applyDiscount's 0-100 percent, the numeric invoice id) are all reachable from untrusted input, so they are listed as bugs above.

### Unclear intent (tell me what should happen)

#### U1. Average of no orders
- **Input:** `[]`
- **At:** `src/orders.ts:37` in `averageOrder()`. It has no callers in src.
- **Today:** Throws `TypeError: Reduce of empty array with no initial value`.
- **Question:** Should an empty list return 0, return null, or throw a clear error?

#### U2. Discounted totals are not rounded to cents
- **Input:** `?qty=1`, `{ sku: "WIDGET", email: "bob@example.com", coupon: "SAVE-10" }`
- **At:** `src/handler.ts:43` in `createOrder()`
- **Today:** Returns 201 with total `17.991`. `orderTotal` rounds to cents (`src/orders.ts:18`), but the discount result is a raw float.
- **Question:** Should the discounted total be rounded to cents, and with which rounding rule?

#### U3. Common company addresses are rejected
- **Input:** `first.last@example.com`, `Bob@Example.com`
- **At:** `src/orders.ts:41` in `isCompanyEmail()`
- **Today:** 403 "company accounts only".
- **Question:** Should dots, `+`, `-` in the local part and a mixed-case domain be allowed?

#### U4. Any coupon code is honored, and the client picks the percent
- **Input:** `coupon: "ANYTHING-100"`
- **At:** `src/orders.ts:30` in `parseCoupon()`
- **Today:** Returns 201 with total `0`.
- **Question:** Should coupons be checked against a list of issued codes, or is any `WORD-N` code valid by design?

---
12 bugs: 5 critical, 1 high, 4 medium, 2 low (12 confirmed, 0 suspected). 0 hardening, 4 unclear intent.
Held up: the happy path (`qty=2` gives 39.98); unknown SKU `NOPE` returns 404; an empty coupon `""` is skipped; a foreign domain and a trailing newline in the email return 403; an absolute invoice id `/etc/shadow` stays under `/srv/invoices`; a long email with a non-matching suffix (`"a"×30 + "!"`) returns fast; null pref values are assigned without error.

Want me to fix these? (all / pick numbers / no)
