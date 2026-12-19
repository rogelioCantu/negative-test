# /negative-test

**An SDET skill for Claude Code that finds the inputs that break your code, proves each one with a test, and tells you exactly where the input comes from and which line it breaks.**

Most test suites check that code works. `/negative-test` checks how it fails. It maps every input in the code you point it at and traces which ones untrusted data (HTTP bodies, query strings, env, files) can reach. It works out what the code *promises* from TS types, zod/joi schemas, JSDoc and comments, then sends it hostile input: standard negative cases plus fringe cases derived from your own code (its regexes, casts, object lookups, deep merges, `catch` blocks, defaults). Every finding is confirmed with a throwaway test before it is reported.

It is built to avoid the main problem with AI bug hunters: noise. Each failure is triaged as a real **bug**, a **hardening** item (an unenforced precondition no untrusted input can reach), or an **unclear intent** question for you, and every "expected" behavior cites the type, comment or spec it comes from.

## What you get

For each bug:

- **Input**: the exact, copy-pasteable value
- **Reachable from**: e.g. `POST /orders body.coupon → parseCoupon → applyDiscount`
- **Breaks at**: `file:line` and the function
- **What happens / Expected / Why**: one sentence each, and Expected quotes its source (`src/orders.ts:24 "percent is 0-100"`)
- **Severity** based on impact and reachability, **CWE id** for security findings, and **CONFIRMED** (a probe failed for the predicted reason) or **SUSPECTED** (could not run locally, with the reason)

Plus:

- **Hardening** and **Unclear intent** sections, kept separate from bugs
- **Re-run diff**: findings labeled `NEW` / `STILL OPEN`, and earlier findings that no longer reproduce listed as `FIXED`
- **JSON** report always saved to `.claude/negative-test/last-report.json`; **SARIF** with `--sarif` for CI and GitHub code scanning
- **Property-based probes** with fast-check when your project already uses it
- **Fixes**, only if you say yes: via [ponytail](https://github.com/DietrichGebert/ponytail) (smallest fix that works; recommended), another tool you name, or plain Claude Code. You see a diff before anything changes unless you opt in to auto-apply, and each fix is checked by re-running its probe and your existing tests.
- **Regression tests** in your project's runner (Vitest, Jest, Mocha, `node:test`), with unfixed findings marked `todo` so the gap stays visible

See a real run: [examples/order-api/NEGATIVE-TEST-REPORT.md](examples/order-api/NEGATIVE-TEST-REPORT.md) ([JSON](examples/order-api/.claude/negative-test/last-report.json), [SARIF](examples/order-api/.claude/negative-test/report.sarif)). This is the unedited output of a blind run (a fresh agent with only the app's source and the skill). On a small order API whose own tests all pass, it found 12 confirmed bugs through the route handlers: prototype pollution, path traversal, ReDoS, a coupon that makes totals negative, `NaN` prices, an email check that accepts `@example.com`, and a `catch {}` that reports half-written data as success. Business-rule questions such as rounding and coupon policy went to Unclear intent instead of being called bugs.

## Install

As a plugin (recommended):

```
/plugin marketplace add rogelioCantu/negative-test
/plugin install negative-test@negative-test
```

Or manually: copy `skills/negative-test/` into `~/.claude/skills/` (all projects) or `.claude/skills/` (one project).

Optional, for fixes:

```
/plugin marketplace add DietrichGebert/ponytail
/plugin install ponytail@ponytail
```

## Use

```
/negative-test                         # files changed in git
/negative-test src/orders.ts           # one file
/negative-test src/orders.ts:parseCoupon
/negative-test src/api/ --sarif        # a folder, plus a SARIF file for CI
```

Or just ask: "find edge cases that break this", "what inputs crash the checkout handler", "harden this route against bad bodies".

It is not meant for writing happy-path unit tests, mutation testing campaigns, binary fuzzing, load testing, or full security audits.

The first time you ask for fixes, it asks which fix tool to use and whether to auto-apply, then saves your answers to `.claude/negative-test/config.json`:

```json
{ "fixTool": "ponytail", "autoApply": false }
```

Edit or delete that file to change your answers.

## What it tries

The full list is in [skills/negative-test/references/catalog.md](skills/negative-test/references/catalog.md):

- **Absence and shape**: null/undefined, empty, wrong runtime type despite TS, extra fields (mass assignment)
- **Boundaries and numbers**: off-by-one, `NaN` slipping past `< 1` guards, `-0`, `Infinity`, float money, `Number("")` being 0
- **Strings**: emoji and surrogate pairs, RTL override, zero-width characters, NUL, homoglyphs, Unicode normalization
- **Security**: SQL/NoSQL/shell injection, path traversal, XSS, SSRF, prototype pollution, ReDoS, IDOR, open redirects
- **Silent failures**: empty `catch`, `catch` that returns a default, `.catch(() => {})`, `??` defaults that hide bad input
- **Dangerous defaults**: `timeout = 0`, `retries = -1`, `limit = 0`, empty keys and secrets
- **Time**: DST, leap days, time zones, epoch 0, 2038
- **State**: double submit, races, out-of-order events, partial failure
- **Resources and async**: huge or deeply nested payloads, unbounded loops, unawaited promises
- **Code-specific**: cases built from your own regexes, casts, lookups and comments, plus every gap between what a type or comment promises and what the code enforces

## How it decides what is a bug

See [skills/negative-test/references/triage.md](skills/negative-test/references/triage.md). In short:

- A failure is a **bug** if the code breaks something it promises, or if untrusted input can reach a documented precondition that nothing enforces.
- Breaking a precondition that only internal callers can reach, and that they all respect, is **hardening**, not a bug.
- If nothing says what should happen, it is **unclear intent**, and the skill asks you instead of guessing.
- Severity combines impact with reachability: a process-wide hang from a request body is critical; the same bug in an internal helper is not.
- The skill carries a list of rationalizations to reject both ways ("TypeScript prevents this" at a JSON boundary; "it could theoretically happen" with no proof).

## Evals

Blind runs (a fresh agent given only the fixture's source and the skill, no answer key or earlier reports):

- **order-api:** 14/14 expected findings, 0 false positives
- **retry-client:** 6/6 expected findings, 0 false positives; it also kept 3 decoys out of the bug list (a fully guarded parser, an internal-only precondition, a safely encoded query param)

In both runs the skill found real bugs the original answer key did not contain (5 in total, such as a lone-surrogate id that throws synchronously from a Promise-returning function). Each one was verified by hand before it was added to the key, so later runs are scored against them.

[evals/](evals/) holds:

- 20 trigger queries (10 should-trigger, 10 near misses)
- Two seeded fixtures with answer keys, including decoys that look buggy but are correct
- A scorer that reports found, missed, misclassified and false-positive findings from a run's JSON report

## Language support

JavaScript and TypeScript first. Other languages work on a best-effort basis: the procedure is the same, but the catalog and probe tooling are tuned for JS/TS.

## Roadmap

- Read package versions from `package.json` and the lockfile (or let you type them in) and add negative cases for known vulnerabilities in those versions (`npm audit` and advisory data)
- Risk-ranked targeting for large scopes: git churn × no existing tests × untrusted reachability
- Optional mutation check (Stryker) on saved regression tests, to prove they catch the bug
- First-class Python and Java probes (pytest, JUnit)

## Repo layout

```
skills/negative-test/SKILL.md                    the skill: 10-step procedure
skills/negative-test/references/catalog.md       negative case catalog
skills/negative-test/references/triage.md        bug vs hardening vs unclear, reachability, severity, CWE
skills/negative-test/references/probes.md        writing, running and checking probes
skills/negative-test/references/report-format.md Markdown, JSON and SARIF formats
examples/order-api/                              buggy sample app, its probes, and the reports
evals/                                           trigger queries, fixtures, answer keys, scorer
.claude-plugin/                                  plugin + marketplace manifests
```

## License

MIT
