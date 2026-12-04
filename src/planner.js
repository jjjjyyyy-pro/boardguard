#!/usr/bin/env node
/**
 * 修复规划器：把规则告警转成「最小改动方案」。
 *
 * 设计原则：
 *  1. 改动尽量小 —— 优先改参数，其次平移，绝不删图元
 *  2. 每条改动都可解释 —— 写明 from / to / 依据哪条规则
 *  3. 不能自动修的（如板框缺失）明确标注为人工处理，不假装能修
 *
 * 用法：node src/planner.js cases/from-eda.json
 * 输出：out/fix-plan.json + tools/_apply-fix.gen.js（供编辑器内执行）
 */
const fs = require('fs');
const path = require('path');

const root = path.join(__dirname, '..');
const boardPath = process.argv[2] || path.join(root, 'cases', 'from-eda.json');
const board = JSON.parse(fs.readFileSync(boardPath, 'utf8'));
const RULES = JSON.parse(fs.readFileSync(path.join(root, 'rules', 'dfm-rules.json'), 'utf8')).rules;
const R = Object.fromEntries(RULES.map(r => [r.id, r]));

const MIL = 39.3700787;
const round = (v, n = 3) => Math.round(v * 10 ** n) / 10 ** n;
const PREF = { trackWidth: 0.25, viaDrill: 0.3, annularRing: 0.15, clearanceMargin: 0.05 };

const actions = [];
const manual = [];

/* ---------- 1. 线宽 ---------- */
const wide = new Map();          // 规划后的目标线宽，供间距计算使用（否则会算漏）
(board.tracks || []).forEach(t => {
	if (t.width < R.TRACK_MIN_WIDTH.value) {
		wide.set(t.id, PREF.trackWidth);
		actions.push({
			kind: 'line.width', id: t.id, layer: t.layer,
			from: t.width, to: PREF.trackWidth,
			rule: 'TRACK_MIN_WIDTH',
			why: `线宽 ${t.width}mm 低于工艺下限 ${R.TRACK_MIN_WIDTH.value}mm，加到 ${PREF.trackWidth}mm 可留足蚀刻余量且不加价`
		});
	}
});

/* ---------- 2. 线间距（平移后者） ---------- */
const trk = (board.tracks || []).map(t => ({ ...t }));
const moved = new Map();
const distPointToSeg = (p, a, b) => {
	const dx = b[0] - a[0], dy = b[1] - a[1], l2 = dx * dx + dy * dy;
	if (l2 === 0) return Math.hypot(p[0] - a[0], p[1] - a[1]);
	let t = ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / l2;
	t = Math.max(0, Math.min(1, t));
	return Math.hypot(p[0] - (a[0] + t * dx), p[1] - (a[1] + t * dy));
};
const segSeg = (a1, a2, b1, b2) => {
	const cross = (o, p, q) => (p[0] - o[0]) * (q[1] - o[1]) - (p[1] - o[1]) * (q[0] - o[0]);
	const d1 = cross(b1, b2, a1), d2 = cross(b1, b2, a2), d3 = cross(a1, a2, b1), d4 = cross(a1, a2, b2);
	if (((d1 > 0 && d2 < 0) || (d1 < 0 && d2 > 0)) && ((d3 > 0 && d4 < 0) || (d3 < 0 && d4 > 0))) return 0;
	return Math.min(distPointToSeg(a1, b1, b2), distPointToSeg(a2, b1, b2), distPointToSeg(b1, a1, a2), distPointToSeg(b2, a1, a2));
};

const widthOf = t => wide.get(t.id) ?? moved.get(t.id)?.width ?? t.width;

for (let i = 0; i < trk.length; i++) {
	for (let j = i + 1; j < trk.length; j++) {
		const a = trk[i], b = trk[j];
		if (a.layer !== b.layer) continue;
		const gap = segSeg(a.points[0], a.points[1], b.points[0], b.points[1]) - widthOf(a) / 2 - widthOf(b) / 2;
		if (gap >= R.CLEARANCE_MIN.value) continue;

		const need = R.CLEARANCE_MIN.value + PREF.clearanceMargin - gap;
		const dir = (b.points[0][1] - a.points[0][1]) >= 0 ? 1 : -1;
		const prev = moved.get(b.id) || { width: b.width, dy: 0 };
		const dy = round(prev.dy + need * dir);
		moved.set(b.id, { width: prev.width, dy });
		actions.push({
			kind: 'line.moveY', id: b.id, layer: b.layer,
			from: b.points[0][1], to: round(b.points[0][1] + dy), dy,
			rule: 'CLEARANCE_MIN',
			why: `与 ${a.id.slice(0, 8)} 边到边仅 ${round(gap)}mm（低于 ${R.CLEARANCE_MIN.value}mm），沿 Y 向平移 ${Math.abs(round(dy))}mm 让出间距`
		});
	}
}

/* ---------- 3. 过孔 ---------- */
(board.vias || []).forEach(v => {
	const ring = (v.pad - v.drill) / 2;
	const drillTo = v.drill < R.VIA_MIN_DRILL.value ? PREF.viaDrill : v.drill;
	const needPad = round(drillTo + 2 * PREF.annularRing);
	if (drillTo !== v.drill || ring < R.VIA_MIN_ANNULAR_RING.value) {
		const padTo = Math.max(needPad, v.pad);
		actions.push({
			kind: 'via.resize', id: v.id,
			from: { drill: v.drill, pad: v.pad }, to: { drill: drillTo, pad: padTo },
			rule: drillTo !== v.drill ? 'VIA_MIN_DRILL' : 'VIA_MIN_ANNULAR_RING',
			why: drillTo !== v.drill
				? `孔径 ${v.drill}mm 低于 ${R.VIA_MIN_DRILL.value}mm，改为 ${drillTo}mm，同时焊盘给到 ${padTo}mm 保证孔环`
				: `孔环仅 ${round(ring)}mm 低于 ${R.VIA_MIN_ANNULAR_RING.value}mm，焊盘 ${v.pad}mm → ${padTo}mm`
		});
	}
});

/* ---------- 4. 必须人工处理的 ---------- */
if (!(board.boardOutline || []).length) {
	manual.push({
		rule: 'OUTLINE_CLOSED',
		why: '板框缺失，扩展 API 没有提供板框折线的创建接口（PCB_PrimitivePolyline 未开放）',
		how: '在 EDA 里用「板框层 → 折线」画一圈闭合外形，尺寸即为成品尺寸'
	});
}

const plan = {
	generatedAt: new Date().toISOString(),
	board: boardPath,
	autoFixable: actions.length,
	manualRequired: manual.length,
	actions,
	manual
};

fs.mkdirSync(path.join(root, 'out'), { recursive: true });
fs.writeFileSync(path.join(root, 'out', 'fix-plan.json'), JSON.stringify(plan, null, 2));

/* ---------- 生成编辑器内可执行的脚本 ---------- */
const tplPath = path.join(root, 'tools', 'apply-fix.template.js');
const genPath = path.join(root, 'tools', '_apply-fix.gen.js');
const tpl = fs.readFileSync(tplPath, 'utf8');
const injected = tpl.replace('__FIX_PLAN__', JSON.stringify(plan.actions));
fs.writeFileSync(genPath, injected, 'utf8');

console.log(JSON.stringify({
	ok: true,
	autoFixable: actions.length,
	manualRequired: manual.length,
	plan: 'out/fix-plan.json',
	generated: 'tools/_apply-fix.gen.js',
	byRule: actions.reduce((m, a) => (m[a.rule] = (m[a.rule] || 0) + 1, m), {})
}, null, 2));
