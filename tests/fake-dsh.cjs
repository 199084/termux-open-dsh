#!/usr/bin/env node
'use strict';
const fs = require('node:fs');
const http = require('node:http');
const cp = require('node:child_process');
const args = process.argv.slice(2);
fs.appendFileSync(process.env.FAKE_EVENTS, JSON.stringify({ args, cache: process.env.NODE_COMPILE_CACHE, pid: process.pid }) + '\n');
if (args[0] === 'plugin') process.exit(process.env.FAKE_PLUGIN_FAIL ? 1 : 0);
if (process.env.FAKE_EXIT) { console.error('fixture startup failure'); process.exit(7); }
const port = Number(args[args.indexOf('--port') + 1]);
const host = args[args.indexOf('--host') + 1];
if (process.env.FAKE_CHILD_PID) {
  const child = cp.spawn(process.execPath, ['-e', 'setInterval(()=>{},1000)'], { stdio: 'ignore' });
  fs.writeFileSync(process.env.FAKE_CHILD_PID, String(child.pid));
}
if (process.env.FAKE_IGNORE_TERM) process.on('SIGTERM', () => {});
const server = http.createServer((req, res) => {
  res.statusCode = Number(process.env.FAKE_STATUS || 200);
  res.end('fixture');
});
setTimeout(() => server.listen(port, host, () => {
  if (!process.env.FAKE_NO_READY) {
    setTimeout(() => console.log(`dsh web: http://${host}:${port}/?token=fixture-secret`), Number(process.env.FAKE_READY_DELAY || 0));
  }
}), Number(process.env.FAKE_DELAY || 0));
