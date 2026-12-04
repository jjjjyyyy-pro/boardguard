/**
 * 只读检查：读取当前工程里已有的 PCB 几何，不创建、不修改任何东西。
 * 用于检查用户自己的板子（而不是我们生成的演示板）。
 */
const out = { version: 1, steps: [], errors: [], geometry: { lines: [], vias: [], pads: [] } };
const step = (n, d) => out.steps.push(d === undefined ? n : n + ' :: ' + d);
const err = (t, e) => out.errors.push(t + ' -> ' + ((e && e.message) || e));
async function safe(t, fn) { try { return await fn(); } catch (e) { err(t, e); return undefined; } }
const sleep = ms => new Promise(r => eda.sys_Timer.setTimeoutTimer('w' + Math.random(), ms, r));

// 1. 当前工程
const cur = await safe('getCurrentProjectInfo', () => eda.dmt_Project.getCurrentProjectInfo());
out.project = cur ? { uuid: cur.uuid, name: cur.name } : null;

// 2. 工程里的 PCB 列表
const pcbs = await safe('getAllPcbsInfo', () => eda.dmt_Pcb.getAllPcbsInfo());
out.pcbs = Array.isArray(pcbs) ? pcbs.map(p => ({ uuid: p.uuid, name: p.name, parent: p.parentBoardName })) : [];
if (!out.pcbs.length) { step('pcb', 'NONE'); return JSON.stringify(out); }

// 3. 打开（只是打开文档，不改内容）
const target = out.pcbs[out.pcbs.length - 1];
await safe('openDocument', () => eda.dmt_EditorControl.openDocument(target.uuid));
await sleep(2500);
const active = await safe('getCurrentPcbInfo', () => eda.dmt_Pcb.getCurrentPcbInfo());
out.activePcb = active ? active.uuid : null;

// 4. 只读几何
const rd = (o, keys) => { const r = {}; for (const k of keys) { try { r[k] = o['getState_' + k] ? o['getState_' + k]() : undefined; } catch (e) { r[k] = null; } } return r; };

const lines = await safe('getAllLines', () => eda.pcb_PrimitiveLine.getAll());
if (Array.isArray(lines)) out.geometry.lines = lines.map(l => rd(l, ['PrimitiveId', 'Net', 'Layer', 'StartX', 'StartY', 'EndX', 'EndY', 'LineWidth']));

const vias = await safe('getAllVias', () => eda.pcb_PrimitiveVia.getAll());
if (Array.isArray(vias)) out.geometry.vias = vias.map(v => rd(v, ['PrimitiveId', 'Net', 'X', 'Y', 'HoleDiameter', 'Diameter']));

const pads = await safe('getAllPads', () => eda.pcb_PrimitivePad.getAll());
if (Array.isArray(pads)) out.geometry.pads = pads.map(p => rd(p, ['PrimitiveId', 'Net', 'Layer', 'X', 'Y', 'PadNumber']));

const stack = await safe('getStackup', async () => {
	const s = await eda.pcb_Layer.getStackup();
	return s ? { total: s.totalThickness, unit: s.unit, layerCount: (s.layers || []).length } : null;
});
out.stackup = stack || null;

step('lines', out.geometry.lines.length);
step('vias', out.geometry.vias.length);
step('pads', out.geometry.pads.length);

const text = JSON.stringify(out);
return text.length > 11000 ? text.slice(0, 11000) : text;
