import { test } from "node:test";
import assert from "node:assert/strict";
import { fetchJson, clampPage, bodySizeLabel } from "./client.ts";

const okFetch = async () => ({ ok: true, status: 200, json: async () => ({ id: 1 }) });

test("returns JSON on success", async () => {
  assert.deepEqual(await fetchJson(okFetch, "https://x"), { id: 1 });
});

test("clamps page", () => {
  assert.equal(clampPage("5000"), 1000);
});

test("labels sizes", () => {
  assert.equal(bodySizeLabel(new Uint8Array(2048)), "2.0 KB");
});
