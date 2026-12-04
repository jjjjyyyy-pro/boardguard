/**
 * 自然语言改板执行器（在编辑器内运行，由 src/agent.js 注入 NL_PLAN 后生成 _nl-apply.gen.js）
 * 每个操作：改 → 回读 → 校验；失败自动换写法，仍失败则如实记录
 */
const PLAN = [{"op":"set_line_width","id":"7ed169dc24385114","to":0.25,"why":"0.1mm 低于 0.127mm 工艺下限，按推荐线宽 0.25mm 给余量"},{"op":"set_line_width","id":"41772765a58f683c","to":0.25,"why":"0.1mm 低于 0.127mm 工艺下限，按推荐线宽 0.25mm 给余量"},{"op":"set_line_width","id":"e7a2467b1ed41162","to":0.25,"why":"0.1mm 低于 0.127mm 工艺下限，按推荐线宽 0.25mm 给余量"},{"op":"resize_via","id":"8070cca196968561","drill":0.3,"pad":0.6,"why":"孔环 0.0228mm 远低于 0.13mm 下限，按推荐孔径 0.3mm、单边孔环 0.15mm 重设"},{"op":"resize_via","id":"6941897065f1b9f6","drill":0.3,"pad":0.6,"why":"孔环 0.0051mm 远低于 0.13mm 下限，按推荐孔径 0.3mm、单边孔环 0.15mm 重设"}];
const MIL = 39.3700787;
const mm2mil = v => Math.round(v * MIL * 1000) / 1000;

const out = { version: 1, steps: [], errors: [], results: [], reread: { lines: [], vias: [] } };
const step = (n, d) => out.steps.push(d === undefined ? n : n + ' :: ' + d);
const err = (t, e) => out.errors.push(t + ' -> ' + ((e && e.message) || e));
async function safe(t, fn) { try { return await fn(); } catch (e) { err(t, e); return undefined; } }
const sleep = ms => new Promise(r => eda.sys_Timer.setTimeoutTimer('w' + Math.random(), ms, r));

// 找 PCB 并打开（画布 API 前置条件）
const pcbs = await safe('getAllPcbsInfo', () => eda.dmt_Pcb.getAllPcbsInfo());
if (!Array.isArray(pcbs) || !pcbs.length) return JSON.stringify(out);
const pcbUuid = pcbs[pcbs.length - 1].uuid;
out.pcb = { uuid: pcbUuid, name: pcbs[pcbs.length - 1].name };
await safe('openDocument', () => eda.dmt_EditorControl.openDocument(pcbUuid));
await sleep(2200);

const rd = (o, keys) => { const r = {}; for (const k of keys) { try { r[k] = o['getState_' + k] ? o['getState_' + k]() : undefined; } catch (e) { r[k] = null; } } return r; };
const done = async o => { if (o && typeof o.done === 'function') await o.done(); };
const setOn = (o, kv) => { for (const [k, v] of Object.entries(kv)) { const f = o['setState_' + k]; if (typeof f !== 'function') throw new Error('no setter ' + k); f.call(o, v); } };

async function readLine(id) {
	const o = await safe('line.get', () => eda.pcb_PrimitiveLine.get(id));
	if (!o) return null;
	const s = rd(o, ['LineWidth', 'StartY', 'EndY']);
	return { w: s.LineWidth, y1: s.StartY, y2: s.EndY };
}
async function readVia(id) {
	const o = await safe('via.get', () => eda.pcb_PrimitiveVia.get(id));
	if (!o) return null;
	const s = rd(o, ['HoleDiameter', 'Diameter']);
	return { hole: s.HoleDiameter, dia: s.Diameter };
}

for (const act of PLAN) {
	const rec = { ...act, applied: false, by: null, verified: null };

	if (act.op === 'set_line_width') {
		const target = mm2mil(act.to);
		const r1 = await safe('modify.width', () => eda.pcb_PrimitiveLine.modify(act.id, { lineWidth: target }));
		if (r1) { await safe('modify.done', () => done(r1)); rec.by = 'modify'; }
		let now = await readLine(act.id);
		if (!now || Math.abs(now.w - target) > 0.5) {
			const o = await safe('get.line', () => eda.pcb_PrimitiveLine.get(act.id));
			if (o) { const ok = await safe('setState.width', async () => { setOn(o, { LineWidth: target }); await done(o); return true; }); if (ok) rec.by = 'setState'; }
			now = await readLine(act.id);
		}
		rec.verified = now ? now.w : null;
		rec.applied = !!now && Math.abs(now.w - target) <= 0.5;
	}

	if (act.op === 'move_line_y') {
		const dy = mm2mil(act.dy);
		const before = await readLine(act.id);
		if (before) {
			const y1 = Math.round((before.y1 + dy) * 1000) / 1000;
			const y2 = Math.round((before.y2 + dy) * 1000) / 1000;
			const r1 = await safe('modify.move', () => eda.pcb_PrimitiveLine.modify(act.id, { startY: y1, endY: y2 }));
			if (r1) { await safe('modify.done', () => done(r1)); rec.by = 'modify'; }
			let now = await readLine(act.id);
			if (!now || Math.abs(now.y1 - y1) > 0.5) {
				const o = await safe('get.line', () => eda.pcb_PrimitiveLine.get(act.id));
				if (o) { const ok = await safe('setState.move', async () => { setOn(o, { StartY: y1, EndY: y2 }); await done(o); return true; }); if (ok) rec.by = 'setState'; }
				now = await readLine(act.id);
			}
			rec.verified = now ? now.y1 : null;
			rec.applied = !!now && Math.abs(now.y1 - y1) <= 0.5;
		}
	}

	if (act.op === 'resize_via') {
		const hole = mm2mil(act.drill), dia = mm2mil(act.pad);
		const r1 = await safe('modify.via', () => eda.pcb_PrimitiveVia.modify(act.id, { holeDiameter: hole, diameter: dia }));
		if (r1) { await safe('modify.done', () => done(r1)); rec.by = 'modify'; }
		let now = await readVia(act.id);
		if (!now || Math.abs(now.hole - hole) > 0.5 || Math.abs(now.dia - dia) > 0.5) {
			const o = await safe('get.via', () => eda.pcb_PrimitiveVia.get(act.id));
			if (o) { const ok = await safe('setState.via', async () => { setOn(o, { HoleDiameter: hole, Diameter: dia }); await done(o); return true; }); if (ok) rec.by = 'setState'; }
			now = await readVia(act.id);
		}
		rec.verified = now ? { hole: now.hole, dia: now.dia } : null;
		rec.applied = !!now && Math.abs(now.hole - hole) <= 0.5 && Math.abs(now.dia - dia) <= 0.5;
	}

	out.results.push(rec);
	await sleep(120);
}

await safe('save', () => eda.pcb_Document.save());
await sleep(600);

const lines = await safe('getAllLines', () => eda.pcb_PrimitiveLine.getAll());
if (Array.isArray(lines)) out.reread.lines = lines.map(l => rd(l, ['PrimitiveId', 'Net', 'Layer', 'StartX', 'StartY', 'EndX', 'EndY', 'LineWidth']));
const vias = await safe('getAllVias', () => eda.pcb_PrimitiveVia.getAll());
if (Array.isArray(vias)) out.reread.vias = vias.map(v => rd(v, ['PrimitiveId', 'Net', 'X', 'Y', 'HoleDiameter', 'Diameter']));

out.appliedCount = out.results.filter(r => r.applied).length;
out.failedCount = out.results.filter(r => !r.applied).length;
step('done', out.appliedCount + '/' + out.results.length);

const text = JSON.stringify(out);
return text.length > 11000 ? text.slice(0, 11000) : text;
