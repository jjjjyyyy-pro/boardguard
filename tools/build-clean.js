/**
 * 建一块"全部达标"的板子（用于验收：正常板 0 误报）
 * 与 step7 的区别：
 *   1. 新建独立工程，不污染已有 demo
 *   2. 所有几何都按要求给足余量（线 0.25 / 间距 0.5 / 孔 0.3 / 盘 0.6）
 *   3. 尝试用板框层（layer 11）画闭合矩形，验证能否补上板框
 */
const out = { version: 1, steps: [], errors: [], geometry: { lines: [], vias: [] } };
const step = (n, d) => out.steps.push(d === undefined ? n : n + ' :: ' + d);
const err = (t, e) => out.errors.push(t + ' -> ' + ((e && e.message) || e));
async function safe(tag, fn) { try { return await fn(); } catch (e) { err(tag, e); return undefined; } }
const sleep = ms => new Promise(r => eda.sys_Timer.setTimeoutTimer('w' + Math.random(), ms, r));
const MIL = 39.3700787;
const mm = v => Math.round(v * MIL * 1000) / 1000;

// ---------- 1. 建工程 ----------
const friendly = 'BoardGuard Clean ' + new Date().toISOString().slice(0, 19).replace(/[:T]/g, '-');
const internal = 'BoardGuard_Clean_' + Date.now();
let projectUuid;
for (const args of [[friendly, internal], [friendly]]) {
	const u = await safe('createProject', () => eda.dmt_Project.createProject.apply(eda.dmt_Project, args));
	if (u) { projectUuid = u; break; }
}
if (!projectUuid) { step('createProject', 'FAILED'); return JSON.stringify(out); }
step('createProject', projectUuid);

await safe('openProject', () => eda.dmt_Project.openProject(projectUuid));
await safe('waitForReady', () => eda.dmt_Project.waitForReady(projectUuid, 30000));
await sleep(1200);

// ---------- 2. 建文档（返回值不可靠，用工程树取 UUID） ----------
await safe('createSchematic', () => eda.dmt_Schematic.createSchematic('CleanBoard'));
await safe('createPcb', () => eda.dmt_Pcb.createPcb('CleanBoard'));
await safe('waitForReady2', () => eda.dmt_Project.waitForReady(projectUuid, 20000));
await sleep(1500);

const pcbs = await safe('getAllPcbsInfo', () => eda.dmt_Pcb.getAllPcbsInfo());
if (!Array.isArray(pcbs) || !pcbs.length) { step('pcb', 'NONE'); return JSON.stringify(out); }
const pcb = pcbs[pcbs.length - 1];
out.pcb = { uuid: pcb.uuid, name: pcb.name };
step('pcb', pcb.uuid);

await safe('openDocument', () => eda.dmt_EditorControl.openDocument(pcb.uuid));
await sleep(2500);
const cur = await safe('getCurrentPcbInfo', () => eda.dmt_Pcb.getCurrentPcbInfo());
out.activePcb = cur ? cur.uuid : null;

// ---------- 3. 板框：用 layer 11 画闭合矩形（试验性） ----------
const OL = 11;
const RECT = [[10, 10], [40, 10], [40, 40], [10, 40]];
let outlineOk = 0;
for (let i = 0; i < 4; i++) {
	const [x1, y1] = RECT[i], [x2, y2] = RECT[(i + 1) % 4];
	const r = await safe('outline#' + i, () => eda.pcb_PrimitiveLine.create('', OL, mm(x1), mm(y1), mm(x2), mm(y2), mm(0.1)));
	if (r) { if (r.done) await safe('outline.done', () => r.done()); outlineOk++; }
}
step('outlineSegments', outlineOk + '/4');

// ---------- 4. 全部达标的走线与过孔 ----------
// 线 0.25mm，间距留 0.5mm（远超 0.127 下限）
const ys = [15, 17, 19, 21, 23];
for (const y of ys) {
	const r = await safe('line@' + y, () => eda.pcb_PrimitiveLine.create('', 1, mm(15), mm(y), mm(35), mm(y), mm(0.25)));
	if (r && r.done) await safe('line.done', () => r.done());
}
// 底层一条
const rb = await safe('lineBottom', () => eda.pcb_PrimitiveLine.create('', 2, mm(15), mm(28), mm(35), mm(28), mm(0.25)));
if (rb && rb.done) await safe('lineBottom.done', () => rb.done());

// 过孔 0.3 / 0.6（环宽 0.15 ≥ 0.13），彼此间距 5mm
for (const [i, v] of [[18, 33], [24, 33], [30, 33]].entries()) {
	const r = await safe('via#' + v[0], () => eda.pcb_PrimitiveVia.create('', mm(v[0]), mm(v[1]), mm(0.3), mm(0.6)));
	if (r && r.done) await safe('via.done', () => r.done());
}

await safe('save', () => eda.pcb_Document.save());
await sleep(600);

// ---------- 5. 回读 ----------
const rd = (o, keys) => { const r = {}; for (const k of keys) { try { r[k] = o['getState_' + k] ? o['getState_' + k]() : undefined; } catch (e) { r[k] = null; } } return r; };
const lines = await safe('getAllLines', () => eda.pcb_PrimitiveLine.getAll());
if (Array.isArray(lines)) out.geometry.lines = lines.map(l => rd(l, ['PrimitiveId', 'Net', 'Layer', 'StartX', 'StartY', 'EndX', 'EndY', 'LineWidth']));
const vias = await safe('getAllVias', () => eda.pcb_PrimitiveVia.getAll());
if (Array.isArray(vias)) out.geometry.vias = vias.map(v => rd(v, ['PrimitiveId', 'Net', 'X', 'Y', 'HoleDiameter', 'Diameter']));

step('readLines', out.geometry.lines.length);
step('readVias', out.geometry.vias.length);
return JSON.stringify(out);
