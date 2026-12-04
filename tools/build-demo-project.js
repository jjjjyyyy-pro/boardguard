/**
 * 演示用：新建独立工程，建一块"故意有缺陷"的板，并回读几何。
 * 与 build-and-read 的区别：每次都建新工程，可重复演示，不污染已有工程。
 */
const out = { version: 2, steps: [], errors: [], geometry: { lines: [], vias: [] } };
const step = (n, d) => out.steps.push(d === undefined ? n : n + ' :: ' + d);
const err = (t, e) => out.errors.push(t + ' -> ' + ((e && e.message) || e));
async function safe(t, fn) { try { return await fn(); } catch (e) { err(t, e); return undefined; } }
const sleep = ms => new Promise(r => eda.sys_Timer.setTimeoutTimer('w' + Math.random(), ms, r));
const MIL = 39.3700787;
const mm = v => Math.round(v * MIL * 1000) / 1000;

// 1. 建工程
const friendly = 'BoardGuard 演示 ' + new Date().toISOString().slice(11, 19).replace(/:/g, '');
const internal = 'BoardGuard_Demo_' + Date.now();
let projectUuid;
for (const args of [[friendly, internal], [friendly]]) {
	const u = await safe('createProject', () => eda.dmt_Project.createProject.apply(eda.dmt_Project, args));
	if (u) { projectUuid = u; break; }
}
if (!projectUuid) { step('createProject', 'FAILED'); return JSON.stringify(out); }
out.project = { uuid: projectUuid, name: friendly };
step('createProject', projectUuid);

await safe('openProject', () => eda.dmt_Project.openProject(projectUuid));
await safe('waitForReady', () => eda.dmt_Project.waitForReady(projectUuid, 30000));
await sleep(1200);

// 2. 建文档（返回 undefined 是已知行为，UUID 从工程树取）
await safe('createSchematic', () => eda.dmt_Schematic.createSchematic('DemoBoard'));
await safe('createPcb', () => eda.dmt_Pcb.createPcb('DemoBoard'));
await safe('waitForReady2', () => eda.dmt_Project.waitForReady(projectUuid, 20000));
await sleep(1500);

const pcbs = await safe('getAllPcbsInfo', () => eda.dmt_Pcb.getAllPcbsInfo());
if (!Array.isArray(pcbs) || !pcbs.length) { step('pcb', 'NONE'); return JSON.stringify(out); }
const pcb = pcbs[pcbs.length - 1];
out.pcb = { uuid: pcb.uuid, name: pcb.name };
step('pcb', pcb.uuid);

await safe('openDocument', () => eda.dmt_EditorControl.openDocument(pcb.uuid));
await sleep(2500);

// 3. 画缺陷板（TOP=1 / BOTTOM=2；net 传空串，空 PCB 没有网络）
const addLine = (layer, x1, y1, x2, y2, w) =>
	safe('line', async () => {
		const o = await eda.pcb_PrimitiveLine.create('', layer, x1, y1, x2, y2, w);
		if (o && o.done) await o.done();
		return o;
	});
const addVia = (x, y, hole, dia) =>
	safe('via', async () => {
		const o = await eda.pcb_PrimitiveVia.create('', x, y, hole, dia);
		if (o && o.done) await o.done();
		return o;
	});

await addLine(1, mm(10), mm(10), mm(30), mm(10), mm(0.25));   // 正常对照
await addLine(1, mm(10), mm(15), mm(30), mm(15), mm(0.1));    // 缺陷：细线
await addLine(1, mm(10), mm(20), mm(30), mm(20), mm(0.1));    // 缺陷：细线对 A
await addLine(1, mm(10), mm(20.18), mm(30), mm(20.18), mm(0.1)); // 缺陷：与 A 间距 0.08mm
await addLine(1, mm(10), mm(25), mm(30), mm(25), mm(0.25));   // 正常对照
await addLine(2, mm(10), mm(30), mm(30), mm(30), mm(0.25));   // 底层

await addVia(mm(35), mm(10), mm(0.15), mm(0.2));   // 缺陷：孔径过小 + 环宽 0.025
await addVia(mm(35), mm(15), mm(0.3), mm(0.6));    // 正常
await addVia(mm(35), mm(20), mm(0.3), mm(0.31));   // 缺陷：环宽 0.005

await safe('save', () => eda.pcb_Document.save());
await sleep(600);

// 4. 回读
const rd = (o, keys) => { const r = {}; for (const k of keys) { try { r[k] = o['getState_' + k] ? o['getState_' + k]() : undefined; } catch (e) { r[k] = null; } } return r; };
const lines = await safe('getAllLines', () => eda.pcb_PrimitiveLine.getAll());
if (Array.isArray(lines)) out.geometry.lines = lines.map(l => rd(l, ['PrimitiveId', 'Net', 'Layer', 'StartX', 'StartY', 'EndX', 'EndY', 'LineWidth']));
const vias = await safe('getAllVias', () => eda.pcb_PrimitiveVia.getAll());
if (Array.isArray(vias)) out.geometry.vias = vias.map(v => rd(v, ['PrimitiveId', 'Net', 'X', 'Y', 'HoleDiameter', 'Diameter']));

const stack = await safe('getStackup', async () => {
	const s = await eda.pcb_Layer.getStackup();
	return s ? { total: s.totalThickness, unit: s.unit, layerCount: (s.layers || []).length } : null;
});
out.stackup = stack || null;

step('readLines', out.geometry.lines.length);
step('readVias', out.geometry.vias.length);
return JSON.stringify(out);
