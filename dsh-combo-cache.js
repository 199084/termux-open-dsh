#!/usr/bin/env node
// dsh-combo-cache — 给 @deepseek-ai/dsh-client-modules 的 combo 拼装加一层内容寻址的磁盘缓存
//
// 背景: dsh web 每次启动都会把所有客户端插件(本机约 20MB / 71 个 client.js)重新拼成 combo,
//       并把整份内容复制进 source map 再 JSON.stringify + Buffer 拷贝 + 哈希; 同一份内容还会
//       按「每个插件单独一份」再算一遍。combo 的 URL 本来就带 rev(内容哈希)、响应头是 immutable,
//       即产物是内容寻址的 —— 所以可以安全地按 (插件id+rev, 显式revision) 做磁盘缓存。
//
// 效果: 首次启动照旧(顺便写缓存), 之后每次启动直接复用上次字节, 服务内容一字不变。
// 关闭: DSH_COMBO_CACHE=off   换目录: DSH_COMBO_CACHE_DIR=...
// 用法: node dsh-combo-cache.js [--status|--revert] [目标文件]
const fs = require('fs');
const cp = require('child_process');
const HOME = process.env.HOME || '/root';
const CANDIDATES = [
  '/usr/local/lib/node_modules/@deepseek-ai/dsh/node_modules/@deepseek-ai/dsh-client-modules/lib/index.js',
  '/usr/lib/node_modules/@deepseek-ai/dsh/node_modules/@deepseek-ai/dsh-client-modules/lib/index.js',
  HOME + '/.npm-global/lib/node_modules/@deepseek-ai/dsh/node_modules/@deepseek-ai/dsh-client-modules/lib/index.js'
];
const NLC = String.fromCharCode(10);

function locate() {
  const arg = process.argv[2];
  if (arg && arg.indexOf('--') !== 0) return arg;
  if (process.env.DSH_CLIENT_MODULES) return process.env.DSH_CLIENT_MODULES;
  for (const c of CANDIDATES) if (fs.existsSync(c)) return c;
  return null;
}

const CACHE_BLOCK = ["//#region dsh-termux-launcher: combo 磁盘缓存 (可回滚, 见 .bak-combocache)", "function comboCacheBase(records, revision) {", "  const rq = createRequire(import.meta.url);", "  const pathmod = rq(\"node:path\");", "  const osmod = rq(\"node:os\");", "  const home = process.env.DSH_HOME || pathmod.join(osmod.homedir(), \".dsh\");", "  const dir = process.env.DSH_COMBO_CACHE_DIR || pathmod.join(home, \"cache\", \"client-combos\");", "  const ids = records.map((record) => record.entry.id + \"@\" + record.entry.rev);", "  const key = createHash(\"sha256\").update(JSON.stringify([revision === void 0 ? null : revision, ids])).digest(\"hex\").slice(0, 32);", "  return { dir: dir, base: pathmod.join(dir, key) };", "}", "function comboCacheRead(records, revision) {", "  if (process.env.DSH_COMBO_CACHE === \"off\") return void 0;", "  const fsmod = createRequire(import.meta.url)(\"node:fs\");", "  try {", "    const b = comboCacheBase(records, revision);", "    const meta = JSON.parse(fsmod.readFileSync(b.base + \".json\", \"utf8\"));", "    const script = fsmod.readFileSync(b.base + \".js\");", "    const sourceMap = fsmod.readFileSync(b.base + \".map\");", "    if (!script.length || !sourceMap.length || meta.rev === void 0) return void 0;", "    return { url: meta.url, rev: meta.rev, entries: meta.entries, script: script, sourceMap: sourceMap, sourceMapUrl: meta.sourceMapUrl };", "  } catch (error) {", "    return void 0;", "  }", "}", "function comboCachePrune(dir, fsmod) {", "  try {", "    const names = fsmod.readdirSync(dir).filter((name) => name.endsWith(\".json\"));", "    if (names.length <= 200) return;", "    const stats = names.map((name) => ({ name: name, t: fsmod.statSync(join(dir, name)).mtimeMs })).sort((a, b) => a.t - b.t);", "    for (const item of stats.slice(0, names.length - 150)) {", "      const stem = join(dir, item.name.slice(0, -5));", "      for (const ext of [\".json\", \".js\", \".map\"]) { try { fsmod.unlinkSync(stem + ext); } catch (error) {} }", "    }", "  } catch (error) {", "  }", "}", "function comboCacheWrite(records, revision, artifact) {", "  if (process.env.DSH_COMBO_CACHE === \"off\") return;", "  const fsmod = createRequire(import.meta.url)(\"node:fs\");", "  try {", "    const b = comboCacheBase(records, revision);", "    fsmod.mkdirSync(b.dir, { recursive: true });", "    fsmod.writeFileSync(b.base + \".js\", artifact.script);", "    fsmod.writeFileSync(b.base + \".map\", artifact.sourceMap);", "    fsmod.writeFileSync(b.base + \".json\", JSON.stringify({ url: artifact.url, rev: artifact.rev, entries: artifact.entries, sourceMapUrl: artifact.sourceMapUrl }));", "    comboCachePrune(b.dir, fsmod);", "  } catch (error) {", "  }", "}", "//#endregion", ""].join(NLC) + NLC;
if (CACHE_BLOCK.indexOf(String.fromCharCode(92)) >= 0) { console.error("CACHE_BLOCK 里混入了反斜杠, 换行被转义坏了"); process.exit(4); }
if (CACHE_BLOCK.split(NLC).length < 20) { console.error("CACHE_BLOCK 换行数异常"); process.exit(4); }

const MARK = 'function buildComboUncached(';

function endOfBlock(s, open) {
  let d = 0;
  for (let i = open; i < s.length; i++) {
    if (s[i] === '{') d += 1;
    else if (s[i] === '}') { d -= 1; if (d === 0) return i; }
  }
  return -1;
}

const file = locate();
if (!file) { console.error('未找到 dsh-client-modules/lib/index.js'); process.exit(1); }
const bak = file + '.bak-combocache';
const src = fs.readFileSync(file, 'utf8');

// DSH 0.2.2 introduced lazy bodies and a different buildCombo contract.
// Never wrap that implementation with the old eager-buffer cache.
if (!process.argv.includes('--revert') && /function buildCombo\(records, sourceMapOf, revision\)/.test(src)) {
  console.error('当前 DSH 已使用按需生成的客户端资源；旧 combo 缓存补丁不兼容，未修改文件。');
  process.exit(2);
}


if (process.argv.indexOf('--revert') >= 0) {
  if (!fs.existsSync(bak)) { console.error('没有备份: ' + bak); process.exit(1); }
  fs.copyFileSync(bak, file);
  console.log('已回滚: ' + file);
  process.exit(0);
}
const patched = src.indexOf(MARK) >= 0;
if (process.argv.indexOf('--status') >= 0) {
  console.log('目标文件: ' + file);
  console.log('combo 磁盘缓存已启用: ' + (patched ? '是' : '否'));
  console.log('备份存在: ' + (fs.existsSync(bak) ? '是' : '否'));
  process.exit(patched ? 0 : 1);
}
if (patched) { console.log('无需修改(已启用): ' + file); process.exit(0); }

const start = src.indexOf('function buildCombo(');
if (start < 0) { console.error('未定位到 buildCombo, 中止'); process.exit(2); }
const open = src.indexOf('{', start);
const end = endOfBlock(src, open);
if (open < 0 || end < 0) { console.error('buildCombo 函数体解析失败, 中止'); process.exit(2); }
const orig = src.slice(start, end + 1);
const renamed = orig.replace('function buildCombo(', 'function buildComboUncached(');
if (renamed === orig) { console.error('重命名失败, 中止'); process.exit(2); }
const wrapper = [
  'function buildCombo(records, revision) {',
  '  const cached = comboCacheRead(records, revision);',
  '  if (cached !== void 0) return cached;',
  '  const artifact = buildComboUncached(records, revision);',
  '  comboCacheWrite(records, revision, artifact);',
  '  return artifact;',
  '}'
].join(NLC) + NLC;
const out = src.slice(0, start) + CACHE_BLOCK + wrapper + renamed + src.slice(end + 1);

const tmp = file + '.tmp-combocache.js';
fs.writeFileSync(tmp, out);
try {
  cp.execFileSync(process.execPath, ['--check', tmp], { stdio: 'pipe' });
} catch (e) {
  console.error('语法校验失败, 已放弃(原文件未动): ' + String(e && e.stderr ? e.stderr : e && e.message).slice(0, 400));
  console.error('临时文件保留在: ' + tmp);
  process.exit(3);
}
if (!fs.existsSync(bak)) fs.copyFileSync(file, bak);
fs.renameSync(tmp, file);
console.log('已启用 combo 磁盘缓存: ' + file);
console.log('原始备份: ' + bak);
console.log('字节数: ' + src.length + ' -> ' + out.length);
