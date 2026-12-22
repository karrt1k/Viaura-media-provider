#!/usr/bin/env node
/**
 * Scans provider TypeScript files for APIs forbidden inside Viaura's JS sandbox.
 * Usage: node scripts/check_sandbox.mjs providers/<providerId>
 */

import fs from "node:fs";
import path from "node:path";

const dir = process.argv[2];
if (!dir || !fs.existsSync(dir)) {
  console.error("Usage: node scripts/check_sandbox.mjs <providers/id>");
  process.exit(1);
}

const forbidden = [
  { name: "Buffer", re: /\bBuffer\b/ },
  { name: "new URL()", re: /\bnew\s+URL\s*\(/ },
  { name: "new URLSearchParams()", re: /\bnew\s+URLSearchParams\s*\(/ },
  { name: "atob / btoa", re: /\b(?:atob|btoa)\s*\(/ },
  { name: "Node built-in require/import", re: /['"]node:|\brequire\(['"](?:fs|path|crypto|http|https|stream)['"]\)/ },
  { name: "Global fetch() in provider", re: /\bfetch\s*\(/ },
];

let issues = 0;
for (const entry of fs.readdirSync(dir)) {
  if (!entry.endsWith(".ts")) continue;
  const full = path.join(dir, entry);
  const lines = fs.readFileSync(full, "utf8").split(/\r?\n/);
  lines.forEach((line, idx) => {
    const trimmed = line.trim();
    if (trimmed.startsWith("//") || trimmed.startsWith("*")) return;
    // Strip regex/string literal checks isn't needed except regex literals matching atob(
    const codePart = trimmed.replace(/\/[^/\n]+\/[gimsuy]*/g, "");
    for (const rule of forbidden) {
      if (rule.re.test(codePart)) {
        console.error(`[FAIL] ${full}:${idx + 1} uses forbidden ${rule.name}: ${trimmed}`);
        issues++;
      }
    }
  });
}

if (issues > 0) {
  process.exit(1);
}
console.log(`[OK] ${dir}: Sandbox check passed with 0 forbidden APIs.`);
