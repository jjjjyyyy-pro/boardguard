/**
 * 修复执行器（在编辑器内运行，由 src/planner.js 注入 FIX_PLAN 后生成 _apply-fix.gen.js）
 *
 * 每一步都做「改 → 回读 → 校验」，三种写法依次兜底：
 *   1) 专用 modify(primitiveId, { ... })
 *   2) 取到图元对象后 setState_* + done()
 *   3) 放弃并如实记录失败
 */
const PLAN = __FIX_PLAN__;
const MIL = 39.3700787;
const mm2mil = v => Math.round(v * MIL * 1000) / 1000;

const out = { version: 1, steps: [], errors: [], results: [], reread: { lines: [], vias: [] } };
const step = (n, d) => out.steps.push(d === undefined ? n : n + ' :: ' + d);
const pushErr = (t, e) => out.errors.push(t + ' -> ' + ((e && e.message) || e));
const sleep = ms => new Promise(r => eda.sys_Timer.setTimeoutTimer('w' + Math.random(), ms, r));

async function attempt(tag, fn) {
	try { return await fn(); } catch (e) { pushErr(tag, e); return undefined; }
}

// ---------- 找 PCB 并打开 ----------
const pcbs = await attempt('getAllPcbsInfo', () => eda.dmt_Pcb.getAllPcbsInfo());
if (!Array.isArray(pcbs) || !pcbs.length) return JSON.stringify(out);
const pcbUuid = pcbs[pcbs.length - 1].uuid;
out.pcb = { uuid: pcbUuid, name: pcbs[pcbs.length - 1].name };
await attempt('openDocument', () => eda.dmt_EditorControl.openDocument(pcbUuid));
await sleep(2200);
const cur = await attempt('getCurrentPcbInfo', () => eda.dmt_Pcb.getCurrentPcbInfo());
out.activePcb = cur ? cur.uuid : null;

// ---------- 工具：读单个图元状态 ----------
async function readLine(id) {
	const o = await attempt('line.get/' + id, () => eda.pcb_PrimitiveLine.get(id));
	if (!o) return null;
	const g = k => { try { return o['getState_' + k] ? o['getState_' + k]() : undefined; } catch (e) { return undefined; } };
	return { id, w: g('LineWidth'), y1: g('StartY'), y2: g('EndY'), x1: g('StartX') };
}
async function readVia(id) {
	const o = await attempt('via.get/' + id, () => eda.pcb_PrimitiveVia.get(id));
	if (!o) return null;
	const g = k => { try { return o['getState_' + k] ? o['getState_' + k]() : undefined; } catch (e) { return undefined; } };
	return { id, hole: g('HoleDiameter'), dia: g('Diameter') };
}
function setOn(obj, kv) {
	for (const [k, v] of Object.entries(kv)) {
		const f = obj['setState_' + k];
		if (typeof f !== 'function') throw new Error('no setter ' + k);
		f.call(obj, v);
	}
}
const done = async obj => { if (obj && typeof obj.done === 'function') await obj.done(); };

// ---------- 逐条执行 ----------
for (const act of PLAN) {
	const rec = { ...act, applied: false, by: null, verified: null };

	if (act.kind === 'line.width') {
		const target = mm2mil(act.to);
		// 写法 1：modify
		const r1 = await attempt('modify/width/' + act.id, () => eda.pcb_PrimitiveLine.modify(act.id, { lineWidth: target }));
		if (r1) { await attempt('modify.done', () => done(r1)); rec.by = 'modify'; }
		let now = await readLine(act.id);
		if (!now || Math.abs(now.w - target) > 0.5) {
			// 写法 2：setState
			const o = await attempt('get/width/' + act.id, () => eda.pcb_PrimitiveLine.get(act.id));
			if (o) {
				const ok2 = await attempt('setState/width/' + act.id, async () => { setOn(o, { LineWidth: target }); await done(o); return true; });
				if (ok2) rec.by = 'setState';
			}
			now = await readLine(act.id);
		}
		rec.verified = now ? now.w : null;
		rec.applied = !!now && Math.abs(now.w - target) <= 0.5;
	}

	if (act.kind === 'line.moveY') {
		const dyMil = mm2mil(act.dy);
		const before = await readLine(act.id);
		if (before) {
			const y1 = Math.round((before.y1 + dyMil) * 1000) / 1000;
			const y2 = Math.round((before.y2 + dyMil) * 1000) / 1000;
			const r1 = await attempt('modify/moveY/' + act.id, () => eda.pcb_PrimitiveLine.modify(act.id, { startY: y1, endY: y2 }));
			if (r1) { await attempt('modify.done', () => done(r1)); rec.by = 'modify'; }
			let now = await readLine(act.id);
			if (!now || Math.abs(now.y1 - y1) > 0.5) {
				const o = await attempt('get/moveY/' + act.id, () => eda.pcb_PrimitiveLine.get(act.id));
				if (o) {
					const ok2 = await attempt('setState/moveY/' + act.id, async () => { setOn(o, { StartY: y1, EndY: y2 }); await done(o); return true; });
					if (ok2) rec.by = 'setState';
				}
				now = await readLine(act.id);
			}
			rec.verified = now ? now.y1 : null;
			rec.applied = !!now && Math.abs(now.y1 - y1) <= 0.5;
		}
	}

	if (act.kind === 'via.resize') {
		const hole = mm2mil(act.to.drill), dia = mm2mil(act.to.pad);
		const r1 = await attempt('modify/via/' + act.id, () => eda.pcb_PrimitiveVia.modify(act.id, { holeDiameter: hole, diameter: dia }));
		if (r1) { await attempt('modify.done.via', () => done(r1)); rec.by = 'modify'; }
		let now = await readVia(act.id);
		if (!now || Math.abs(now.hole - hole) > 0.5 || Math.abs(now.dia - dia) > 0.5) {
			const o = await attempt('get/via/' + act.id, () => eda.pcb_PrimitiveVia.get(act.id));
			if (o) {
				const ok2 = await attempt('setState/via/' + act.id, async () => { setOn(o, { HoleDiameter: hole, Diameter: dia }); await done(o); return true; });
				if (ok2) rec.by = 'setState';
			}
			now = await readVia(act.id);
		}
		rec.verified = now ? { hole: now.hole, dia: now.dia } : null;
		rec.applied = !!now && Math.abs(now.hole - hole) <= 0.5 && Math.abs(now.dia - dia) <= 0.5;
	}

	out.results.push(rec);
	await sleep(120);
}

await attempt('save', () => eda.pcb_Document.save());
await sleep(600);

// ---------- 回读全部几何（供二次复核） ----------
const readState = (o, keys) => {
	const r = {};
	for (const k of keys) {
		try { r[k] = o['getState_' + k] ? o['getState_' + k]() : undefined; } catch (e) { r[k] = null; }
	}
	return r;
};
const lines = await attempt('getAllLines', () => eda.pcb_PrimitiveLine.getAll());
if (Array.isArray(lines)) out.reread.lines = lines.map(l => readState(l, ['PrimitiveId', 'Net', 'Layer', 'StartX', 'StartY', 'EndX', 'EndY', 'LineWidth']));
const vias = await attempt('getAllVias', () => eda.pcb_PrimitiveVia.getAll());
if (Array.isArray(vias)) out.reread.vias = vias.map(v => readState(v, ['PrimitiveId', 'Net', 'X', 'Y', 'HoleDiameter', 'Diameter']));

out.appliedCount = out.results.filter(r => r.applied).length;
out.failedCount = out.results.filter(r => !r.applied).length;
step('done', out.appliedCount + '/' + out.results.length);

const text = JSON.stringify(out);
return text.length > 11000 ? text.slice(0, 11000) : text;
