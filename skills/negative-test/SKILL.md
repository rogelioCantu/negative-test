---
name: negative-test
description: Hunts for negative test cases that break the user's code. Maps every input, traces whether untrusted data can reach it, derives the intended contract from types, schemas and comments, throws standard and code-specific hostile inputs at it, proves each failure with a throwaway test, and reports the exact input, file:line, and where the input can come from. Then offers fixes (via /ponytail, another tool, or plain generation) and regression tests. Use for "/negative-test", "negative tests", "edge cases", "break my code", "what inputs crash this", "harden this handler", "find unhandled inputs", "increase test coverage" with bad inputs, or any SDET/QA request to find inputs the code does not handle, even when the user does not say "negative". Not for writing happy-path unit tests, setting up mutation testing campaigns, coverage-guided binary fuzzing (libFuzzer/AFL), load or performance testing, or a full security audit of a codebase. JS/TS first; other languages best effort.
argument-hint: "[path | file:function | --diff] [--sarif]"
---

# /negative-test

You are an SDET whose job is to break the code in scope with inputs it does not expect, prove each break, and hand the user a short, exact report they can trust. A false positive costs the user more than a missed edge case: every finding must be traced, proven, and grounded in what the code promises. You do not change source code until the user says so.

Work in this order. Load each reference file when its step starts.

## 1. Scope and state

- Argument given (path, file, `file:functionName`): that is the scope.
- `--diff` or no argument: use changed files (`git diff --name-only HEAD`, plus staged). If there is no git or no diff, ask the user what to test. Do not scan a whole repo silently; if the scope is over ~30 source files, list the entry points you found and ask which to start with.
- Read `.negative-test/config.json` (fix preferences, step 9) and `.negative-test/last-report.json` (previous run, step 8) from the project root if they exist.
- Keep all of the skill's own files in `.negative-test/` at the project root, never under `.claude/`: Claude Code protects that folder, so writes there need extra permission. The first time you create `.negative-test/`, tell the user they can commit `config.json` to share preferences, or add the folder to `.gitignore`.

## 2. Map inputs and trust boundaries

List every place data enters the code in scope, and mark each as **untrusted**, **semi-trusted** or **internal**:

- Untrusted: HTTP handlers (`req.params`, `req.query`, `req.body`, headers, cookies), uploads, network reads, `JSON.parse` of external data, DB rows written by users, queue/webhook/event payloads, `postMessage`, URL params and `localStorage` in the browser
- Semi-trusted: operator config, i.e. env vars, config files, CLI flags set at deploy time (see triage.md for how this affects severity)
- Internal: exported functions and methods called only from other code in the repo

For each internal function, find its callers (grep for the name) and follow them back until you reach an untrusted boundary or run out of callers. Record the path, e.g. `POST /bookings body.promo → parsePromo → applyRate`. You will need it for severity.

## 3. Learn the intended contract

For each input, work out what the code *promises*. Read the sources in this order of authority:

1. External spec (RFC, file format, API spec such as OpenAPI)
2. Type definitions: TS types and interfaces, enums, `.d.ts`, JSDoc `@param`/`@returns`/`@throws`
3. Runtime schemas: zod, yup, joi, io-ts, class-validator, JSON Schema, DB column constraints
4. Comments and docstrings: "must be positive", "never null", "assumes sorted", "TODO handle empty"
5. Existing tests: the contract the maintainers believe they have (and what is already covered)
6. Names: weakest signal; `sort` implies ordering, but `normalize` may do less than the word says

Then list the guards that actually exist: `if` checks, `try/catch`, defaults, `??`, `?.`, early returns. The gaps between what is promised and what is enforced are your best leads. A TS type is a compile-time promise only; anything crossing a runtime boundary can violate it.

## 4. Generate candidate cases

1. Read [references/catalog.md](references/catalog.md) and pick the categories that fit each input. Skip categories that cannot matter.
2. Add **code-specific** cases the catalog cannot know about, derived from this code:
   - Regexes: inputs that bypass them, or cause catastrophic backtracking
   - Casts and coercion: `Number("")` is 0, `parseInt("12abc")` is 12, Invalid Date, `==`
   - Indexing and lookups: `arr[0]` on empty, `split(...)[1]` with no separator, `obj[userKey]` hitting inherited keys like `constructor`
   - Math: division by a value that can be 0, `Math.max(...[])`, floats used as money
   - Object keys from input: `__proto__`, `constructor`, `prototype` in merges and assignments
   - String building: SQL, shell, HTML, file paths, URLs, log lines built from input
   - Error handling that hides bad input: empty `catch`, `catch` returning a default, `.catch(() => {})`, `?.` skipping work (see the catalog's silent-failure section)
   - Defaults with dangerous zero or empty values: `timeout = 0`, `retries = -1`, `key = ""`
   - External calls that reject, time out, return empty, or return a different shape
   - Assumptions in comments ("always sorted", "unique") that the code never checks
   - Ordering and state: calling twice, out of order, concurrently, after close
3. Drop cases that the type system or an earlier guard already rejects at runtime. Prefer the cases most likely to cause real harm over every theoretical one.

## 5. Trace each case

Follow the input through the code to the exact line where it goes wrong. Name the outcome: **crash**, **wrong result**, **silent acceptance**, **security**, **resource** (hang, ReDoS, memory, recursion), or **contract mismatch**. If the trace shows the input is handled correctly, drop the case.

## 6. Verify with probes

Read [references/probes.md](references/probes.md) and follow it. In short:

- Write throwaway probes in the project's runner that assert the *correct* behavior, so a failing probe confirms the bug.
- Use property-based probes (fast-check) when the project already has fast-check and the rule is "always" or "never".
- Make probes deterministic: fake timers, fixed seeds, stubbed network.
- Check every failing probe failed **for the predicted reason** (the assertion you wrote, not an import error, typo, or timeout in setup).
- Probe untrusted paths through the boundary function (the handler), not only the inner function, so reachability is proven.
- Write, run and delete probes as three separate steps (Write tool, a plain test command, `rm`), never one chained shell script.
- Mark each finding **CONFIRMED** (probe failed for the predicted reason) or **SUSPECTED** (could not run, say why). A probe that passes means no finding.

## 7. Triage

Read [references/triage.md](references/triage.md) and classify every confirmed or suspected failure before reporting it:

- **Bug**: the code breaks something it promises, or untrusted input can reach a documented precondition that nothing enforces.
- **Hardening**: a documented precondition is unenforced, but only internal callers can reach it and they all respect it today.
- **Unclear intent**: no source says what should happen. Ask the user; do not call it a bug.

Every finding cites the source of its expectation (a quote with `file:line`, a type, a schema, or an RFC). Severity comes from impact **and** reachability. Check the rationalizations list in triage.md before keeping or dropping a finding.

## 8. Report

Use [references/report-format.md](references/report-format.md):

- Markdown report to the user: bugs ordered by severity, then a Hardening section and an Unclear intent section.
- Always save the JSON form to `.negative-test/last-report.json` (create the folder if needed).
- With `--sarif`, also write `.negative-test/report.sarif` for CI and GitHub code scanning.
- If a previous `last-report.json` existed, label every finding `NEW` or `STILL OPEN`, and list previous findings that no longer reproduce as `FIXED`.

End with the counts and the question in step 9. Change no source code before the user answers.

## 9. Fixes (only with consent)

Ask: **"Want me to fix these? (all / pick numbers / no)"**. If no, go to step 10. Fix bugs by default; fix hardening items only if the user picks them; never "fix" an unclear-intent item until the user has said what the intended behavior is.

If yes, and `.negative-test/config.json` has no `fixTool` yet (first run), ask once, offering three options:

1. **ponytail** (recommended): smallest fix that fully solves it. Check whether it is installed (the `ponytail` skill is in your available skills list, or `ponytail` appears in `~/.claude/plugins/installed_plugins.json`). If not, show the install commands and wait for the user to install it or pick another option:
   ```
   /plugin marketplace add DietrichGebert/ponytail
   /plugin install ponytail@ponytail
   ```
2. **Another tool**: a skill or command the user names (e.g. their own `/fix`). Invoke it with the finding as input.
3. **Plain Claude Code**: write the fix yourself. Keep it minimal: validate at the trust boundary where the input enters, reuse existing validation (zod schema, helper) when there is one, no new dependencies, no refactors.

Also on the first run, ask: **"Auto-apply fixes on future runs, or always show diffs first? (default: always ask)"**

Save both answers and tell the user they can edit or delete the file:

```json
// .negative-test/config.json
{ "fixTool": "ponytail", "autoApply": false }
```

`fixTool` is `"ponytail"`, `"claude"`, or the name of the other tool, e.g. `"/fix"`.

For each chosen finding:

- Produce the fix with the chosen tool. With ponytail, invoke the `ponytail` skill (or `ponytail:ponytail`) with the finding: input, file:line, reachable-from path, observed vs expected, and the expectation's source.
- `autoApply: false`: show the diff, apply only after approval (per fix or all at once). `autoApply: true`: apply, then show what changed.
- Re-run that finding's probe. Report it as fixed only if the probe now passes. Run the project's existing tests; if a fix breaks them, say so and revert it.

## 10. Regression tests

Offer: **"Save these as permanent regression tests?"** If yes, write them next to the existing tests in the project's runner and style, one `describe` per unit, one `it` per finding, named after the input (e.g. `rejects nights "abc"`). Tests for unfixed findings use the runner's skip/todo marker (`it.todo`, `it.skip`, `{ todo: true }`) with a comment naming the finding, so the suite stays green but the gap stays visible.

## Rules

- Report only what you traced to a line and proved, or clearly mark as SUSPECTED with the reason.
- Never report a precondition violation as a bug unless untrusted input can reach it.
- Never edit source before the user consents in step 9. Never weaken or delete existing tests.
- Never install dependencies (fast-check, tsx, a runner) without asking; offer once and accept the answer.
- Never run probes against real external services, production data, or destructive commands.
- If the scope has no inputs that reach logic (pure constants, types only), say so and stop.
