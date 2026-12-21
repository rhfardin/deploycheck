#!/usr/bin/env node
import fs from "node:fs";
import path from "node:path";
import { parseArgs } from "node:util";
import { parse as jsonc } from "jsonc-parser";
import { parse as toml } from "smol-toml";

function load(file) {
  const data = fs.readFileSync(file, "utf8");
  if (file.endsWith(".toml")) return toml(data);
  const errors = [];
  const config = jsonc(data, errors, { allowTrailingComma: true });
  if (
    errors.length ||
    !config ||
    typeof config !== "object" ||
    Array.isArray(config)
  )
    throw Error();
  return config;
}
export function inspect(directory, env, secretFile) {
  const root = fs.realpathSync(directory);
  function local(f) {
    const p = path.resolve(root, f);
    if (!p.startsWith(root + path.sep) && p !== root) throw Error();
    if (!fs.existsSync(p)) return null;
    const real = fs.realpathSync(p);
    if (real !== root && !real.startsWith(root + path.sep)) throw Error();
    return real;
  }
  const configs = ["wrangler.jsonc", "wrangler.json", "wrangler.toml"].filter(
    (f) => local(f),
  );
  if (configs.length !== 1) throw Error();
  const base = load(local(configs[0]));
  if (env && !Object.hasOwn(base.env ?? {}, env)) throw Error();
  const current = env ? base.env[env] : base;
  const findings = [];
  const flag = (code, item, level = "error") =>
    findings.push({ level, code, item });
  const merged = { ...base, ...current };
  if (!merged.main && !merged.assets?.directory)
    flag("entry-required", "main or assets.directory");
  const entry = merged.main && local(merged.main);
  if (merged.main && (!entry || !fs.statSync(entry).isFile()))
    flag("entry-missing", merged.main);
  const assets = merged.assets?.directory;
  if (assets && (!local(assets) || !fs.statSync(local(assets)).isDirectory()))
    flag("build-assets-first", assets, "warning");
  const date = merged.compatibility_date;
  if (
    typeof date !== "string" ||
    !/^\d{4}-\d\d-\d\d$/.test(date) ||
    !Number.isFinite(Date.parse(date)) ||
    new Date(date).toISOString().slice(0, 10) !== date
  )
    flag("invalid-date", "compatibility_date");
  function bindings(config, record) {
    const names = new Map();
    function add(name, type) {
      if (!name) {
        if (record) flag("missing-binding", type);
        return;
      }
      if (record && names.has(name)) flag("duplicate-binding", name);
      names.set(name, type);
    }
    for (const k of Object.keys(config.vars || {})) {
      add(k, "var");
      if (
        record &&
        /(?:^|_)(TOKEN|SECRET|PRIVATE_KEY|PASSWORD|API_KEY)(?:_|$)/i.test(k) &&
        config.vars[k]
      )
        flag("sensitive-plaintext-var", k);
    }
    for (const key of [
      "d1_databases",
      "r2_buckets",
      "kv_namespaces",
      "services",
      "hyperdrive",
      "vectorize",
      "analytics_engine_datasets",
    ])
      for (const row of config[key] || []) add(row.binding, key);
    for (const row of config.durable_objects?.bindings || [])
      add(row.name, "durable_object");
    for (const row of config.queues?.producers || []) add(row.binding, "queue");
    if (config.assets?.binding) add(config.assets.binding, "assets");
    return names;
  }
  const actual = bindings({ ...current, assets: merged.assets }, true);
  if (env)
    for (const [name, type] of bindings(base, false)) {
      if (!actual.has(name)) flag("absent-in-environment", name, "warning");
      else if (actual.get(name) !== type) flag("changed-binding-type", name);
    }
  const migrations = [];
  for (const db of current.d1_databases || []) {
    const dir = local(db.migrations_dir || "migrations");
    if (!dir || !fs.statSync(dir).isDirectory()) {
      if (db.migrations_dir) flag("missing-migrations-folder", db.binding);
      continue;
    }
    const prefixes = new Set();
    let previousNumber;
    const files = fs
      .readdirSync(dir, { withFileTypes: true })
      .filter((f) => f.isFile() && f.name.endsWith(".sql"))
      .map((f) => f.name)
      .sort();
    for (const name of files) {
      const n = name.match(/^(\d+)/)?.[1];
      if (n && prefixes.has(BigInt(n)))
        flag("duplicate-migration-number", name, "warning");
      if (n) {
        const number = BigInt(n);
        if (previousNumber !== undefined && number < previousNumber)
          flag("migration-order", name, "warning");
        previousNumber = number;
        prefixes.add(number);
      }
      // Inspect leading trivia only. A quoted SQL string can itself contain comment markers.
      const sql = fs.readFileSync(path.join(dir, name), "utf8");
      if (!sql.replace(/^(?:[\s;]|--[^\r\n]*|\/\*[\s\S]*?\*\/)*/, ""))
        flag("empty-migration", name);
    }
    migrations.push({
      binding: db.binding,
      count: files.length,
      latest: files.at(-1) || null,
    });
  }
  const required = current.secrets?.required ?? base.secrets?.required ?? [];
  if (secretFile) {
    const text = fs.readFileSync(local(secretFile), "utf8");
    const keys = new Set(
      [...text.matchAll(/^\s*(?:export\s+)?([A-Za-z_]\w*)[ \t]*=[ \t]*(.*)$/gm)]
        .filter((m) => !/^(''|""|#.*)?$/.test(m[2].trim()))
        .map((m) => m[1]),
    );
    for (const key of required)
      if (!keys.has(key)) flag("missing-local-secret", key);
  }
  return {
    file: configs[0],
    environment: env || "default",
    bindings: Object.fromEntries(actual),
    required,
    migrations,
    findings,
  };
}
if (import.meta.main) {
  try {
    const {
      values: v,
      positionals: [dir = "."],
    } = parseArgs({
      allowPositionals: true,
      options: {
        env: { type: "string" },
        secrets: { type: "string" },
        strict: { type: "boolean" },
        json: { type: "boolean" },
        help: { type: "boolean" },
      },
    });
    if (v.help)
      console.log(
        "deploycheck [dir] [--env NAME] [--secrets FILE] [--strict] [--json]",
      );
    else {
      const report = inspect(dir, v.env, v.secrets);
      if (v.json) console.log(JSON.stringify(report, null, 2));
      else {
        console.log(
          report.file +
            " • " +
            report.environment +
            " • " +
            Object.keys(report.bindings).length +
            " bindings",
        );
        for (const m of report.migrations)
          console.log(
            m.binding +
              ": " +
              m.count +
              " migrations • " +
              (m.latest || "none"),
          );
        for (const f of report.findings)
          console.log(f.level + " [" + f.code + "] " + f.item);
        if (!report.findings.length) console.log("No local findings");
      }
      if (report.findings.some((f) => f.level === "error" || v.strict))
        process.exitCode = 1;
    }
  } catch {
    console.error(
      "Check arguments, paths, config syntax and environment name. Use one Wrangler file and keep paths inside the project.",
    );
    process.exitCode = 2;
  }
}
