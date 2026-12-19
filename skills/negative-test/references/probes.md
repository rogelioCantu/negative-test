# Writing and running probes

A probe is a throwaway test that asserts the **correct** behavior. If it fails for the reason you predicted, the finding is CONFIRMED.

## Runner

1. Detect the runner from `package.json`: `vitest`, `jest`, `mocha`, `ava`, or `node --test`. Match the project's test file conventions and module type (ESM or CJS).
2. No runner: use Node's built-in `node:test` + `node:assert/strict`. Node 22.6+ runs `.ts` directly (default from 23.6); on older Node use `tsx` only if it is already installed.
3. Never install a runner or library without asking.

## Where probes live

- Prefer a fixed folder in the OS temp dir, e.g. `<tmpdir>/negative-test-probes/`, with absolute imports into the project. Get `<tmpdir>` once with `node -p "require('os').tmpdir()"`. Use a fixed path, not `mktemp`: each step below is a separate command, so a shell variable from one step is gone in the next.
- If the runner or path aliases require probes inside the project, name them `*.negative-probe.test.*` and delete them when done.

## Run probes in three separate steps

Each step is its own small, plain action, so the user's permission rules can allow it and they are not asked to approve one long script:

1. **Write** each probe file with the file-writing tool (Write), not with `cat <<EOF`, `echo >` or `printf >` in the shell.
2. **Run** it with a plain test command and nothing chained: `node --test /abs/path/discount.negative-probe.test.ts`, `npx vitest run <file>`, `npx jest <file>`. No `&&`, `;`, pipes, `$(...)` or heredocs. If the output is long, read it as it is rather than piping it through `grep`.
3. **Delete** the probe files as a separate command at the end: `rm /abs/path/discount.negative-probe.test.ts` (name the files; avoid `rm -rf` on a computed path).

Re-run step 2 as often as needed while fixing probe bugs; delete only when you are done.

## Probe the path, not just the function

For a finding reachable from untrusted input, call the **boundary** function (route handler, CLI entry, message consumer) with the hostile value in the field it arrives in. That proves reachability. Probe the inner function directly only for internal-only (hardening) items or to pinpoint the line.

For HTTP handlers, call the handler function with a minimal request object, or use the framework's test helper if the project already uses one (`supertest`, `fastify.inject`, `app.request` in Hono). Do not start a real server on a fixed port.

## Fail for the right reason

After running, read each failure and check it matches the prediction:

- An assertion failed with the predicted value (e.g. `actual: NaN`), or the predicted exception type and message appeared.
- Not: an import error, a typo, a missing env var, a setup timeout, a wrong file path. Those are probe bugs. Fix the probe and re-run.
- For "should not hang" probes, a timeout is the predicted failure; check the same call with a benign input finishes fast, so the timeout is not caused by setup.

Also check the reverse: if a probe passes, make sure it actually exercised the input (e.g. the hostile value reached the function, the regex suffix really almost matches). A probe that passes for the wrong reason hides a real bug.

## Hangs and ReDoS

A hung regex or busy loop blocks the event loop, so the runner's own timeout never fires. Run the call in a child process with a time limit:

```ts
import { spawnSync } from "node:child_process";
const code = `import { isValidSlug } from "/abs/path/src/slugs.ts"; isValidSlug(${JSON.stringify(input)})`;
const r = spawnSync(process.execPath, ["--input-type=module", "-e", code], { timeout: 2000 });
assert.notEqual(r.signal, "SIGTERM", "timed out after 2s");
assert.equal(r.status, 0, r.stderr.toString()); // child failed for another reason = probe bug
```

## Determinism

- Time: fake it (`vi.useFakeTimers()` / `vi.setSystemTime`, `jest.useFakeTimers()`, `mock.timers.enable()` in `node:test`). Never depend on today's date.
- Randomness: fixed seeds (`fc.assert(..., { seed: 42 })`), stub `Math.random` or `crypto.randomUUID` when the code uses them.
- Network and DB: stub them (`msw`, `vi.mock`, an in-memory fake). If the bug only shows against a real service, leave it SUSPECTED and say what it needs.
- Global state: restore anything a probe pollutes (e.g. delete `Object.prototype.isAdmin` after a prototype pollution probe) so later probes are not affected.

## Property-based probes

Use them when the project already depends on `fast-check` (or `@fast-check/vitest`) and the contract is a rule over many inputs: "the total is never negative", "the result is always an integer", "parse(format(x)) equals x".

```ts
import fc from "fast-check";
it("price is never negative for any promo string", async () => {
  await fc.assert(
    fc.property(fc.string(), (promo) => {
      const res = createBooking({ query: { nights: "2" }, body: { room: "R1", promo } });
      return res.status !== 201 || (res.body as { price: number }).price >= 0;
    }),
    { seed: 42, numRuns: 500 },
  );
});
```

- Report the **shrunk** counterexample fast-check prints as the finding's input.
- Build valid values with arbitrary options (`fc.integer({ min: 1 })`) rather than `.filter`, so the run is not vacuous.
- Assert the strongest rule the contract supports; "does not throw" alone is weak.
- If fast-check is not installed, use hand-picked inputs. You may offer to add it once, naming the specific property you would write; accept either answer.

## Clean up

Delete probe files and any temp output. Leave the user's working tree exactly as it was.
