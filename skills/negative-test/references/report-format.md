# Report format

Three forms of the same findings: Markdown for the user (always), JSON saved to `.claude/negative-test/last-report.json` (always), and SARIF with `--sarif`.

## Markdown

Plain Markdown, no tables (they wrap badly in terminals).

```
## Negative test report: <scope>

Scanned <N> files, <M> inputs (<U> untrusted). Probes ran with <runner>.<" Property probes: fast-check, seed 42." if used>

### Bugs

#### 1. [CRITICAL] <one-line title> — CONFIRMED · NEW · CWE-22
- **Input:** `<exact value, copy-pasteable>`
- **Reachable from:** `GET /attachments/:name params.name` → `getAttachment` → `attachmentPath`
- **Breaks at:** `src/files.ts:22` in `attachmentPath()`
- **What happens:** <one sentence: observed behavior>
- **Expected:** <one sentence>. Source: `src/files.ts:19` "Names are UUIDs."
- **Why:** <one sentence: the missing guard or wrong assumption>

#### 2. [HIGH] ... — SUSPECTED (needs a live database) · STILL OPEN

### Hardening (internal only, no current caller breaks it)

#### H1. <title>
- **Input:** `...`
- **At:** `src/rates.ts:30` in `nightlyTotal()`
- **Contract:** `src/rates.ts:12` "nights is 1-30." Not enforced.
- **Callers:** `src/handler.ts:31` (passes `parseNights` output, which rejects values outside 1-30)

### Unclear intent (tell me what should happen)

#### U1. <title>
- **Input:** `[]`
- **At:** `src/stats.ts:9` in `medianStay()`
- **Today:** throws `TypeError: Reduce of empty array with no initial value`
- **Question:** Should an empty list return 0, return null, or throw a clear error?

### Fixed since last run
- <title> (`src/promo.ts:14`), probe now passes

---
<X> bugs: <a> critical, <b> high, <c> medium, <d> low (<k> confirmed, <s> suspected; <n> new, <o> still open). <h> hardening, <u> unclear intent, <f> fixed since last run.
Held up: <short list of categories tried that the code handled, so the user knows what was covered>

Want me to fix these? (all / pick numbers / no)
```

Rules:

- Inputs are exact and runnable: `"a".repeat(30) + "@x.co"`, not "a long string".
- **Breaks at** is the line where the bad value first does damage (the regex, the `path.join`, the `reduce`). If the missing check belongs somewhere else (the parser or handler that should have rejected it), add a **Fix at:** line with that location. The finding's `function` and `key` always use the Breaks-at function, so they stay consistent.
- **Grouping:** one finding per missing check, i.e. per fix. List every input that the same fix would stop, and if they cause different outcomes (one hangs, one makes zero attempts), describe each in What happens. Different missing checks at different lines are separate findings, even if they look alike.
- Omit the "NEW / STILL OPEN" labels and the "Fixed since last run" section on a first run.

## JSON (`.claude/negative-test/last-report.json`)

```json
{
  "tool": "negative-test",
  "version": "0.2.0",
  "generatedAt": "2026-12-18T20:15:00Z",
  "scope": "src",
  "runner": "node --test",
  "findings": [
    {
      "key": "src/files.ts#attachmentPath#path-traversal",
      "title": "Path traversal in attachment download",
      "classification": "bug",
      "severity": "critical",
      "status": "confirmed",
      "change": "new",
      "cwe": "CWE-22",
      "category": "path-traversal",
      "inputs": ["../../etc/passwd"],
      "file": "src/files.ts",
      "line": 22,
      "function": "attachmentPath",
      "reachableFrom": "GET /attachments/:name params.name",
      "observed": "Returns /etc/passwd",
      "expected": "Rejects names that are not UUIDs",
      "expectationSource": "src/files.ts:19 \"Names are UUIDs.\"",
      "fixAt": null,
      "why": "The name is passed to path.join unchecked."
    }
  ],
  "fixedSinceLastRun": []
}
```

- `classification`: `bug` | `hardening` | `unclear-intent`. `severity` is `null` unless `classification` is `bug`.
- `status`: `confirmed` | `suspected`, for every classification (hardening and unclear-intent items are usually confirmed by a probe too). Add `"suspectedReason"` when suspected.
- `cwe`: the id string, or `null` when none fits.
- `fixAt`: optional, `"file:line"` where the missing check belongs, when it differs from `file`/`line`.
- `generatedAt`: the real time; get it with `date -u +%Y-%m-%dT%H:%M:%SZ`.
- `change`: `new` | `still-open`, or `null` on a first run.
- `category`: a short kebab-case slug (`prototype-pollution`, `nan-accepted`, `empty-array-crash`, `error-swallowed`, ...). Pick it from the root cause, not the input.
- `key` = `file#function#category`. It must stay the same across runs even when line numbers move, so the re-run diff can match findings. On a re-run, reuse the previous key when it is the same root cause.
- `fixedSinceLastRun`: previous findings (copied with their `key` and `title`) whose probe now passes.
- Paths are relative to the project root.

## SARIF (`--sarif`, `.claude/negative-test/report.sarif`)

SARIF 2.1.0, one run. Include bugs and hardening items; leave out unclear-intent items.

```json
{
  "$schema": "https://json.schemastore.org/sarif-2.1.0.json",
  "version": "2.1.0",
  "runs": [{
    "tool": { "driver": {
      "name": "negative-test",
      "version": "0.2.0",
      "informationUri": "https://github.com/rogelioCantu/negative-test",
      "rules": [{
        "id": "path-traversal",
        "shortDescription": { "text": "Path traversal" },
        "properties": { "tags": ["security", "CWE-22"] }
      }]
    }},
    "results": [{
      "ruleId": "path-traversal",
      "level": "error",
      "message": { "text": "Path traversal in attachment download. Input: \"../../etc/passwd\". Reachable from GET /attachments/:name params.name. Returns /etc/passwd." },
      "locations": [{ "physicalLocation": {
        "artifactLocation": { "uri": "src/files.ts" },
        "region": { "startLine": 22 }
      }}],
      "partialFingerprints": { "negativeTestKey": "src/files.ts#attachmentPath#path-traversal" },
      "properties": { "severity": "critical", "status": "confirmed", "classification": "bug" }
    }]
  }]
}
```

- One rule per `category`. Add the CWE id to `tags` when there is one.
- `level`: critical and high → `error`, medium → `warning`, low and hardening → `note`.
- `uri` is relative to the repository root, so GitHub code scanning can place it.
