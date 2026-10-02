#!/usr/bin/env node
// dsh-compat-fix — idempotently pin compat.supportsDeveloperRole=false on every
// provider in DSH's llm-pi-ai config (cordis.patch.yml and/or settings.yaml).
//
// Why: pi2dsh (the DSH LLM core) sends the system prompt with role "developer"
// for reasoning models when the endpoint is not on its known-non-standard list
// (deepseek.com, opencode.ai, api.z.ai, api.x.ai, together, cerebras, moonshot,
// nvidia, ant-ling, cloudflare, ...). DeepSeek-style relays validate roles
// against ['system','assistant','user','tool','function'] and reject it with:
//   400 {"message":"developer is not one of ['system', 'assistant', 'user', 'tool', 'function']",...}
// Pinning supportsDeveloperRole:false makes pi2dsh use "system" everywhere.
// Endpoints that already auto-detect to false keep identical behaviour, so it is
// safe to pin every provider — including ones added later. New models inherit
// the provider compat, so they are covered automatically.
//
// Text-based editing (no YAML lib) so the `!!js` tags in cordis.patch.yml
// survive byte-for-byte; only the compat lines are inserted.
//
// Usage:
//   node dsh-compat-fix.js [--dry-run] [file ...]
//   Defaults: $DSH_HOME/profiles/web/cordis.patch.yml, $DSH_HOME/settings.yaml
"use strict";
const fs = require("fs");
const os = require("os");
const path = require("path");

const DRY = process.argv.includes("--dry-run");
const DSH_HOME = process.env.DSH_HOME || path.join(os.homedir(), ".dsh");
const DEFAULT_FILES = [
  path.join(DSH_HOME, "profiles", "web", "cordis.patch.yml"),
  path.join(DSH_HOME, "settings.yaml"),
];
const files = process.argv.slice(2).filter((a) => !a.startsWith("--"));
const targets = files.length ? files : DEFAULT_FILES;

function indentOf(line) {
  const m = line.match(/^ */);
  return m ? m[0].length : 0;
}

function patchText(text) {
  const lines = text.split("\n");
  // locate "providers:" (indent 2..6) with "llm-pi-ai" within 6 lines above
  let provIdx = -1;
  for (let i = 0; i < lines.length; i++) {
    if (lines[i].trim() !== "providers:") continue;
    const ind = indentOf(lines[i]);
    if (ind < 2 || ind > 6) continue;
    for (let j = Math.max(0, i - 6); j < i; j++) {
      if (lines[j].includes("llm-pi-ai")) { provIdx = i; break; }
    }
    if (provIdx !== -1) break;
  }
  if (provIdx === -1) return { changed: false, note: "no llm-pi-ai providers block" };

  const provInd = indentOf(lines[provIdx]);
  const hdrInd = provInd + 2;   // provider name indent
  const keyInd = hdrInd + 2;    // provider key indent (api/baseURL/compat/...)
  const childInd = keyInd + 2;  // compat child indent

  const hdrRe = new RegExp("^ {" + hdrInd + "}[\\w.-]+:\\s*$");
  const compatRe = new RegExp("^ {" + keyInd + "}compat:\\s*$");
  const sdrRe = new RegExp("^ {" + childInd + "}supportsDeveloperRole:");

  // collect provider blocks: [start, end) at hdrInd within the providers section
  const provs = [];
  for (let i = provIdx + 1; i < lines.length; i++) {
    const t = lines[i].trim();
    if (t === "" || t.startsWith("#")) continue;
    if (indentOf(lines[i]) < provInd) break;
    if (indentOf(lines[i]) === hdrInd && hdrRe.test(lines[i])) {
      const name = lines[i].slice(hdrInd).replace(/:\s*$/, "");
      let end = lines.length;
      for (let j = i + 1; j < lines.length; j++) {
        const t2 = lines[j].trim();
        if (t2 === "" || t2.startsWith("#")) continue;
        if (indentOf(lines[j]) < provInd) { end = j; break; }
        if (indentOf(lines[j]) === hdrInd && hdrRe.test(lines[j])) { end = j; break; }
      }
      provs.push({ name, start: i, end });
      i = end - 1;
    }
  }

  const insertions = []; // {at, text[]} applied bottom-up
  let fixed = 0, ok = 0;
  for (const p of provs) {
    let firstCompatAt = -1, lastCompatAt = -1, inCompat = false, hasSdr = false;
    for (let i = p.start + 1; i < p.end; i++) {
      const t = lines[i].trim();
      if (t === "" || t.startsWith("#")) continue;
      if (compatRe.test(lines[i])) {
        if (firstCompatAt === -1) firstCompatAt = i;
        lastCompatAt = i;
        inCompat = true;
        continue;
      }
      if (inCompat) {
        if (indentOf(lines[i]) <= keyInd) { inCompat = false; continue; } // left compat sub-block
        if (sdrRe.test(lines[i])) { hasSdr = true; break; }
      }
    }
    if (hasSdr) { ok++; continue; }
    if (firstCompatAt !== -1) {
      insertions.push({ at: firstCompatAt + 1, text: [" ".repeat(childInd) + "supportsDeveloperRole: false"] });
    } else {
      insertions.push({
        at: p.start + 1,
        text: [" ".repeat(keyInd) + "compat:", " ".repeat(childInd) + "supportsDeveloperRole: false"],
      });
    }
    fixed++;
  }
  if (!insertions.length) return { changed: false, note: `all ${provs.length} providers already pinned` };

  insertions.sort((a, b) => b.at - a.at);
  for (const ins of insertions) lines.splice(ins.at, 0, ...ins.text);
  return { changed: true, note: `pinned ${fixed} provider(s) (${ok} already ok): ${provs.map((p) => p.name).join(", ")}`, out: lines.join("\n") };
}

let totalChanged = 0;
for (const file of targets) {
  if (!fs.existsSync(file)) { console.log(`skip (missing): ${file}`); continue; }
  const raw = fs.readFileSync(file, "utf8");
  const res = patchText(raw);
  console.log(`${file}: ${res.note}`);
  if (res.changed) {
    totalChanged++;
    if (DRY) { console.log("  [dry-run] would write"); continue; }
    const bak = file + ".bak-devrole";
    if (!fs.existsSync(bak)) fs.writeFileSync(bak, raw, "utf8");
    const tmp = file + ".tmp";
    fs.writeFileSync(tmp, res.out, "utf8");
    fs.renameSync(tmp, file);
  }
}
process.exit(totalChanged ? 0 : 0);
