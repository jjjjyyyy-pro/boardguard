/**
 * 第七轮：在已打开的 PCB 上真正画图并读回
 * 关键修正：文档创建接口不返回 UUID，但文档确实建出来了 —— 改用 getAllPcbsInfo 取 UUID
 * 不再新建工程，直接在现有 PCB1 上作业
 */
const out = { version: 4, steps: [], errors: [], probe: {}, geometry: { lines: [], vias: [] }, stackup: null, dfm: null };
const step = (n, d) => out.steps.push(d === undefined ? n : n + ' :: ' + d);
async function safe(tag, fn) {
	try { return await fn(); } catch (e) { out.errors.push(tag + ' -> ' + ((e && e.message) || e)); return undefined; }
}
const sleep = ms => new Promise(r => eda.sys_Timer.setTimeoutTimer('w' + Math.random(), ms, r));

const TOP = 1, BOTTOM = 2;
const mm = v => Math.round(v * 39.3700787 * 1000) / 1000;

// ---------- 1. 找 PCB 并打开 ----------
let pcbUuid = null;
const pcbs = await safe('getAllPcbsInfo', () => eda.dmt_Pcb.getAllPcbsInfo());
if (Array.isArray(pcbs) && pcbs.length) {
	pcbUuid = pcbs[pcbs.length - 1].uuid;
	out.pcb = { uuid: pcbUuid, name: pcbs[pcbs.length - 1].name, total: pcbs.length };
}
if (!pcbUuid) { return JSON.stringify(out); }

await safe('openDocument', () => eda.dmt_EditorControl.openDocument(pcbUuid));
await sleep(2500);
const curPcb = await safe('getCurrentPcbInfo', () => eda.dmt_Pcb.getCurrentPcbInfo());
out.activePcb = curPcb ? curPcb.uuid : null;

// ---------- 2. 探测 net 参数 ----------
const nets = await safe('getAllNetsName', () => eda.pcb_Net.getAllNetsName());
out.existingNets = Array.isArray(nets) ? nets.slice(0, 20) : String(nets);

let NET = '';
for (const cand of ['', 'GND']) {
	const r = await safe('probeNet/' + (cand || '<empty>'), () => eda.pcb_PrimitiveLine.create(cand, TOP, 50, 50, 100, 50, 10));
	if (r) {
		NET = cand;
		out.probe.net = cand === '' ? '<empty>' : cand;
		try { r.done && await r.done(); } catch (e) { /* ignore */ }
		break;
	}
}
if (!out.probe.net) { return JSON.stringify(out); }

// ---------- 3. 画板（含 5 处刻意缺陷） ----------
const addLine = (layer, x1, y1, x2, y2, w, tag) =>
	safe('line:' + tag, async () => {
		const o = await eda.pcb_PrimitiveLine.create(NET, layer, x1, y1, x2, y2, w);
		if (o && o.done) await o.done();
		return o;
	});

const addVia = (x, y, hole, dia, tag) =>
	safe('via:' + tag, async () => {
		const o = await eda.pcb_PrimitiveVia.create(NET, x, y, hole, dia);
		if (o && o.done) await o.done();
		return o;
	});

// 正常线 0.25mm
out.r1 = !!(await addLine(TOP, mm(10), mm(10), mm(30), mm(10), mm(0.25), 'normal'));
// 缺陷1：0.1mm 细线（低于嘉立创 0.127mm 下限）
out.r2 = !!(await addLine(TOP, mm(10), mm(15), mm(30), mm(15), mm(0.1), 'thin'));
// 缺陷2：两条 0.1mm 线，边到边间距 0.08mm（低于 0.15mm）
out.r3 = !!(await addLine(TOP, mm(10), mm(20), mm(30), mm(20), mm(0.1), 'pairA'));
out.r4 = !!(await addLine(TOP, mm(10), mm(20.08), mm(30), mm(20.08), mm(0.1), 'pairB'));
// 正常对照 0.25mm
out.r5 = !!(await addLine(TOP, mm(10), mm(25), mm(30), mm(25), mm(0.25), 'normal2'));
// 底层一条
out.r6 = !!(await addLine(BOTTOM, mm(10), mm(30), mm(30), mm(30), mm(0.25), 'bottom'));

// 缺陷3：孔 0.15 / 外径 0.2 → 单边环宽 0.025mm
out.v1 = !!(await addVia(mm(35), mm(10), mm(0.15), mm(0.2), 'tiny'));
// 正常过孔 0.3 / 0.6
out.v2 = !!(await addVia(mm(35), mm(15), mm(0.3), mm(0.6), 'normal'));
// 缺陷4：孔 0.3 / 外径 0.31 → 环宽 0.005mm
out.v3 = !!(await addVia(mm(35), mm(20), mm(0.3), mm(0.31), 'thinRing'));

await safe('save', () => eda.pcb_Document.save());
await sleep(500);

// ---------- 4. 读回真实几何 ----------
const readState = (o, keys) => {
	const r = {};
	for (const k of keys) {
		try {
			const f = o['getState_' + k];
			r[k] = typeof f === 'function' ? f.call(o) : undefined;
		} catch (e) { r[k] = 'ERR'; }
	}
	return r;
};

const lines = await safe('getAllLines', () => eda.pcb_PrimitiveLine.getAll());
if (Array.isArray(lines)) {
	out.geometry.lines = lines.map(l => readState(l, ['PrimitiveId', 'Net', 'Layer', 'StartX', 'StartY', 'EndX', 'EndY', 'LineWidth']));
	step('readLines', lines.length);
}

const vias = await safe('getAllVias', () => eda.pcb_PrimitiveVia.getAll());
if (Array.isArray(vias)) {
	out.geometry.vias = vias.map(v => readState(v, ['PrimitiveId', 'Net', 'X', 'Y', 'HoleDiameter', 'Diameter', 'ViaType']));
	step('readVias', vias.length);
}

const pads = await safe('getAllPads', () => eda.pcb_PrimitivePad.getAll());
step('readPads', Array.isArray(pads) ? pads.length : String(pads));

// ---------- 5. 叠层与内置 DFM ----------
out.stackup = await safe('getStackup', async () => {
	const s = await eda.pcb_Layer.getStackup();
	if (!s) return null;
	return { total: s.totalThickness, unit: s.unit, layerCount: (s.layers || []).length, layers: (s.layers || []).map(x => x.layerName + ':' + x.thickness) };
});

out.dfm = await safe('getDfmRules', async () => {
	const r = await eda.pcb_Dfm.getDfmRules();
	return { type: typeof r, size: Array.isArray(r) ? r.length : null, sample: Array.isArray(r) ? r[0] : String(r).slice(0, 200) };
});

out.layers = await safe('getAllLayers', async () => {
	const ls = await eda.pcb_Layer.getAllLayers();
	return Array.isArray(ls) ? ls.length : String(ls);
});

const text = JSON.stringify(out);
return text.length > 11000 ? text.slice(0, 11000) : text;
