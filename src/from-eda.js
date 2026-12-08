#!/usr/bin/env node
/**
 * 适配器：把从嘉立创 EDA 读回的真实几何（单位 mil）转成规则引擎的输入格式（单位 mm）。
 *
 * 输入：out/build-and-read.result.json   （CLI 在编辑器内执行后回传的原始数据）
 * 输出：cases/from-eda.json              （规则引擎可直接消费）
 *
 * 用法：node src/from-eda.js [原始结果文件]
 */
const fs = require('fs');
const path = require('path');

const root = path.join(__dirname, '..');
const inFile = process.argv[2] || path.join(root, 'out', 'build-and-read.result.json');
const outFile = process.argv[3] || path.join(root, 'cases', 'from-eda.json');

const MIL = 39.3700787;                       // 1mm = 39.37mil
const toMm = v => Math.round((v / MIL) * 10000) / 10000;

let raw = JSON.parse(fs.readFileSync(inFile, 'utf8'));
if (typeof raw === 'string') raw = JSON.parse(raw);
if (raw.value !== undefined) raw = typeof raw.value === 'string' ? JSON.parse(raw.value) : raw.value;

const LAYER_NAME = { 1: 'TOP', 2: 'BOTTOM' };

// 兼容两种来源：初次读取（geometry）与修复后回读（reread）
const geo = raw.geometry || raw.reread || {};
const lines = geo.lines || [];
const viasRaw = geo.vias || [];

// 注意：第一段 (50,50) 是脚本探测 net 参数时留下的探针线，不属于设计内容
const PROBE = lines.filter(l =>
	l.StartX === 50 && l.StartY === 50 && l.EndX === 100 && l.LineWidth === 10);

// 板框：layer 11 上的线段，按端点首尾相连拼成闭合多边形
function buildOutline(segs) {
	if (!segs.length) return [];
	const key = p => p[0].toFixed(3) + ',' + p[1].toFixed(3);
	const pool = segs.map(s => [s.points[0], s.points[1]]);
	const used = new Set();
	const first = pool[0];
	const chain = [first[0], first[1]];
	used.add(0);
	for (let guard = 0; guard < pool.length * 2; guard++) {
		const tail = chain[chain.length - 1];
		if (key(tail) === key(chain[0]) && chain.length > 2) break;
		let found = -1;
		for (let i = 0; i < pool.length; i++) {
			if (used.has(i)) continue;
			if (key(pool[i][0]) === key(tail)) { found = i; chain.push(pool[i][1]); break; }
			if (key(pool[i][1]) === key(tail)) { found = i; chain.push(pool[i][0]); break; }
		}
		if (found < 0) break;
		used.add(found);
	}
	if (chain.length > 1 && key(chain[chain.length - 1]) === key(chain[0])) chain.pop();
	return chain;
}

const outlineSegs = lines
	.filter(l => l.Layer === 11)
	.map(l => ({ id: l.PrimitiveId, points: [[toMm(l.StartX), toMm(l.StartY)], [toMm(l.EndX), toMm(l.EndY)]] }));

const tracks = lines
	.filter(l => l.Layer !== 11)
	.filter(l => !(PROBE.length && l.PrimitiveId === PROBE[0].PrimitiveId))
	.map(l => ({
		id: l.PrimitiveId,
		net: l.Net || '',
		layer: LAYER_NAME[l.Layer] || String(l.Layer),
		width: toMm(l.LineWidth),
		points: [[toMm(l.StartX), toMm(l.StartY)], [toMm(l.EndX), toMm(l.EndY)]]
	}));

const vias = viasRaw.map(v => ({
	id: v.PrimitiveId,
	net: v.Net || '',
	x: toMm(v.X),
	y: toMm(v.Y),
	drill: toMm(v.HoleDiameter),
	pad: toMm(v.Diameter)
}));

const board = {
	project: (raw.pcb && raw.pcb.name) || 'EDA 工程',
	source: {
		kind: 'lceda-pro CLI（真实工程数据）',
		pcbUuid: raw.pcb ? raw.pcb.uuid : null,
		unit: 'mil -> mm',
		readAt: new Date().toISOString(),
		stackup: raw.stackup || null
	},
	boardOutline: buildOutline(outlineSegs),
	tracks,
	vias,
	pads: (geo.pads || []).map(p => {
		const w = p.Width != null ? toMm(p.Width) : (p.PadWidth != null ? toMm(p.PadWidth) : null);
		const h = p.Height != null ? toMm(p.Height) : (p.PadHeight != null ? toMm(p.PadHeight) : null);
		const hole = p.HoleDiameter != null ? toMm(p.HoleDiameter) : (p.Hole != null ? toMm(p.Hole) : 0);
		return {
			id: p.PrimitiveId,
			x: toMm(p.X), y: toMm(p.Y),
			w: w || 0, h: h || 0,
			hole,
			layer: LAYER_NAME[p.Layer] || String(p.Layer || ''),
			net: p.Net || ''
		};
	}).filter(p => p.w > 0 && p.h > 0),
	silkscreen: [],
	holes: []
};

fs.mkdirSync(path.dirname(outFile), { recursive: true });
fs.writeFileSync(outFile, JSON.stringify(board, null, 2), 'utf8');

console.log(JSON.stringify({
	ok: true,
	out: path.relative(root, outFile),
	tracks: tracks.length,
	outlineVertices: board.boardOutline.length,
	vias: vias.length,
	probeSkipped: PROBE.length,
	sample: tracks[0] || null
}, null, 2));
