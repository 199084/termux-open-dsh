#!/usr/bin/env node
// dsh-check-duplicates.js — 检查 DSH profile 中重复的 loader entry id 并自动修复
// 用法: node dsh-check-duplicates.js <profile目录> [--fix]
// 退出码: 0 (无重复或已修复) / 1 (解析错误)
const fs = require('fs');
const path = require('path');

const profileDir = process.argv[2];
const wantFix = process.argv.includes('--fix');

if (!profileDir) {
  console.error('用法: node dsh-check-duplicates.js <profile目录> [--fix]');
  process.exit(1);
}

const pkgPath = path.join(profileDir, 'package.json');
const patchPath = path.join(profileDir, 'cordis.patch.yml');

// 只匹配 4 空格缩进的 "- id:" 行(与 DSH 生成的 patch 格式一致)
function readInsertIds(file) {
  const ids = [];
  try {
    const lines = fs.readFileSync(file, 'utf8').split('\n');
    for (const line of lines) {
      const m = line.match(/^ {4}- id: (\S+)\s*$/);
      if (m) ids.push(m[1]);
    }
  } catch { /* 文件不存在则忽略 */ }
  return ids;
}

function bundleDir(pkg, name) {
  const spec = (pkg.dependencies || {})[name];
  if (typeof spec === 'string' && spec.startsWith('link:')) {
    return path.resolve(profileDir, spec.slice(5));
  }
  return path.resolve(profileDir, 'node_modules', name);
}

function collectBundleIds(pkg) {
  const ids = [];
  const bundles = (pkg.dsh && pkg.dsh.profile && pkg.dsh.profile.bundles) || [];
  for (const b of bundles) {
    const dir = bundleDir(pkg, b);
    try {
      const bp = JSON.parse(fs.readFileSync(path.join(dir, 'package.json'), 'utf8'));
      const rel = (bp.dsh && bp.dsh.bundle && bp.dsh.bundle.patch) || './cordis.patch.yml';
      ids.push(...readInsertIds(path.join(dir, rel)));
    } catch { /* 读不到的 bundle 跳过 */ }
  }
  return ids;
}

// 从手写 patch 中删除重复 id 的条目块(保留注释和其他条目)
function fixPatch(file, dupIds) {
  const raw = fs.readFileSync(file, 'utf8');
  const lines = raw.split('\n');
  const out = [];
  let removing = false;
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const entry = line.match(/^ {4}- id: (\S+)\s*$/);
    const top = /^-\s/.test(line);
    if (removing) {
      if (entry || top) removing = false;
      else continue;
    }
    if (!removing && entry && dupIds.includes(entry[1])) {
      removing = true;
      continue;
    }
    out.push(line);
  }
  const fixed = out.join('\n');
  if (fixed === raw) return false;
  if (raw.endsWith('\n')) fs.writeFileSync(file, fixed + '\n');
  else fs.writeFileSync(file, fixed);
  return true;
}

let pkg;
try {
  pkg = JSON.parse(fs.readFileSync(pkgPath, 'utf8'));
} catch (e) {
  console.error(`[dsh-check] 无法读取 ${pkgPath}: ${e.message}`);
  process.exit(1);
}

const bundled = collectBundleIds(pkg);
const manual = readInsertIds(patchPath);
const dup = manual.filter((id, idx) => bundled.includes(id) && manual.indexOf(id) === idx);

if (dup.length === 0) {
  console.log('[dsh-check] 未发现重复的 loader entry id, 配置正常');
  process.exit(0);
}

console.warn(`[dsh-check] 发现重复的 loader entry id: ${dup.join(', ')} (bundle 已注册, 手写 insert 冗余)`);
if (!wantFix) {
  console.warn('[dsh-check] 运行 --fix 可自动从 cordis.patch.yml 中删除重复条目');
  process.exit(0);
}

const backup = `${patchPath}.bak-${Date.now()}`;
fs.copyFileSync(patchPath, backup);
if (fixPatch(patchPath, dup)) {
  console.warn(`[dsh-check] 已自动修复: 删除重复条目, 原文件备份于 ${path.basename(backup)}`);
} else {
  console.warn('[dsh-check] 修复失败: 未能改写文件(内容格式异常), 请手动检查');
}
process.exit(0);