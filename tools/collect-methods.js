/**
 * 第二轮收集：把关键方法的完整签名（参数、返回、示例）抓到本地 out/doc-methods/
 * 只做只读查询，不改动任何工程。
 */
const { spawnSync } = require('child_process');
const fs = require('fs');
const path = require('path');

const root = path.join(__dirname, '..');
const cfg = JSON.parse(fs.readFileSync(path.join(root, 'bin', 'config.json'), 'utf8'));
const cli = cfg.cli;
const outDir = path.join(root, 'out', 'doc-methods');
fs.mkdirSync(outDir, { recursive: true });

function run(args, timeout = 90000) {
  const r = spawnSync(cli, args, { encoding: 'utf8', maxBuffer: 128 * 1024 * 1024, windowsHide: true, timeout });
  return { code: r.status, out: (r.stdout || '').trim(), err: (r.stderr || '').trim() };
}

function extractJson(text) {
  const start = text.indexOf('{"ok"');
  if (start < 0) return null;
  const end = text.lastIndexOf('}');
  try { return JSON.parse(text.slice(start, end + 1)); } catch { return null; }
}

const TARGETS = [
  ['DMT_Project', ['createProject', 'openProject', 'waitForReady', 'getCurrentProjectInfo', 'getProjectInfo', 'getAllProjectsUuid']],
  ['DMT_Board', ['createBoard', 'getAllBoardsInfo', 'getCurrentBoardInfo']],
  ['DMT_Pcb', ['createPcb', 'getAllPcbsInfo', 'getCurrentPcbInfo']],
  ['DMT_Schematic', ['createSchematic', 'getCurrentSchematicInfo']],
  ['PCB_Document', ['save', 'getPrimitivesInRegion', 'getPrimitiveAtPoint', 'zoomToBoardOutline', 'beginCommandGroup', 'commitCommandGroup']],
  ['PCB_Primitive', ['findPrimitives', 'getPrimitiveBoardLine', 'getPrimitivesBBox', 'getPrimitiveByPrimitiveId']],
  ['PCB_PrimitiveLine', ['getAll', 'get', 'create', 'modify']],
  ['PCB_PrimitiveVia', ['getAll', 'get', 'create']],
  ['PCB_PrimitivePad', ['getAll', 'get', 'create']],
  ['PCB_PrimitiveComponent', ['getAll', 'get']],
  ['PCB_Layer', ['getStackup', 'getAllLayers', 'getTheNumberOfCopperLayers']],
  ['PCB_Net', ['getAllNets', 'getNetlist']],
  ['PCB_Dfm', ['checkDfm', 'getDfmRules', 'getDfmAvailability']],
  ['PCB_Drc', ['checkDetailed', 'getDrcResult']],
  ['SYS_FileSystem', ['getProjectsPaths', 'saveFileToFileSystem', 'readFileFromFileSystem', 'existsPathInFileSystem']]
];

console.log('Collecting method signatures: ' + TARGETS.reduce((a, t) => a + t[1].length, 0) + ' methods');
let ok = 0, fail = 0;
for (const [cls, methods] of TARGETS) {
  for (const m of methods) {
    const r = run(['doc', 'api', '--class-name', cls, '--method-name', m]);
    const j = extractJson(r.out);
    if (j && j.ok) {
      fs.writeFileSync(path.join(outDir, cls + '.' + m + '.json'), JSON.stringify(j.value, null, 2), 'utf8');
      ok++;
      console.log('  OK   ' + cls + '.' + m);
    } else {
      fail++;
      console.log('  FAIL ' + cls + '.' + m);
    }
  }
}

// 顺带把 eprj3 源格式的类型清单也抓下来（本地文件直读方案要用）
console.log('');
console.log('Collecting format surface...');
const f = run(['doc', 'format', '--surface']);
const fj = extractJson(f.out);
if (fj && fj.ok) {
  fs.writeFileSync(path.join(root, 'out', 'format-surface.json'), JSON.stringify(fj.value, null, 2), 'utf8');
  console.log('  OK format surface');
} else {
  console.log('  FAIL format surface');
  fs.writeFileSync(path.join(root, 'out', 'format-surface.raw.txt'), (f.out || f.err).slice(0, 4000), 'utf8');
}

console.log('');
console.log('DONE  ok=' + ok + '  fail=' + fail);
