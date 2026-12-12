#!/usr/bin/env node
'use strict';
// dsh-check-duplicates.js — 检查 / 修复 DSH profile 中重复的 loader entry id
//
// 背景: 同一个插件既被 bundle 的 cordis.patch.yml 注册, 又被 profile 的手写
// patch 注册时, DSH 会抛 "duplicate loader entry id" 并退出。
//
// 用法: node dsh-check-duplicates.js <profile目录> [--fix] [--quiet]
//   --fix    从手写 patch 中删除冗余条目(先备份, 再删除, 保留注释与无关键)
//   --quiet  只在发现问题或执行修复时输出
// 退出码: 0 正常(无重复或已全部修复) / 1 用法或解析错误 / 2 发现重复但未修复
//
// 设计约束: 零依赖; 行级解析, 但删除范围严格按缩进判定, 绝不越过同级或更浅的
// 行, 因此不会吃掉用户注释或同级配置键。

const fs = require('fs');
const path = require('path');

const TAG = '[dsh-check]';
const MAX_BACKUPS = 5;

const argv = process.argv.slice(2);
const flags = new Set(argv.filter((a) => a.startsWith('-')));
const positional = argv.filter((a) => !a.startsWith('-'));
const profileDir = positional[0];
const wantFix = flags.has('--fix');
const quiet = flags.has('--quiet');

const out = (msg) => { if (!quiet) console.log(TAG + ' ' + msg); };
const warn = (msg) => console.warn(TAG + ' ' + msg);
const fail = (msg) => { console.error(TAG + ' ' + msg); process.exit(1); };

if (!profileDir) fail('用法: node dsh-check-duplicates.js <profile目录> [--fix] [--quiet]');
for (const f of flags) {
  if (f !== '--fix' && f !== '--quiet') fail('未知选项: ' + f);
}

const pkgPath = path.join(profileDir, 'package.json');
const patchPath = path.join(profileDir, 'cordis.patch.yml');

const indentOf = (line) => line.length - line.trimStart().length;
const readText = (file) => {
  try { return fs.readFileSync(file, 'utf8'); } catch { return null; }
};

// 行级扫描: 收集 insert 块内缩进更深的 "- id: X" 条目。
// 只处理顶层 insert 的直接子项；嵌套 config.plugins 使用独立 id 作用域。
// insert 块外的 "- id: X" 是配置覆盖, 不参与重复判定。
// 返回 [{ id, line, insertLine }], 均为 0 基行号。
function readInsertEntries(text) {
  const entries = [];
  const lines = text.split('\n');
  let insertIndent = -1;
  let insertLine = -1;
  let entryIndent = -1;
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i].replace(/\r$/, '');
    const t = line.trim();
    if (t === '' || t.startsWith('#')) continue;

    const ins = line.match(/^( *)(?:-\s*)?insert:\s*$/);
    if (ins && ins[1].length === 0) {
      insertIndent = ins[1].length;
      insertLine = i;
      entryIndent = -1;
      continue;
    }
    if (insertIndent >= 0 && indentOf(line) > insertIndent) {
      const m = line.match(/^( *)- id:\s*(\S+)\s*$/);
      if (m) {
        if (entryIndent < 0) entryIndent = m[1].length;
        // Nested config.plugins and group rows have their own ID scopes.
        if (m[1].length === entryIndent) entries.push({ id: m[2], line: i, insertLine });
        continue;
      }
    }
    if (indentOf(line) <= insertIndent) { insertIndent = -1; insertLine = -1; }
  }
  return entries;
}

// 一个条目的块范围。规则:
//  - 缩进更深的行为一定属于该条目(连同其间夹着的注释/空行一起删除);
//  - 遇到同级或更浅的"非注释"行时, 之前那串注释/空行视为下一个条目的前言,
//    予以保留。
// 这样既不会吞掉用户注释, 也不会把条目中部被注释掉的配置行留下变成孤立片段。
function blockEnd(lines, start) {
  const indent = indentOf(lines[start]);
  let pending = -1;
  let i = start + 1;
  while (i < lines.length) {
    const line = lines[i];
    const t = line.trim();
    if (t === '' || t.startsWith('#')) {
      if (pending < 0) pending = i;
      i++;
      continue;
    }
    if (indentOf(line) > indent) { pending = -1; i++; continue; }
    break;
  }
  return pending >= 0 ? pending : i;
}

// bundle 可能不在 profile 的 node_modules 里(例如 dsh-base / dsh-web-app 随
// 全局 dsh 安装), 因此按多个候选根目录查找。
function bundleRoots() {
  const roots = [
    path.resolve(profileDir, 'node_modules'),
    path.resolve(profileDir, '..', 'node_modules'),
    path.resolve(profileDir, '..', '..', 'node_modules'),
  ];
  const cli = process.env.DSH_RESOLVED_CLI || process.env.DSH_CLI || '';
  if (cli) {
    let dir = path.dirname(path.resolve(cli));
    if (path.basename(dir) === 'lib') dir = path.dirname(dir);
    roots.push(path.join(dir, 'node_modules'));
  }
  const home = process.env.HOME || '';
  const globals = [
    path.join(home, '.npm-global', 'lib', 'node_modules'),
    path.join(home, '.local', 'lib', 'node_modules'),
    '/usr/local/lib/node_modules',
    '/usr/lib/node_modules',
  ];
  for (const g of globals) {
    roots.push(g);
    roots.push(path.join(g, '@deepseek-ai', 'dsh', 'node_modules'));
  }
  if (process.env.NODE_PATH) roots.push(...process.env.NODE_PATH.split(path.delimiter));
  return roots.filter(Boolean);
}

function packageDir(name) {
  try {
    return path.dirname(require.resolve(name + '/package.json', { paths: [profileDir].concat(bundleRoots()) }));
  } catch { /* 继续按候选根目录查找 */ }
  for (const root of bundleRoots()) {
    const dir = path.join(root, name);
    if (fs.existsSync(path.join(dir, 'package.json'))) return dir;
  }
  return path.resolve(profileDir, 'node_modules', name);
}

function bundleDir(pkg, name) {
  const spec = (pkg.dependencies || {})[name] || (pkg.devDependencies || {})[name];
  if (typeof spec === 'string' && (spec.startsWith('link:') || spec.startsWith('file:'))) {
    return path.resolve(profileDir, spec.slice(5));
  }
  return packageDir(name);
}

function bundlePatchFiles(pkg, name) {
  const dir = bundleDir(pkg, name);
  const bpText = readText(path.join(dir, 'package.json'));
  if (bpText === null) return null;
  let bp;
  try { bp = JSON.parse(bpText); } catch { return null; }
  const rel = (bp.dsh && bp.dsh.bundle && bp.dsh.bundle.patch) || './cordis.patch.yml';
  // Every declared patch layer is applied, in order.
  const layers = Array.isArray(rel) ? rel : [rel];
  return layers.filter(value => typeof value === 'string').map(value => path.join(dir, value));
}

function pruneBackups() {
  const dir = path.dirname(patchPath);
  const prefix = path.basename(patchPath) + '.bak-';
  let names;
  try { names = fs.readdirSync(dir).filter((n) => n.startsWith(prefix)); } catch { return; }
  names.sort();
  for (const n of names.slice(0, Math.max(0, names.length - MAX_BACKUPS))) {
    try { fs.unlinkSync(path.join(dir, n)); } catch { /* ignore */ }
  }
}

// ---- 读取 profile 与各 bundle ----

let pkg;
try {
  pkg = JSON.parse(fs.readFileSync(pkgPath, 'utf8'));
} catch (e) {
  fail('无法读取 ' + pkgPath + ': ' + e.message);
}

const bundles = (pkg.dsh && pkg.dsh.profile && pkg.dsh.profile.bundles) || [];
const bundleOwner = new Map();
const bundleDup = new Set();

for (const b of bundles) {
  const files = bundlePatchFiles(pkg, b);
  if (files === null) { warn('跳过无法解析的 bundle: ' + b); continue; }
  const localSeen = new Set();
  for (const file of files) {
    const text = readText(file);
    if (text === null) continue;
    for (const entry of readInsertEntries(text)) {
      if (localSeen.has(entry.id)) bundleDup.add(entry.id + ' (' + b + ' 内部重复)');
      localSeen.add(entry.id);
      const owner = bundleOwner.get(entry.id);
      if (owner !== undefined && owner !== b) {
        bundleDup.add(entry.id + ' (' + owner + ' 与 ' + b + ' 冲突)');
      } else if (owner === undefined) {
        bundleOwner.set(entry.id, b);
      }
    }
  }
}

const patchText = readText(patchPath);
if (patchText === null) { out('未找到 ' + patchPath + ', 跳过'); process.exit(0); }

const manual = readInsertEntries(patchText);
const manualSeen = new Set();
const manualDup = new Set();
const targetLines = new Set();

for (const entry of manual) {
  const firstOfId = !manualSeen.has(entry.id);
  manualSeen.add(entry.id);
  const clashBundle = bundleOwner.has(entry.id);
  const clashSelf = !firstOfId;
  if (clashBundle || clashSelf) {
    manualDup.add(entry.id);
    targetLines.add(entry.line);
  }
}

const findings = [];
if (bundleDup.size > 0) findings.push('bundle 侧重复: ' + [...bundleDup].join(', '));
if (manualDup.size > 0) findings.push('手写 patch 冗余: ' + [...manualDup].join(', '));

if (findings.length === 0) {
  out('未发现重复的 loader entry id, 配置正常');
  process.exit(0);
}
for (const f of findings) warn(f);

if (targetLines.size === 0) {
  warn('重复只存在于 bundle 内, 自动修复不改动依赖包; 请升级或替换相关 bundle');
  process.exit(2);
}
if (!wantFix) {
  warn('运行 --fix 可自动从 cordis.patch.yml 删除冗余条目(先备份, 保留注释)');
  process.exit(2);
}

// ---- 规划删除: 只删手写 patch 中命中重复 id 的条目 ----

const lines = patchText.split('\n');
const remove = new Set();
const skipped = [];
const perInsert = new Map();
for (const entry of manual) {
  if (!perInsert.has(entry.insertLine)) perInsert.set(entry.insertLine, []);
  perInsert.get(entry.insertLine).push(entry);
}

for (const [, entries] of perInsert) {
  const targets = entries.filter((e) => targetLines.has(e.line));
  if (targets.length === 0) continue;
  // 若删除后整个 insert 块会变空, 不动它(避免留下孤立键), 交给用户处理
  if (targets.length === entries.length) {
    for (const t of targets) skipped.push(t.id);
    continue;
  }
  for (const t of targets) {
    const end = blockEnd(lines, t.line);
    for (let i = t.line; i < end; i++) remove.add(i);
  }
}

if (remove.size === 0) {
  if (skipped.length > 0) {
    warn('为避免清空 insert 块, 已跳过: ' + [...new Set(skipped)].join(', ')
      + '; 请手动处理 ' + patchPath);
  } else {
    warn('未能安全定位可删除的条目, 请手动检查 ' + patchPath);
  }
  process.exit(2);
}

const result = lines.filter((_, i) => !remove.has(i)).join('\n');

// 修复后校验: 手写 patch 中不得再残留 bundle 已注册的 insert id
const remaining = readInsertEntries(result)
  .filter((e) => bundleOwner.has(e.id))
  .map((e) => e.id);
if (remaining.length > 0) {
  warn('修复未通过校验(仍残留: ' + [...new Set(remaining)].join(', ') + '), 未写入');
  process.exit(2);
}

const backup = patchPath + '.bak-' + Date.now();
try {
  fs.copyFileSync(patchPath, backup);
  fs.writeFileSync(patchPath, result);
} catch (e) {
  fail('写入失败: ' + e.message);
}
pruneBackups();

if (skipped.length > 0) warn('部分条目因会清空 insert 块而跳过: ' + [...new Set(skipped)].join(', '));
warn('已修复: 删除 ' + remove.size + ' 行冗余条目, 备份 ' + path.basename(backup));
process.exit(skipped.length > 0 || bundleDup.size > 0 ? 2 : 0);
