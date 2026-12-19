# Negative test catalog

Pick the categories that fit each input. JS/TS specifics are called out; the ideas apply to any language.

## Absence and shape

- `undefined`, `null`, missing key, key present with `undefined` value
- Empty: `""`, `[]`, `{}`, `new Map()`, empty file, empty stream, empty body
- Wrong type at runtime despite TS types: number as string (`"5"`), string as number, array instead of object, object instead of array, boolean as `"false"` (truthy)
- Extra or unknown fields (mass assignment: `isAdmin: true`, `role`, `id`, `createdAt`)
- Duplicate keys in JSON; arrays with holes (`[1,,3]`); sparse arrays; array-like objects
- Class instance vs plain object; `Object.create(null)` (no `hasOwnProperty`)

## Boundaries

- `0`, `-1`, `1`, the documented min/max, min-1, max+1
- Off-by-one on lengths, pages, ranges, slices (`limit=0`, `page=0`, `offset` past the end)
- `Number.MAX_SAFE_INTEGER + 1`, `2**31` and `2**32` (bitwise ops truncate to 32-bit), `BigInt` where a number is expected
- Very long strings (10k, 1M chars); a single char; whitespace only; leading/trailing whitespace
- Very large arrays; a single element; all identical elements; already sorted / reverse sorted

## Numbers

- `NaN` (fails every comparison, so `x < 0` guards miss it), `Infinity`, `-Infinity`, `-0`
- Floats in money: `0.1 + 0.2`, rounding of `.5`, currencies without minor units
- `Number("")` is 0, `Number(" ")` is 0, `Number(null)` is 0, `Number("0x10")` is 16, `Number("1e3")` is 1000
- `parseInt("08")`, `parseInt("12px")` is 12, `parseInt("1e3")` is 1, `parseFloat("1,5")` is 1
- Negative quantities, prices, durations, indexes; fractional values where an integer is expected

## Strings and encoding

- Unicode: emoji and surrogate pairs (`"👍".length` is 2), combining marks, NFC vs NFD (`"é"` two ways), homoglyphs (Cyrillic `а`)
- Right-to-left override (`\u202E`), zero-width space/joiner (`\u200B`, `\u200D`), BOM (`\uFEFF`)
- NUL byte (`\0`), control characters, `\r\n` vs `\n` vs `\r`, tabs
- Case: Turkish `İ`/`ı`, `"ß".toUpperCase()` is `"SS"`, case-insensitive comparisons and uniqueness
- Lone surrogates (`"\uD800"`): break `encodeURIComponent`, JSON round trips, some DBs
- Strings that look like other things: `"null"`, `"undefined"`, `"true"`, `"NaN"`, `"[object Object]"`, `"1e999"`

## Formats

- Email: `a@b`, `"a b"@c.com`, `a+tag@x.com`, plus-addressing and uppercase duplicates, trailing dot
- URLs: `javascript:`, `data:`, `file:`, protocol-relative `//evil.com`, userinfo `https://good.com@evil.com`, IDN/punycode, missing scheme
- Dates: `"2024-02-30"`, `"garbage"` (Invalid Date), timestamps in seconds vs ms, ISO without zone (parsed as local in some cases, UTC in others)
- JSON: invalid JSON, `"null"`, a bare number or string, deeply nested, huge numbers losing precision
- IDs: UUIDs of the wrong version, ids from another tenant/user, negative or zero ids, ids with whitespace

## Injection and security

- SQL: `' OR '1'='1`, `1; DROP TABLE x`, string interpolation into queries or `ORDER BY`
- NoSQL (Mongo): `{"$gt": ""}`, `{"$ne": null}` where a string is expected
- Shell: `; rm -rf ~`, `$(...)`, backticks, args beginning with `-` (option injection) in `exec`/`spawn` with `shell: true`
- Path traversal: `../../etc/passwd`, absolute paths, URL-encoded `%2e%2e%2f`, NUL truncation, symlinks
- XSS: `<script>`, `"><img src=x onerror=alert(1)>`, `javascript:` hrefs, `dangerouslySetInnerHTML`, `innerHTML`
- SSRF: `http://169.254.169.254/`, `http://localhost`, `http://[::1]`, decimal IPs (`http://2130706433`), redirects to internal hosts
- Prototype pollution: keys `__proto__`, `constructor.prototype`, in deep merge, `Object.assign` of parsed JSON, query-string parsers
- ReDoS: nested quantifiers like `(a+)+`, `([a-z]+)*`, `(.*a){n}`. The input must repeat the inner part and then *almost* match the rest of the pattern, so the engine backtracks. Against `/^([a-z]+)*@x\.com$/`, `"a".repeat(30) + "@x.co"` hangs; `"a".repeat(30) + "!"` returns instantly. Probe in a child process with a timeout: a hung regex blocks the event loop, so in-process test timeouts never fire.
- Header and log injection: `\r\n` in header values, newlines in log lines
- Auth and authorization: missing token, expired token, token for another user, `alg: none`, changing an id in the URL (IDOR)
- Template injection, `eval`/`new Function`/`vm` with input, open redirects (`?next=//evil.com`)

## Time

- DST transitions (a day with 23 or 25 hours, times that do not exist or happen twice)
- Leap day `2024-02-29`, Feb 29 plus one year, end of month (`Jan 31 + 1 month`)
- Time zones: user zone vs server zone vs UTC, `new Date("2024-01-01")` (UTC) vs `new Date("2024-01-01T00:00")` (local)
- Epoch 0, negative timestamps, year 2038 (32-bit), year 10000, far past
- Clock skew: start after end, expiry in the past, duration of 0

## State and concurrency

- Same request twice (double submit, retry): duplicate charge, duplicate row
- Two concurrent requests on the same record (lost update, check-then-act race)
- Events out of order, duplicated, or missing; webhook replay
- Call after close/dispose/logout; call before init; re-entrant calls
- Partial failure: step 2 of 3 throws, leaving state half-written with no rollback
- Cache: stale value, cache key collision from unescaped input

## Resources

- Huge payloads (body, upload, array length) with no size limit
- Deep nesting (JSON 10k levels deep) hitting recursion limits
- Circular references in objects passed to `JSON.stringify` or recursive walkers
- Unbounded loops driven by input (`for (i < req.query.n)`), `Array(n)` with large `n`, `"x".repeat(n)`
- Slow or hanging dependency: no timeout on fetch/DB calls; unhandled promise rejection

## Silent failures

Bad input that does not crash can still be absorbed and hidden. Probes for these assert that an error is *surfaced* (thrown, logged, or returned as an error status), not just that nothing crashed.

- Empty `catch {}` or `catch` that only logs and continues, around code that parses or validates input
- `catch` that returns a default (`[]`, `null`, `{}`, `200 OK`) so the caller thinks it worked
- `.catch(() => {})` and `.catch(() => undefined)` on promises
- `?.` that skips a required step (`user?.save()` when `user` is missing means nothing is saved, and no error is raised)
- `??` / `||` defaults that replace invalid input with a plausible value (`Number(x) || 1` turns `"abc"` into 1, but also turns `0` into 1)
- Fallback chains that try several approaches and return the last one's result without saying why
- Retries that give up and return nothing
- Validation that returns `false` where the caller ignores the return value

## Dangerous defaults and magic values

Zero, empty, and negative values often mean "off" or "infinite" instead of "invalid".

- `timeout = 0` / `timeoutMs: 0`: no timeout at all in many APIs (`setTimeout`, `AbortSignal.timeout(0)` aborts immediately, `axios` 0 means none)
- `retries = -1` or `maxAttempts = 0`: infinite loop, or no attempt at all
- `limit = 0`, `pageSize = 0`, `max = 0`: "no limit" in many ORMs and APIs, returning the whole table
- `key = ""`, `secret = ""`, `password = ""`: signatures and comparisons that pass on empty
- `expiresIn: 0`, `ttl: 0`: never expires, or expires immediately
- Boolean options defaulting to the unsafe side (`verify: false`, `strict: false`, `rejectUnauthorized: false`)
- Optional config that silently disables a check when missing (`if (config.allowedOrigins) check()`)

## Async and errors (JS/TS)

- Promise rejects and nothing awaits or catches it
- `forEach(async ...)` not awaited; `Promise.all` failing fast and leaving others running
- `try/catch` around a non-awaited promise (catches nothing)
- Errors that are thrown as strings or `undefined`, so `err.message` throws
- `JSON.parse` without try/catch on external data
- `await` inside a loop where order or partial failure matters

## Collections

- Lookups that miss: `map.get(x)` is `undefined`, `arr.find()` is `undefined`, `obj[key]` for an absent key
- `arr[0]` / `arr.at(-1)` on empty, `reduce` with no initial value on empty (throws)
- `Math.max(...[])` is `-Infinity`; `Math.max(...hugeArray)` overflows the call stack
- `sort()` without a comparator sorts numbers as strings (`[10, 9, 1]` sorts to `[1, 10, 9]`)
- Mutating an array or object that the caller still uses
