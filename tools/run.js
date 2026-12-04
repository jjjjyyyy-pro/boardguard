#!/usr/bin/env node
/**
 * Driver: run a JS code file inside the running EasyEDA Pro editor via lceda-pro CLI.
 * Handles session reuse/creation, strips log noise, saves full result to out/.
 *
 * Usage: node tools/run.js tools/probe-api.js
 */
const { spawnSync } = require('child_process');
const fs = require('fs');
const path = require('path');

const root = path.join(__dirname, '..');
const cfg = JSON.parse(fs.readFileSync(path.join(root, 'bin', 'config.json'), 'utf8'));
const cli = cfg.cli;

function call(args) {
  const r = spawnSync(cli, args, { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024, windowsHide: true });
  return { code: r.status, out: (r.stdout || '').trim(), err: (r.stderr || '').trim() };
}

function extractJson(text) {
  const start = text.indexOf('{');
  const end = text.lastIndexOf('}');
  if (start < 0 || end < start) return null;
  try { return JSON.parse(text.slice(start, end + 1)); } catch { return null; }
}

// 1. find or create a CLI session
let sid = null;
const listed = extractJson(call(['session', 'list']).out);
if (listed && Array.isArray(listed.value)) {
  const alive = listed.value.filter(s => s.status === 'alive');
  const pick = alive.find(s => s.origin === 'cli') || alive[0];
  if (pick) sid = pick.sessionId;
}
if (!sid) {
  const opened = extractJson(call(['open']).out);
  if (opened && opened.value) sid = opened.value.sessionId;
}
if (!sid) {
  console.error('[FAIL] 无法获得编辑器会话，请确认客户端已启动');
  process.exit(1);
}
console.log('[session] ' + sid);

// 2. invoke the code file
const codeFile = path.resolve(process.argv[2] || path.join(__dirname, 'probe-api.js'));
const res = call(['invoke', '--session', sid, '--ext-uuid', 'eda', '--code-file', codeFile]);

const outDir = path.join(root, 'out');
fs.mkdirSync(outDir, { recursive: true });
const name = path.basename(codeFile, '.js');
const rawPath = path.join(outDir, name + '.raw.txt');
fs.writeFileSync(rawPath, res.out + '\n--- STDERR ---\n' + res.err, 'utf8');

const parsed = extractJson(res.out);
if (!parsed) {
  console.error('[FAIL] 返回内容无法解析，原始输出已保存: ' + rawPath);
  process.exit(1);
}

const value = parsed.value !== undefined ? parsed.value : parsed;
fs.writeFileSync(path.join(outDir, name + '.result.json'), JSON.stringify(value, null, 2), 'utf8');

console.log('[ok] ' + parsed.ok);
console.log('[saved] out/' + name + '.result.json');
if (typeof value === 'string') {
  console.log('----- value -----');
  console.log(value.slice(0, 4000));
} else {
  console.log('----- value (head) -----');
  console.log(JSON.stringify(value).slice(0, 4000));
}
