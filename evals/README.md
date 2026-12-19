# Evals

Two kinds of evals: does the skill **trigger** on the right requests, and does it **find** the right bugs without false positives.

## Trigger accuracy

`trigger-queries.json` has 10 should-trigger and 10 near-miss should-not-trigger queries: requests that share words with this skill (tests, coverage, fuzzing, security, a TypeError) but need something else.

Run them with skill-creator's description optimizer, which tests each query 3 times and reports the trigger rate:

```
/skill-creator optimize the description of skills/negative-test using evals/trigger-queries.json
```

## Finding accuracy

Each fixture is a small app with seeded bugs and an answer key. Every expected finding in the keys was confirmed by running probes on Node 24, and the keys also list **decoys**: code that looks suspicious but is correct, or that only breaks a documented precondition no caller violates. Reporting a decoy as a bug counts as a false positive.

- `../examples/order-api` → `answer-keys/order-api.json`: 13 bugs (prototype pollution, path traversal, ReDoS, money, NaN, inherited keys, swallowed errors, ...) and 1 unclear-intent item. Use only `src/` and `package.json` in the copy; `probes.ts` and the reports next to them are answers.
- `fixtures/retry-client` → `answer-keys/retry-client.json`: silent `undefined` instead of throwing, `RETRY_COUNT=abc` infinite loop, `RETRY_COUNT=-1` zero attempts, `TIMEOUT_MS=0`, a lone-surrogate id, a unit-rounding bug, plus 3 decoys (a fully guarded parser, an internal-only precondition, an encoded query param)

Answer keys grow: when a run finds a real bug the key lacks, verify it by hand, then add it (the key's `notes` say which entries came from runs).

To run one:

1. Copy the fixture to a temp folder (so the run cannot see this answer key or other reports), and delete any `.claude/negative-test/` folder in the copy.
2. Open Claude Code in the copy with the skill installed and run `/negative-test src`. Answer "no" to fixes.
3. Score it:
   ```
   node evals/score.mjs evals/answer-keys/retry-client.json /path/to/copy/.claude/negative-test/last-report.json
   ```

The scorer prints found, missed, misclassified (e.g. a hardening item reported as a bug), false positives on decoys, and extra findings to review by hand. It exits 1 on any miss, misclassification or false positive.

A finding matches an expected entry when it has the same file, one of the entry's `functions`, and either an accepted `category` or an input containing one of `anyInput`. One finding may satisfy several entries, because the skill groups inputs that one fix would stop. Decoys can be narrowed to specific inputs or categories, so a real bug in the same function is not counted as a false positive.
