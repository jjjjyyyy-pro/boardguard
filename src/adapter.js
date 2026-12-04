#!/usr/bin/env node
/**
 * 适配器：把编辑器读回的真实几何（mil）转成检索引擎的标准格式（mm）
 *
 * 输入：out/demo-build.result.json 或 out/board-read.result.json
 * 输出：cases/<name>.json
 *
 * Usage: node src/adapter.js [input.json] [outputName]
 */
const fs = require('fs');
const path = require('path');

const MIL = 39.3700787;
const toMm = v => (typeof v === 'number' && isFinite(v) ? Math.round((v / MIL) * 10000) / 10000 : null);

const root = path.join(__dirname, '..');
const inputPath = process.argv[2] || path.join(root, 'out', 'demo-build.result.json');
const outName = process.argv[3] || 'demo-board';

if (!fs.existsSync(inputPath)) {
  console.error('输入不存在: ' + inputPath);
  process.exit(1);
}

let raw = JSON.parse(fs.readFileSync(inputPath, 'utf8'));
if (typeof raw === 'string') raw = JSON.parse(raw);

const geo = raw.geometry || raw;
const lines = geo.lines || [];
const vias = geo.vias || [];
const pads = geo.pads || [];

const LAYER_NAME = {
  1: 'TOP', 2: 'BOTTOM', 3: 'TOP_SILKSCREEN', 4: 'BOTTOM_SILKSCREEN',
  5: 'TOP_SOLDER_MASK', 6: 'BOTTOM_SOLDER_MASK', 11: 'BOARD_OUTLINE', 12: 'MULTI'
};

const tracks = lines
  .filter(l => l.x1 != null && l.x2 != null)
  .map((l, i) => ({
    id: l.id || 'L' + (i + 1),
    layer: LAYER_NAME[l.layer] || String(l.layer),
    width: toMm(l.w),
    points: [[toMm(l.x1), toMm(l.y1)], [toMm(l.x2), toMm(l.y2)]],
    net: l.net || ''
  }));

const viaOut = vias.map((v, i) => ({
  id: 'V' + (i + 1),
  x: toMm(v.x),
  y: toMm(v.y),
  drill: toMm(v.hole),
  pad: toMm(v.dia),
  net: v.net || ''
}));

const padsOut = pads.map((p, i) => ({
  id: p.id || 'P' + (i + 1),
  x: toMm(p.x),
  y: toMm(p.y),
  w: toMm(p.w || p.width) || 0,
  h: toMm(p.h || p.height) || 0,
  net: p.net || ''
})).filter(p => p.x != null && p.y != null);

// 板框（当前脚本未绘制时为空，引擎会自动跳过板边相关规则）
const boardOutline = (geo.outline || []).map(p => [toMm(p[0]), toMm(p[1])]).filter(p => p[0] != null);

const board = {
  project: (raw.project && raw.project.name) || outName,
  source: 'EasyEDA Pro CLI readback',
  unit: 'mm',
  boardOutline,
  tracks,
  vias: viaOut,
  pads: padsOut,
  silkscreen: [],
  holes: []
};

const outDir = path.join(root, 'cases');
fs.mkdirSync(outDir, { recursive: true });
const outPath = path.join(outDir, outName + '.json');
fs.writeFileSync(outPath, JSON.stringify(board, null, 2), 'utf8');

console.log(JSON.stringify({
  ok: true,
  out: path.relative(root, outPath),
  tracks: tracks.length,
  vias: viaOut.length,
  pads: padsOut.length,
  boardOutlinePoints: boardOutline.length
}, null, 2));
