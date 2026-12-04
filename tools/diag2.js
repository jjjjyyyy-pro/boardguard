/**
 * 第六轮诊断：只查"文档到底建出来了没有"
 * 不做任何画图，跑得很快（几秒）
 */
const out = { version: 3, steps: [], errors: [], lists: {}, probes: {} };
const step = (n, d) => out.steps.push(d === undefined ? n : n + ' :: ' + d);
async function safe(tag, fn) {
	try { return await fn(); } catch (e) { out.errors.push(tag + ' -> ' + ((e && e.message) || e)); return undefined; }
}
const sleep = ms => new Promise(r => eda.sys_Timer.setTimeoutTimer('w' + Math.random(), ms, r));

// 0. 当前工程
const cur = await safe('getCurrentProjectInfo', () => eda.dmt_Project.getCurrentProjectInfo());
out.probes.currentProject = cur ? JSON.parse(JSON.stringify(cur)) : null;

// 1. 磁盘上的工程路径
out.probes.projectPaths = await safe('getProjectsPaths', () => eda.sys_FileSystem.getProjectsPaths());

// 2. 现有文档清单（建之前）
const pcbsBefore = await safe('pcbsBefore', () => eda.dmt_Pcb.getAllPcbsInfo());
const boardsBefore = await safe('boardsBefore', () => eda.dmt_Board.getAllBoardsInfo());
out.lists.pcbsBefore = Array.isArray(pcbsBefore) ? pcbsBefore.map(x => x.name || x.pcbName || JSON.stringify(x).slice(0, 80)) : String(pcbsBefore);
out.lists.boardsBefore = Array.isArray(boardsBefore) ? boardsBefore.map(x => x.name || x.boardName || JSON.stringify(x).slice(0, 80)) : String(boardsBefore);
out.lists.pcbItemSample = Array.isArray(pcbsBefore) && pcbsBefore[0] ? JSON.parse(JSON.stringify(pcbsBefore[0])) : null;
out.lists.boardItemSample = Array.isArray(boardsBefore) && boardsBefore[0] ? JSON.parse(JSON.stringify(boardsBefore[0])) : null;

// 3. 试建文档
const nm = 'Diag' + Date.now().toString().slice(-6);
const schR = await safe('createSchematic', () => eda.dmt_Schematic.createSchematic(nm));
step('createSchematic', JSON.stringify(schR));
const pcbR = await safe('createPcb', () => eda.dmt_Pcb.createPcb(nm));
step('createPcb', JSON.stringify(pcbR));

await safe('waitForReady', () => eda.dmt_Project.waitForReady(cur && cur.uuid, 20000));
await sleep(1200);

// 4. 建后清单
const pcbsAfter = await safe('pcbsAfter', () => eda.dmt_Pcb.getAllPcbsInfo());
const boardsAfter = await safe('boardsAfter', () => eda.dmt_Board.getAllBoardsInfo());
out.lists.pcbsAfter = Array.isArray(pcbsAfter) ? pcbsAfter.map(x => ({ name: x.name, uuid: x.uuid, parent: x.parentBoardName })) : String(pcbsAfter);
out.lists.boardsAfter = Array.isArray(boardsAfter) ? boardsAfter.map(x => ({ name: x.name, uuid: x.uuid })) : String(boardsAfter);
out.lists.deltaPcb = (out.lists.pcbsAfter.length || 0) - (out.lists.pcbsBefore.length || 0);

// 5. 若 PCB 存在，直接打开它
const pcbItem = Array.isArray(pcbsAfter) ? pcbsAfter[pcbsAfter.length - 1] : null;
if (pcbItem && pcbItem.uuid) {
	await safe('openDocument', () => eda.dmt_EditorControl.openDocument(pcbItem.uuid));
	await sleep(1500);
	const cc = await safe('getCurrentPcbInfo', () => eda.dmt_Pcb.getCurrentPcbInfo());
	out.probes.currentPcb = cc ? JSON.parse(JSON.stringify(cc)) : null;
	// 画布是否活：取所有网络
	const nets = await safe('getAllNets', () => eda.pcb_Net.getAllNets());
	out.probes.nets = Array.isArray(nets) ? nets.slice(0, 10).map(n => n.name || String(n)) : String(nets);
	const lines = await safe('getAllLines', () => eda.pcb_PrimitiveLine.getAll());
	out.probes.lines = Array.isArray(lines) ? lines.length : String(lines);
}

const text = JSON.stringify(out);
return text.length > 11000 ? text.slice(0, 11000) : text;
