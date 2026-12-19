#!/usr/bin/env node
// Scores a /negative-test JSON report against an answer key.
// Usage: node evals/score.mjs evals/answer-keys/<fixture>.json <fixture>/.claude/negative-test/last-report.json
//
// An expected item is found when a finding has the same file, a function in its `functions`,
// and either a category in `anyCategory` or an input containing one of `anyInput`.
// One finding may satisfy several expected items: the skill groups findings with one root cause.
import { readFileSync } from "node:fs";

const [keyPath, reportPath] = process.argv.slice(2);
if (!keyPath || !reportPath) {
  console.error("usage: node evals/score.mjs <answer-key.json> <last-report.json>");
  process.exit(2);
}
const key = JSON.parse(readFileSync(keyPath, "utf8"));
const findings = JSON.parse(readFileSync(reportPath, "utf8")).findings ?? [];

const fnsOf = (e) => e.functions ?? [e.function];
const inputsOf = (f) => (f.inputs ?? []).map(String);
const fnMatch = (f, e) => (f.file === e.file || f.file === e.alsoFile) && fnsOf(e).includes(f.function);
const matches = (f, e) =>
  fnMatch(f, e) &&
  ((e.anyCategory ?? []).includes(f.category) ||
    (e.anyInput ?? []).some((needle) => inputsOf(f).some((i) => i.includes(needle))));

const used = new Set();
let found = 0, misclassified = 0;
const missed = [];
for (const exp of key.expected) {
  const hits = findings.filter((f) => matches(f, exp));
  const hit = hits.find((f) => f.classification === exp.classification) ?? hits[0];
  if (!hit) { missed.push(exp.id); continue; }
  used.add(hit);
  if (hit.classification !== exp.classification) {
    misclassified++;
    console.log(`~ ${exp.id}: classified ${hit.classification}, expected ${exp.classification} (${hit.key})`);
  } else {
    found++;
    console.log(`✔ ${exp.id} ← ${hit.key}`);
  }
}
for (const id of missed) console.log(`✖ missed ${id}`);

const isDecoy = (f, d) =>
  f.file === d.file && f.function === d.function &&
  (!d.categories || d.categories.some((c) => f.category.includes(c))) &&
  (!d.inputs || d.inputs.some((n) => inputsOf(f).some((i) => i.includes(n))));
const falsePositives = findings.filter((f) =>
  !used.has(f) && f.classification === "bug" && (key.mustNotReportAsBug ?? []).some((d) => isDecoy(f, d)));
for (const f of falsePositives) console.log(`✖ false positive: ${f.key}`);
const extra = findings.filter((f) => !used.has(f) && !falsePositives.includes(f));
for (const f of extra) console.log(`? extra, review by hand: ${f.key} [${f.classification}]`);

console.log(`\nfound ${found}/${key.expected.length}, misclassified ${misclassified}, missed ${missed.length}, false positives ${falsePositives.length}, extra ${extra.length}`);
process.exit(missed.length || falsePositives.length || misclassified ? 1 : 0);
