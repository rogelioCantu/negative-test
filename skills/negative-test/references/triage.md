# Triage: is this failure a bug?

A failing probe tells you one of three things, and each needs a different response. Telling them apart is what keeps the report trustworthy.

## 1. Classify

- **The code is wrong (bug).** A documented guarantee is broken: the function promises to reject negative amounts and accepts `-5`. Or untrusted input can reach a documented precondition that nothing on the path enforces: the comment says `nights` is 1-30, and a promo code from the request body can set it to 90.
- **The input is out of contract (hardening, or nothing).** The input breaks a documented precondition, and only internal callers can reach it, and every caller today respects it. Passing `-1` to a function documented as taking positive integers tells you nothing about that function. Report it under **Hardening** only if the precondition is unchecked *and* a future caller could plausibly break it; otherwise drop it.
- **Nobody decided (unclear intent).** No spec, type, comment or test says what should happen: `average([])` could return 0, `NaN`, or throw. Ask the user what they want; this is a discussion, not a bug report.

Also catch your own mistakes:

- **The probe is wrong.** It asserted something the code never promised (contradicts a type or docstring). Fix or drop the probe.
- **It is a test artifact.** The failure disappears with realistic setup (missing env var in the probe, wrong import, real clock). Fix the probe.

## 2. Ground the expectation

Every finding's "Expected" line cites where the expectation comes from, in this order of authority:

1. External spec (RFC, file format, published API spec)
2. Type annotations and runtime schemas
3. Docstrings and comments
4. Existing tests
5. Behavior of sibling code (the handler returns 404 for unknown rooms elsewhere). This is enough to call a bug for **error-handling consistency** (a 500 where siblings answer 4xx, a crash where siblings validate). It is **not** enough for business rules (rounding, pricing, which codes are valid, what formats to accept): those are Unclear intent unless a stronger source says so.
6. Function name (weakest; only for clear cases like `sort`)

Quote it with `file:line`: `src/rates.ts:12 "nights is 1-30"`. Security findings may cite the CWE instead: no code promises to be injectable. With no source at all, the item is **Unclear intent**.

## 3. Reachability

For each finding, record where the bad value can come from:

- `POST /bookings body.promo` (untrusted, name the exact field)
- `CLI --limit`, `env RETRY_COUNT`, `file config.json`
- `internal only (callers: checkout.ts:40, cart.ts:12)`

Prove untrusted reachability with a probe that goes through the boundary function, not only the inner one. If you could not trace a complete path, say `reachability not confirmed` and lower your confidence.

- A precondition is reachable if **any** value that violates it can arrive from an untrusted source, not only the value you first tried. If `quantity` must be a whole number and `"1.5"` gets through the parser, the contract is reachable, even if negative values are blocked. Fold it into the finding for the guard that lets it through, rather than filing a separate one.
- A function with no callers in scope whose name, type or comment says where its input comes from ("`id` comes straight from the request", "page from the query string") counts as reachable from that source. Write `per docstring, no callers in scope` in Reachable from.
- **Trust levels.** Request data (body, query, params, headers, cookies, uploads, webhook payloads) is fully untrusted. Operator config (env vars, config files, CLI flags set by whoever deploys the app) is **semi-trusted**: a mistake there is real and worth reporting, but it takes a misconfiguration, not an attacker. Cap semi-trusted findings at HIGH, unless the config is user-editable (multi-tenant settings, values stored from a request), which makes it fully untrusted.

## 4. Severity

- **CRITICAL**: reachable from untrusted input and causes a security hole, data loss or corruption, money miscalculated, or a process-wide crash or hang (ReDoS, unhandled rejection that exits, prototype pollution). "Money miscalculated" includes any wrong amount in a price, total, balance or charge, including `NaN`, `Infinity`, negative, and fractional quantities that are priced.
- **HIGH**: reachable from untrusted input and causes a wrong result, silent acceptance of invalid data, or a request-level crash on input a real user can plausibly send
- **MEDIUM**: reachable, but the damage is contained: a 500 instead of a 400, an unhelpful error, a swallowed error with no data damage
- **LOW**: reachable only with unusual input and little impact

Hardening and Unclear intent items have no severity; list them in their own sections.

## 5. Rationalizations to reject

Before you drop a finding, check you are not using one of these:

- "TypeScript prevents this." Not at runtime boundaries: JSON, query strings, env, `any`, casts.
- "Nobody would send that." Attackers, fuzzers, and buggy clients send everything.
- "It's documented." A comment is not a check. Documented but unenforced on an untrusted path is a bug.
- "The framework handles it." Name the exact middleware and config that does, or probe it.
- "It only throws, so it's fine." A raw `TypeError` becomes a 500, a log flood, or a crash in a worker.

Before you keep a finding, check you are not using one of these:

- "It could theoretically happen." Trace it to a line and probe it, or drop it.
- "Best practice says validate everything." Report only inputs that break something.
- "The probe failed, so it's a bug." Check it failed for the predicted reason and that the input is in contract or reachable.
- "This internal function doesn't check its arguments." That is hardening at most, unless untrusted input reaches it.

## 6. CWE ids for security findings

Use the most specific one:

- CWE-1321 prototype pollution
- CWE-22 path traversal
- CWE-1333 ReDoS
- CWE-89 SQL injection, CWE-943 NoSQL injection
- CWE-78 OS command injection, CWE-88 argument injection
- CWE-79 XSS
- CWE-918 SSRF
- CWE-601 open redirect
- CWE-639 IDOR / authorization bypass via user-controlled key
- CWE-915 mass assignment
- CWE-400 uncontrolled resource consumption
- CWE-20 improper input validation (fallback when no specific id fits)
- CWE-390 / CWE-755 error swallowed / improper handling of exceptional conditions
