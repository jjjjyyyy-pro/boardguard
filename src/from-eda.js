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

const tracks = lines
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
	boardOutline: [],
	tracks,
	vias,
	pads: [],
	silkscreen: [],
	holes: []
};

fs.mkdirSync(path.dirname(outFile), { recursive: true });
fs.writeFileSync(outFile, JSON.stringify(board, null, 2), 'utf8');

console.log(JSON.stringify({
	ok: true,
	out: path.relative(root, outFile),
	tracks: tracks.length,
	vias: vias.length,
	probeSkipped: PROBE.length,
	sample: tracks[0] || null
}, null, 2));
