/**
 * 一次性收集脚本（用户在桌面双击 run 触发）
 * 1) 用 doc api 把本项目需要的 API 类定义全部拉到本地 out/doc/
 * 2) 在编辑器里执行探针 JS，返回工程结构与真实 PCB 几何样本 out/
 *
 * 只读 + 建一个示例工程，不改动用户已有工程。
 */
const { spawnSync } = require('child_process');
const fs = require('fs');
const path = require('path');

const root = path.join(__dirname, '..');
const cfg = JSON.parse(fs.readFileSync(path.join(root, 'bin', 'config.json'), 'utf8'));
const cli = cfg.cli;
const outDir = path.join(root, 'out');
const docDir = path.join(outDir, 'doc');
fs.mkdirSync(docDir, { recursive: true });

function run(args, timeout = 120000) {
  const r = spawnSync(cli, args, { encoding: 'utf8', maxBuffer: 128 * 1024 * 1024, windowsHide: true, timeout });
  return { code: r.status, out: (r.stdout || '').trim(), err: (r.stderr || '').trim(), error: r.error };
}

function extractJson(text) {
  const start = text.indexOf('{"ok"');
  if (start < 0) return null;
  const end = text.lastIndexOf('}');
  try { return JSON.parse(text.slice(start, end + 1)); } catch { return null; }
}

// ---------- 1. 抓 API 文档 ----------
const CLASSES = [
  'PCB_Dfm', 'IPCB_DfmRule', 'IPCB_DfmCheckOptions', 'IPCB_DfmCheckResult', 'IPCB_DfmIssue', 'IPCB_DfmAvailability',
  'PCB_Drc', 'IPCB_DrcViolation', 'IPCB_DrcResult',
  'PCB_Document', 'PCB_Layer', 'IPCB_LayerItem', 'IPCB_Stackup', 'IPCB_StackupLayer',
  'PCB_Primitive', 'IPCB_Primitive', 'IPCB_FindPrimitivesOptions', 'IPCB_PrimitiveSummary',
  'PCB_PrimitiveLine', 'IPCB_PrimitiveLine',
  'PCB_PrimitiveVia', 'IPCB_PrimitiveVia',
  'PCB_PrimitivePad', 'IPCB_PrimitivePad', 'TPCB_PrimitivePadHole',
  'PCB_PrimitiveComponent', 'IPCB_PrimitiveComponent',
  'PCB_Net', 'IPCB_NetInfo',
  'DMT_Project', 'DMT_Pcb', 'DMT_Board'
];

console.log('[1/2] Querying API docs (' + CLASSES.length + ' classes)...');
const docIndex = {};
for (const name of CLASSES) {
  const r = run(['doc', 'api', '--class-name', name], 90000);
  const j = extractJson(r.out);
  if (j && j.ok) {
    fs.writeFileSync(path.join(docDir, name + '.json'), JSON.stringify(j.value, null, 2), 'utf8');
    const v = j.value || {};
    const n = (v.methods && v.methods.length) || (v.fields && v.fields.length) || (v.values && v.values.length) || 0;
    docIndex[name] = { ok: true, entries: n };
    console.log('  OK   ' + name + ' (' + n + ')');
  } else {
    docIndex[name] = { ok: false, err: (r.err || r.out).slice(0, 200) };
    console.log('  FAIL ' + name + ' :: ' + ((r.err || r.out) || '').slice(0, 120));
  }
}
fs.writeFileSync(path.join(outDir, 'doc-index.json'), JSON.stringify(docIndex, null, 2), 'utf8');

// ---------- 2. 会话 + 探针 ----------
console.log('');
console.log('[2/2] Running probe inside editor...');

let sid = null;
const listed = extractJson(run(['session', 'list'], 30000).out);
if (listed && Array.isArray(listed.value)) {
  const alive = listed.value.filter(s => s.status === 'alive');
  const pick = alive.find(s => s.origin === 'cli') || alive[0];
  if (pick) sid = pick.sessionId;
}
if (!sid) {
  const opened = extractJson(run(['open'], 120000).out);
  if (opened && opened.value) sid = opened.value.sessionId;
}
if (!sid) {
  console.error('[FAIL] 拿不到编辑器会话，请确认嘉立创EDA专业版已经打开');
  process.exit(1);
}
console.log('  session: ' + sid);

const codeFile = path.join(__dirname, 'probe-api.js');
const res = run(['invoke', '--session', sid, '--ext-uuid', 'eda', '--code-file', codeFile], 180000);
fs.writeFileSync(path.join(outDir, 'probe-api.raw.txt'), res.out + '\n--- STDERR ---\n' + res.err, 'utf8');

const parsed = extractJson(res.out);
if (!parsed) {
  console.error('[FAIL] invoke 返回无法解析，原始输出见 out/probe-api.raw.txt');
  console.error((res.out || res.err || '').slice(0, 800));
  process.exit(1);
}

const value = parsed.value !== undefined ? parsed.value : parsed;
fs.writeFileSync(path.join(outDir, 'probe-api.result.json'), JSON.stringify(value, null, 2), 'utf8');
console.log('  invoke ok: ' + parsed.ok);
console.log('  saved: out/probe-api.result.json');

console.log('');
console.log('ALL DONE');
