/**
 * 闭环脚本 v2（在编辑器内执行）
 * 1) 清理诊断遗留的测试工程
 * 2) 多写法兜底创建工程（哪种成用哪种）
 * 3) 建原理图 / PCB / 板子，打开 PCB
 * 4) 画一块"故意有缺陷"的板子
 * 5) 读回真实几何，返回结构化数据
 * 单位：mil（1mm = 39.3700787mil）
 */
const out = {
	version: 2,
	steps: [],
	errors: [],
	cleaned: [],
	createdBy: null,
	project: null,
	docs: {},
	counts: { lines: 0, vias: 0, pads: 0 },
	geometry: { lines: [], vias: [], pads: [] },
	stackup: null,
	builtinDfm: null,
	globals: {}
};

const step = (n, d) => out.steps.push(d === undefined ? n : n + ' :: ' + d);
async function safe(tag, fn) {
	try { return await fn(); } catch (e) { out.errors.push(tag + ' -> ' + ((e && e.message) || e)); return undefined; }
}

const MM = 39.3700787;
const mm = v => Math.round(v * MM * 1000) / 1000;

// ---------- 0. 清理诊断遗留 ----------
const JUNK = ['054e2ac8dc494fcd8a3ff7f835a11c84', '37079fea85944d84bbad076bcef1a143',
	'6784bcd535174d0b9ee3aa1403470b14', '61112c3041544d73b8f1e252c97c736e',
	'1f2ed083710743feb8c09acaf5a60f59', 'bb3a14821829456db94fb642640fd49f'];
for (const u of JUNK) {
	const r = await safe('deleteProject', () => eda.dmt_Project.deleteProject(u));
	out.cleaned.push({ uuid: u, r: String(r) });
}

out.globals = {
	fileFormatKeys: (typeof EDMT_ProjectFileFormat === 'object' && EDMT_ProjectFileFormat)
		? Object.keys(EDMT_ProjectFileFormat) : String(typeof EDMT_ProjectFileFormat)
};

// ---------- 1. 建工程（多种写法兜底） ----------
const ts = Date.now();
const friendly = 'BoardGuard Demo ' + new Date().toISOString().slice(0, 19).replace(/[:T]/g, '-');
const projectName = 'BoardGuard_Demo_' + ts;

let projectUuid;
const variants = [
	['双参数', [friendly, projectName]],
	['仅名称', [friendly]],
	['双参数+描述', [friendly, projectName, undefined, undefined, 'BoardGuard DFM 预检演示工程（可删除）']],
	['全占位', [friendly, projectName, undefined, undefined, undefined, undefined, undefined]]
];
for (const [label, args] of variants) {
	const u = await safe('createProject/' + label, () => eda.dmt_Project.createProject.apply(eda.dmt_Project, args));
	if (u) { projectUuid = u; out.createdBy = label; break; }
}
if (!projectUuid) return JSON.stringify(out);
out.project = { uuid: projectUuid, name: projectName };
step('createProject', projectUuid + ' via ' + out.createdBy);

// 关键：createProject 只创建不打开，必须先 openProject 才能建文档
const openedProject = await safe('openProject', () => eda.dmt_Project.openProject(projectUuid));
step('openProject', String(openedProject));
await safe('waitForReady#1', () => eda.dmt_Project.waitForReady(projectUuid, 30000));

const cur = await safe('getCurrentProjectInfo', () => eda.dmt_Project.getCurrentProjectInfo());
if (cur && cur.uuid) out.currentProject = { uuid: cur.uuid, name: cur.name };

// ---------- 2. 建文档 ----------
const boardName = 'DemoBoard';
const readyState = await safe('getReadyState', () => eda.dmt_Project.getReadyState());
out.readyState = String(readyState);

let schUuid = await safe('createSchematic', () => eda.dmt_Schematic.createSchematic(boardName));
if (!schUuid) {
	await new Promise(r => eda.sys_Timer.setTimeoutTimer('bg-wait-' + Math.random(), 1500, r));
	schUuid = await safe('createSchematic#retry', () => eda.dmt_Schematic.createSchematic(boardName));
}
let pcbUuid = await safe('createPcb', () => eda.dmt_Pcb.createPcb(boardName));
if (!pcbUuid) {
	await new Promise(r => eda.sys_Timer.setTimeoutTimer('bg-wait2-' + Math.random(), 1500, r));
	pcbUuid = await safe('createPcb#retry', () => eda.dmt_Pcb.createPcb(boardName));
}
step('createSchematic', String(schUuid));
step('createPcb', String(pcbUuid));

if (schUuid && pcbUuid) {
	await safe('createBoard', () => eda.dmt_Board.createBoard(schUuid, pcbUuid));
	await safe('waitForReady#2', () => eda.dmt_Project.waitForReady(projectUuid, 25000));
}

// ---------- 3. 打开 PCB ----------
if (pcbUuid) {
	const opened = await safe('openDocument', () => eda.dmt_EditorControl.openDocument(pcbUuid));
	out.docs.pcbOpened = String(opened);
	const ready = await safe('waitForDocumentReady', () => eda.dmt_EditorControl.waitForDocumentReady(pcbUuid, 30000));
	out.docs.pcbReady = String(ready);
}

// ---------- 4. 画"有病"的板子 ----------
const L_TOP = 1, L_BOTTOM = 2;

async function addLine(net, layer, x1, y1, x2, y2, w) {
	let r = await safe('line@' + x1, () => eda.pcb_PrimitiveLine.create(net, layer, x1, y1, x2, y2, w));
	if (!r) r = await safe('line(GND)', () => eda.pcb_PrimitiveLine.create('GND', layer, x1, y1, x2, y2, w));
	if (r) out.counts.lines++;
	return !!r;
}
async function addVia(net, x, y, hole, dia) {
	let r = await safe('via@' + x, () => eda.pcb_PrimitiveVia.create(net, x, y, hole, dia));
	if (!r) r = await safe('via(GND)', () => eda.pcb_PrimitiveVia.create('GND', x, y, hole, dia));
	if (r) out.counts.vias++;
	return !!r;
}

// 正常走线 0.25mm
await addLine('GND', L_TOP, mm(10), mm(10), mm(30), mm(10), mm(0.25));
// 缺陷1：0.1mm 细线
await addLine('N1', L_TOP, mm(10), mm(15), mm(30), mm(15), mm(0.1));
// 缺陷2：两条 0.1mm 线中心距 0.08mm（边到边实际重叠）
await addLine('N2', L_TOP, mm(10), mm(20), mm(30), mm(20), mm(0.1));
await addLine('N3', L_TOP, mm(10), mm(20.08), mm(30), mm(20.08), mm(0.1));
// 正常间距对照 0.5mm
await addLine('N4', L_BOTTOM, mm(10), mm(25), mm(30), mm(25), mm(0.25));

// 缺陷3：孔 0.15mm / 外径 0.2mm，单边环宽 0.025mm
await addVia('GND', mm(35), mm(10), mm(0.15), mm(0.2));
// 正常过孔 0.3/0.6
await addVia('GND', mm(35), mm(15), mm(0.3), mm(0.6));
// 缺陷4：孔 0.3 / 外径 0.31，环宽 0.005mm
await addVia('N1', mm(35), mm(20), mm(0.3), mm(0.31));

await safe('save', () => eda.pcb_Document.save());

// ---------- 5. 读回 ----------
const lines = await safe('getAllLines', () => eda.pcb_PrimitiveLine.getAll());
if (Array.isArray(lines)) {
	out.geometry.lines = lines.map(l => {
		const g = n => { try { const f = l['getState_' + n]; return typeof f === 'function' ? f.call(l) : undefined; } catch (e) { return undefined; } };
		return { id: g('PrimitiveId'), net: g('Net'), layer: g('Layer'), x1: g('StartX'), y1: g('StartY'), x2: g('EndX'), y2: g('EndY'), w: g('LineWidth') };
	});
	step('readLines', out.geometry.lines.length);
}

const vias = await safe('getAllVias', () => eda.pcb_PrimitiveVia.getAll());
if (Array.isArray(vias)) {
	out.geometry.vias = vias.map((v, i) => {
		const g = n => { try { const f = v['getState_' + n]; return typeof f === 'function' ? f.call(v) : undefined; } catch (e) { return undefined; } };
		return { i, net: g('Net'), x: g('X'), y: g('Y'), hole: g('HoleDiameter'), dia: g('Diameter') };
	});
	step('readVias', out.geometry.vias.length);
}

const pads = await safe('getAllPads', () => eda.pcb_PrimitivePad.getAll());
if (Array.isArray(pads)) step('readPads', pads.length);

// ---------- 6. 叠层 / 内置 DFM ----------
out.stackup = await safe('getStackup', async () => {
	const s = await eda.pcb_Layer.getStackup();
	if (!s) return null;
	return {
		totalThickness: s.totalThickness, unit: s.unit, layerCount: (s.layers || []).length,
		layers: (s.layers || []).map(x => ({ name: x.layerName, kind: x.kind, thickness: x.thickness }))
	};
});

out.builtinDfm = await safe('getDfmAvailability', () => eda.pcb_Dfm.getDfmAvailability());

const text = JSON.stringify(out);
return text.length > 11000 ? text.slice(0, 11000) : text;
