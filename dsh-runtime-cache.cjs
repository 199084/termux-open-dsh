'use strict';
// DSH can exit explicitly or receive SIGTERM; persist compiled modules first.
const { flushCompileCache } = require('node:module');
if (typeof flushCompileCache === 'function') {
  const flush = () => { try { flushCompileCache(); } catch {} };
  process.once('exit', flush);
  process.once('SIGTERM', flush);
  process.once('SIGINT', flush);
}
