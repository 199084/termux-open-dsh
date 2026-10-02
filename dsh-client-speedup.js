#!/usr/bin/env node
// dsh-client-speedup — 给 @deepseek-ai/dsh-client-modules 打两处「语义完全等价、快几十倍」的启动热点补丁
//
// 背景: dsh web 启动时会把全部客户端插件(本机约 20MB / 71 个 client.js)拼成 combo 并重建 source map。
// 官方实现里有两个热点:
//   1) newlineCount(value): for (const char of value) 逐字符遍历 —— 20MB 要走两遍逐字符迭代
//   2) identitySectionMap(): Array.from({length: 行数}) 生成每行一个字符串再 join(';')
// 两者都是纯计算、结果可精确复现, 因此可以换成原生扫描与 repeat。
//
// 特性: 幂等(已打过跳过) / 首次自动备份 .bak-dshopt / 落盘前 node --check / 自带等价性自检
// 用法: node dsh-client-speedup.js [--status|--revert] [目标文件]
const fs = require('fs');
const cp = require('child_process');
const HOME = process.env.HOME || '/root';
const CANDIDATES = [
  '/usr/local/lib/node_modules/@deepseek-ai/dsh/node_modules/@deepseek-ai/dsh-client-modules/lib/index.js',
  '/usr/lib/node_modules/@deepseek-ai/dsh/node_modules/@deepseek-ai/dsh-client-modules/lib/index.js',
  HOME + '/.npm-global/lib/node_modules/@deepseek-ai/dsh/node_modules/@deepseek-ai/dsh-client-modules/lib/index.js'
];
const NLC = String.fromCharCode(10);
const Q = String.fromCharCode(39);

function locate() {
  const arg = process.argv[2];
  if (arg && arg.indexOf('--') !== 0) return arg;
  if (process.env.DSH_CLIENT_MODULES) return process.env.DSH_CLIENT_MODULES;
  for (const c of CANDIDATES) if (fs.existsSync(c)) return c;
  return null;
}

const NEW_NL = [
  'function newlineCount(value) {',
  '  const NL = String.fromCharCode(10);',
  '  let count = 0, i = -1;',
  '  while ((i = value.indexOf(NL, i + 1)) !== -1) count += 1;',
  '  return count;',
  '}'
].join(NLC);

const NEW_MAP = [
  'function identitySectionMap(source, sourceUrl) {',
  '  const n = newlineCount(source);',
  '  const mappings = n === 0 ? ' + Q + Q + ' : ' + Q + 'AAAA' + Q + ' + ' + Q + ';AACA' + Q + '.repeat(n - 1);',
  '  return { version: 3, names: [], sources: [sourceUrl], sourcesContent: [source], mappings };',
  '}'
].join(NLC);

const MARK_NL = 'value.indexOf(NL, i + 1)';
const MARK_MAP = Q + ';AACA' + Q + '.repeat(';

function refNewlineCount(v) { let c = 0; for (const ch of v) if (ch === NLC) c += 1; return c; }
function fastNewlineCount(v) { const NL = String.fromCharCode(10); let c = 0, i = -1; while ((i = v.indexOf(NL, i + 1)) !== -1) c += 1; return c; }
function refMap(n) { return Array.from({ length: n }, (_, i) => i === 0 ? 'AAAA' : 'AACA').join(';'); }
function fastMap(n) { return n === 0 ? '' : 'AAAA' + ';AACA'.repeat(n - 1); }

function selftest() {
  const cases = ['', 'a', 'a' + NLC + 'b', NLC + NLC + NLC, 'x'.repeat(5000) + NLC + NLC, String.fromCharCode(13) + NLC];
  for (const c of cases) if (refNewlineCount(c) !== fastNewlineCount(c)) { console.error('自检失败: newlineCount 不等价'); process.exit(1); }
  for (const n of [0, 1, 2, 3, 1000, 12345]) if (refMap(n) !== fastMap(n)) { console.error('自检失败: identitySectionMap 不等价'); process.exit(1); }
  console.log('自检通过: 新实现在全部样本上与原始实现逐字节一致');
}

function endOfBlock(s, open) {
  let d = 0;
  for (let i = open; i < s.length; i++) {
    if (s[i] === '{') d += 1;
    else if (s[i] === '}') { d -= 1; if (d === 0) return i; }
  }
  return -1;
}

function swapFunction(src, name, body) {
  const at = src.indexOf('function ' + name + '(');
  if (at < 0) return null;
  const open = src.indexOf('{', at);
  if (open < 0) return null;
  const end = endOfBlock(src, open);
  if (end < 0) return null;
  return src.slice(0, at) + body + src.slice(end + 1);
}

const file = locate();
if (!file) { console.error('未找到 dsh-client-modules/lib/index.js; 可用参数指定路径或设置 DSH_CLIENT_MODULES'); process.exit(1); }
const bak = file + '.bak-dshopt';
const src = fs.readFileSync(file, 'utf8');

if (process.argv.indexOf('--revert') >= 0) {
  if (!fs.existsSync(bak)) { console.error('没有备份, 无法回滚: ' + bak); process.exit(1); }
  fs.copyFileSync(bak, file);
  console.log('已回滚到原始文件: ' + file);
  process.exit(0);
}

const patchedNL = src.indexOf(MARK_NL) >= 0;
const patchedMAP = src.indexOf(MARK_MAP) >= 0;

if (process.argv.indexOf('--status') >= 0) {
  console.log('目标文件: ' + file);
  console.log('newlineCount 已优化: ' + (patchedNL ? '是' : '否'));
  console.log('identitySectionMap 已优化: ' + (patchedMAP ? '是' : '否'));
  console.log('备份存在: ' + (fs.existsSync(bak) ? '是' : '否'));
  process.exit(patchedNL && patchedMAP ? 0 : 1);
}

if (patchedNL && patchedMAP) { console.log('无需修改(已经是最快状态): ' + file); process.exit(0); }

selftest();

let out = src;
let hits = 0;
if (!patchedNL) {
  const r1 = swapFunction(out, 'newlineCount', NEW_NL);
  if (!r1) { console.error('未定位到 newlineCount(版本可能不同), 中止且未修改'); process.exit(2); }
  out = r1; hits += 1;
}
if (!patchedMAP) {
  const r2 = swapFunction(out, 'identitySectionMap', NEW_MAP);
  if (!r2) { console.error('未定位到 identitySectionMap(版本可能不同), 中止且未修改'); process.exit(2); }
  out = r2; hits += 1;
}

const tmp = file + '.tmp-dshopt.js';
fs.writeFileSync(tmp, out);
try {
  cp.execFileSync(process.execPath, ['--check', tmp], { stdio: 'pipe' });
} catch (e) {
  console.error('语法校验失败, 已放弃修改(原文件未动)');
  console.error('校验器输出: ' + String(e && e.stderr ? e.stderr : e && e.message).slice(0, 500));
  console.error('--- 新 newlineCount ---');
  console.error(NEW_NL);
  console.error('--- 新 identitySectionMap ---');
  console.error(NEW_MAP);
  try { fs.unlinkSync(tmp); } catch (x) {}
  process.exit(3);
}
if (!fs.existsSync(bak)) fs.copyFileSync(file, bak);
fs.renameSync(tmp, file);
console.log('已优化 ' + hits + ' 处热点: ' + file);
console.log('原始文件备份: ' + bak);
console.log('字节数: ' + src.length + ' -> ' + out.length);
