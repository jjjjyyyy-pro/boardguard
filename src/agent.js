#!/usr/bin/env node
/**
 * BoardGuard 自然语言改板 Agent
 *
 * 流程：读懂需求 → 读取板子现状 → 让模型产出操作计划 → 本地安全校验 → 生成可执行脚本
 *
 * 设计原则（也是和"让 AI 随便改"的区别）：
 *  1. 模型只负责"想改什么"，不负责"改多少才合规" —— 数值下限由规则表兜底
 *  2. 所有操作在本地先做一遍安全校验：越界/危险/不可识别的直接拒绝
 *  3. 生成的是可审阅的计划，不是直接执行 —— 用户看一眼再决定跑不跑
 *
 * 用法：
 *   node src/agent.js "把电源线加粗到 0.5mm"
 *   node src/agent.js "把不达标的孔环都改到合规" cases/from-eda.json
 */
const fs = require('fs');
const path = require('path');

const root = path.join(__dirname, '..');
const request = process.argv[2];
const boardPath = process.argv[3] || path.join(root, 'cases', 'from-eda.json');

if (!request) {
	console.error('用法: node src/agent.js "<你想让它做什么>" [board.json]');
	process.exit(1);
}

const board = JSON.parse(fs.readFileSync(boardPath, 'utf8'));
const RULES = JSON.parse(fs.readFileSync(path.join(root, 'rules', 'dfm-rules.json'), 'utf8')).rules;
const R = Object.fromEntries(RULES.map(r => [r.id, r]));

function readKey() {
	if (process.env.DEEPSEEK_API_KEY) return process.env.DEEPSEEK_API_KEY.trim();
	try {
		const cfg = JSON.parse(fs.readFileSync(path.join(root, 'bin', 'config.json'), 'utf8'));
		return cfg.deepseekApiKey || null;
	} catch { return null; }
}

/* ---------- 1. 把板子压缩成模型能看懂的摘要 ---------- */
const summary = {
	unit: 'mm',
	outlineVertices: (board.boardOutline || []).length,
	tracks: (board.tracks || []).map(t => ({
		id: t.id, layer: t.layer, width: +t.width.toFixed(3),
		from: [t.points[0][0], t.points[0][1]], to: [t.points[1][0], t.points[1][1]]
	})),
	vias: (board.vias || []).map(v => ({
		id: v.id, x: v.x, y: v.y,
		drill: +v.drill.toFixed(4), pad: +v.pad.toFixed(4),
		ring: +((v.pad - v.drill) / 2).toFixed(4)
	}))
};

const limits = {
	工艺下限: {
		minTrackWidth: R.TRACK_MIN_WIDTH.value,
		minClearance: R.CLEARANCE_MIN.value,
		minViaDrill: R.VIA_MIN_DRILL.value,
		minAnnularRing: R.VIA_MIN_ANNULAR_RING.value,
		minEdgeClearance: R.EDGE_CLEARANCE.value
	},
	推荐取值_默认按这个给: {
		trackWidth: 0.25,
		viaDrill: 0.3,
		viaPad: '孔径 + 0.3（即单边孔环 0.15）'
	}
};

/* ---------- 2. 让模型产出操作计划 ---------- */
const SYS = `你是 PCB 工程师助手，负责把用户的自然语言需求翻译成对 PCB 图元的编辑操作。

可用操作（只能输出这三种）：
1. {"op":"set_line_width","id":"<走线UUID>","to":<mm>,"why":"<一句话理由>"}
2. {"op":"move_line_y","id":"<走线UUID>","dy":<mm，正数向上/负值向下>,"why":"<一句话>"}
3. {"op":"resize_via","id":"<过孔UUID>","drill":<mm>,"pad":<mm>,"why":"<一句话>"}

硬性要求：
- id 必须来自我给你的图元列表，不许编造
- 不要删除任何图元
- **取值要给余量，不要卡在极限上**：默认按「推荐取值」给（线宽 0.25、孔径 0.3、孔环 0.15）。
  把参数改成刚好等于工艺下限，蚀刻公差一来就又超差了，那是外行做法。
  只有当用户明确说"最小改动""只求过线"时，才贴着下限给。
- 只输出 JSON 数组，不要 markdown、不要解释文字
- 如果无法完成需求，输出 {"reject":"原因"}
- 数值只写数字，不带单位`;

const USER = JSON.stringify({
	user_request: request,
	工艺下限: limits,
	板子现状: summary
}, null, 2);

async function plan(key) {
	const res = await fetch('https://api.deepseek.com/chat/completions', {
		method: 'POST',
		headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + key },
		body: JSON.stringify({
			model: 'deepseek-chat',
			temperature: 0,
			messages: [{ role: 'system', content: SYS }, { role: 'user', content: USER }]
		})
	});
	if (!res.ok) throw new Error('DeepSeek HTTP ' + res.status + ' ' + (await res.text()).slice(0, 200));
	const data = await res.json();
	const text = (data.choices?.[0]?.message?.content || '').trim()
		.replace(/^```(?:json)?/i, '').replace(/```$/, '').trim();
	return JSON.parse(text);
}

/* ---------- 3. 本地安全校验（模型说什么不算数，这里说了算） ---------- */
function validate(ops) {
	const valid = [];
	const rejected = [];
	const lineIds = new Set((board.tracks || []).map(t => t.id));
	const viaIds = new Set((board.vias || []).map(v => v.id));
	const viaById = Object.fromEntries((board.vias || []).map(v => [v.id, v]));

	for (const o of Array.isArray(ops) ? ops : []) {
		if (!o || typeof o !== 'object') { rejected.push({ op: o, reason: '格式非法' }); continue; }

		if (o.op === 'set_line_width') {
			if (!lineIds.has(o.id)) { rejected.push({ ...o, reason: '走线 id 不存在' }); continue; }
			const min = R.TRACK_MIN_WIDTH.value;
			const to = Math.max(Number(o.to), min);
			if (!Number.isFinite(to) || to <= 0) { rejected.push({ ...o, reason: '线宽非法' }); continue; }
			if (to > 5) { rejected.push({ ...o, reason: '线宽超过 5mm，疑似理解错误' }); continue; }
			if (to !== Number(o.to)) rejected.push({ ...o, reason: `线宽低于工艺下限，已抬到 ${min}mm`, adjusted: to });
			valid.push({ ...o, to: +to.toFixed(3) });
			continue;
		}

		if (o.op === 'move_line_y') {
			if (!lineIds.has(o.id)) { rejected.push({ ...o, reason: '走线 id 不存在' }); continue; }
			const dy = Number(o.dy);
			if (!Number.isFinite(dy) || Math.abs(dy) > 50) { rejected.push({ ...o, reason: '位移非法或超过 50mm' }); continue; }
			valid.push({ ...o, dy: +dy.toFixed(3) });
			continue;
		}

		if (o.op === 'resize_via') {
			if (!viaIds.has(o.id)) { rejected.push({ ...o, reason: '过孔 id 不存在' }); continue; }
			const v = viaById[o.id];
			let drill = Number(o.drill);
			let pad = Number(o.pad);
			if (!Number.isFinite(drill) || drill <= 0) drill = v.drill;
			if (!Number.isFinite(pad) || pad <= 0) pad = v.pad;
			// 硬兜底：孔径不低于下限，孔环不低于要求
			const minDrill = R.VIA_MIN_DRILL.value;
			const minPad = Math.max(pad, drill + 2 * R.VIA_MIN_ANNULAR_RING.value);
			if (drill < minDrill) { rejected.push({ ...o, reason: `孔径低于 ${minDrill}mm，已抬到下限` }); drill = minDrill; }
			if (pad < minPad) { rejected.push({ ...o, reason: '孔环不足，焊盘已加大', adjusted: +minPad.toFixed(3) }); pad = minPad; }
			if (pad <= drill) { rejected.push({ ...o, reason: '焊盘不大于孔径' }); continue; }
			valid.push({ ...o, drill: +drill.toFixed(3), pad: +pad.toFixed(3) });
			continue;
		}

		rejected.push({ ...o, reason: '不支持的操作类型' });
	}
	return { valid, rejected };
}

/* ---------- 4. 生成可执行脚本 ---------- */
function emit(ops) {
	const tplPath = path.join(root, 'tools', 'nl-apply.template.js');
	const genPath = path.join(root, 'tools', '_nl-apply.gen.js');
	const tpl = fs.readFileSync(tplPath, 'utf8');
	fs.writeFileSync(genPath, tpl.replace('__NL_PLAN__', JSON.stringify(ops)), 'utf8');
	return genPath;
}

/* ---------- 主流程 ---------- */
(async () => {
	const key = readKey();
	if (!key) { console.error('缺少 DeepSeek API key（bin/config.json 的 deepseekApiKey）'); process.exit(1); }

	let raw;
	try {
		raw = await plan(key);
	} catch (e) {
		console.error('模型调用失败：' + e.message);
		process.exit(1);
	}

	if (raw && raw.reject) {
		console.log(JSON.stringify({ ok: false, refused: raw.reject }, null, 2));
		process.exit(0);
	}

	const ops = Array.isArray(raw) ? raw : raw.ops || [];
	const { valid, rejected } = validate(ops);

	if (!valid.length) {
		console.log(JSON.stringify({ ok: false, message: '没有可通过安全校验的操作', rejected }, null, 2));
		process.exit(0);
	}

	const gen = emit(valid);
	const planOut = {
		request,
		board: path.relative(root, boardPath),
		generatedAt: new Date().toISOString(),
		model: 'deepseek-chat',
		operations: valid,
		safetyNotes: rejected,
		next: '双击 bin/run-nl.cmd 执行（会真的修改工程），然后重新跑 engine 复核'
	};
	fs.mkdirSync(path.join(root, 'out'), { recursive: true });
	fs.writeFileSync(path.join(root, 'out', 'nl-plan.json'), JSON.stringify(planOut, null, 2));

	console.log(JSON.stringify({
		ok: true,
		request,
		operations: valid.length,
		safetyAdjusted: rejected.length,
		plan: 'out/nl-plan.json',
		script: path.relative(root, gen),
		preview: valid.map(o => o.op + ' ' + String(o.id).slice(0, 8) + ' ' + o.why).slice(0, 8)
	}, null, 2));
})();
