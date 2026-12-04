// 探针：在编辑器内执行，摸清工程/PCB 数据结构，并确保有一个可用的示例工程
const out = { env: {}, existingProjects: null, currentProject: null, created: null, namespaces: {}, pcbSample: null, errors: [] };

async function safe(tag, fn) {
	try { return await fn(); } catch (e) { out.errors.push(tag + ': ' + (e && e.message)); return null; }
}

// 环境
out.env = {
	version: await safe('version', () => eda.sys_Environment.getEditorCurrentVersion()),
	isClient: await safe('isClient', () => eda.sys_Environment.isClient())
};

// 关键命名空间的可用方法名：靠这个确定真实调用签名
const NS = [
	'dmt_Project', 'dmt_Pcb', 'dmt_Board', 'dmt_Schematic', 'pcb_Document', 'pcb_Layer',
	'pcb_Primitive', 'pcb_PrimitiveLine', 'pcb_PrimitiveVia', 'pcb_PrimitivePad',
	'pcb_PrimitiveComponent', 'pcb_Net', 'pcb_Dfm', 'pcb_Drc', 'sys_FileSystem'
];
for (const ns of NS) {
	out.namespaces[ns] = await safe(ns, () => {
		const o = eda[ns];
		if (!o) return 'MISSING';
		const names = [];
		let cur = o;
		while (cur && cur !== Object.prototype) {
			Object.getOwnPropertyNames(cur).forEach(n => {
				if (n !== 'constructor' && typeof o[n] === 'function' && names.indexOf(n) < 0) names.push(n);
			});
			cur = Object.getPrototypeOf(cur);
		}
		return names;
	});
}

out.existingProjects = await safe('getAllProjectsUuid', () => eda.dmt_Project.getAllProjectsUuid());

out.currentProject = await safe('getCurrentProjectInfo', async () => {
	const p = await eda.dmt_Project.getCurrentProjectInfo();
	if (!p) return null;
	return { uuid: p.uuid, name: p.name, data: p.data };
});

if (!out.currentProject) {
	out.created = await safe('createProject', async () => {
		const uuid = await eda.dmt_Project.createProject('AI Demo', 'ai-demo');
		await eda.dmt_Project.openProject(uuid);
		const p = await eda.dmt_Project.getCurrentProjectInfo();
		return { uuid: p.uuid, name: p.name, data: p.data };
	});
} else {
	out.created = 'skipped: 已有打开的工程，未新建';
}

out.pcbSample = await safe('pcbSample', async () => {
	const info = await eda.pcb_Document.getCurrentDocumentInfo();
	const docUuid = info && (info.uuid || info.documentUuid);
	const lines = await eda.pcb_PrimitiveLine.getAll(docUuid);
	return {
		docUuid: docUuid || null,
		lineCount: Array.isArray(lines) ? lines.length : -1,
		firstLine: Array.isArray(lines) && lines[0] ? lines[0] : null
	};
});

return JSON.stringify(out).slice(0, 12000);
