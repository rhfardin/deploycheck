import { inspect } from "./cli.js";
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
function fixture(t, files) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "worker-"));
  t.after(() => fs.rmSync(dir, { recursive: true }));
  for (const [file, text] of Object.entries(files))
    fs.writeFileSync(path.join(dir, file), text);
  return dir;
}
test("no remote IDs required", () =>
  assert.deepEqual(inspect("example").findings, []));
test("environment drift", () =>
  assert.deepEqual(
    inspect("example", "staging").findings.map((f) => f.item),
    ["MEDIA"],
  ));
test("unknown environment fails closed", () =>
  assert.throws(() => inspect("example", "wrong")));
test("TOML support", (t) =>
  assert.equal(
    inspect(
      fixture(t, {
        "wrangler.toml": 'main="main.js"\ncompatibility_date="2025-01-01"',
        "main.js": "",
      }),
    ).findings.length,
    0,
  ));
test("never prints secret values", (t) => {
  const dir = fixture(t, {
    "wrangler.json": JSON.stringify({
      vars: { API_KEY: "never-print" },
      secrets: { required: ["B", "C"] },
    }),
    ".dev.vars": "B=never-print\nC=",
  });
  const report = inspect(dir, null, ".dev.vars");
  assert(!JSON.stringify(report).includes("never-print"));
  assert.deepEqual(
    report.findings.slice(-2).map((f) => f.item),
    ["API_KEY", "C"],
  );
});
test("detects duplicate bindings, invalid date, empty and duplicate migrations", (t) => {
  const report = inspect(
    fixture(t, {
      "wrangler.json": JSON.stringify({
        main: "x",
        compatibility_date: "2025-02-30",
        vars: { DB: 1 },
        d1_databases: [{ binding: "DB", migrations_dir: "." }],
      }),
      "001_a.sql": "SELECT 1",
      "1_b.sql": "",
    }),
  );
  assert.deepEqual(
    report.findings.map((f) => f.code),
    [
      "entry-missing",
      "invalid-date",
      "duplicate-binding",
      "duplicate-migration-number",
      "empty-migration",
    ],
  );
});
test("no reads outside root", (t) =>
  assert.throws(() =>
    inspect(fixture(t, { "wrangler.json": '{"main":"../x"}' })),
  ));

test("comment-only migrations and misleading numeric order", (t) => {
  const dir = fixture(t, {
    "wrangler.json": JSON.stringify({
      main: "x.js",
      compatibility_date: "2025-02-01",
      d1_databases: [{ binding: "DB" }],
    }),
    "x.js": "",
  });
  const migrations = path.join(dir, "migrations");
  fs.mkdirSync(migrations);
  fs.writeFileSync(
    path.join(migrations, "10_empty.sql"),
    "-- todo\r\n /* later */ ;\n",
  );
  fs.writeFileSync(path.join(migrations, "2_real.sql"), "SELECT '-- valid';");
  assert.deepEqual(
    inspect(dir).findings.map((f) => [f.code, f.item]),
    [
      ["empty-migration", "10_empty.sql"],
      ["migration-order", "2_real.sql"],
    ],
  );
});
test("large numeric prefixes retain their precision", (t) => {
  const dir = fixture(t, {
    "wrangler.json": JSON.stringify({
      main: "x.js",
      compatibility_date: "2025-02-01",
      d1_databases: [{ binding: "DB", migrations_dir: "." }],
    }),
    "x.js": "",
    "9007199254740992.sql": "SELECT 1;",
    "9007199254740993.sql": "SELECT 2;",
  });
  assert.deepEqual(inspect(dir).findings, []);
});
