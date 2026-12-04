// 诊断：为什么 createProject 失败
const out = { env: {}, globals: {}, existing: null, variants: [], cleanup: [] };

async function safe(tag, fn) {
	try { return await fn(); } catch (e) { return { __error: tag + ' -> ' + ((e && e.message) || e) }; }
}

out.env = await safe('env', async () => ({
	isClient: eda.sys_Environment.isClient(),
	isWeb: eda.sys_Environment.isWeb(),
	isProPrivateEdition: eda.sys_Environment.isProPrivateEdition(),
	isJLCEDAProEdition: eda.sys_Environment.isJLCEDAProEdition(),
	isEasyEDAProEdition: eda.sys_Environment.isEasyEDAProEdition(),
	isOnlineMode: eda.sys_Environment.isOnlineMode(),
	isHalfOfflineMode: eda.sys_Environment.isHalfOfflineMode(),
	isOfflineMode: eda.sys_Environment.isOfflineMode(),
	version: eda.sys_Environment.getEditorCurrentVersion()
}));

out.user = await safe('getUserInfo', () => eda.sys_Environment.getUserInfo());
if (out.user && out.user.data) out.user = out.user.data;

out.globals = {
	EDMT_ProjectFileFormat: typeof EDMT_ProjectFileFormat,
	EDMT_ProjectCollaborationMode: typeof EDMT_ProjectCollaborationMode,
	EPCB_LayerId: typeof EPCB_LayerId,
	EPCB_PrimitiveViaType: typeof EPCB_PrimitiveViaType
};

out.existing = await safe('getAllProjectsUuid', () => eda.dmt_Project.getAllProjectsUuid());

const tried = [];
async function tryVariant(label, args) {
	let res;
	try {
		res = await eda.dmt_Project.createProject.apply(eda.dmt_Project, args);
		tried.push({ label, ok: !!res, uuid: res || null });
		if (res) out.cleanup.push(res);
	} catch (e) {
		tried.push({ label, ok: false, err: (e && e.message) || String(e) });
	}
}

const ts = Date.now();
await tryVariant('A 只传名称', ['BG测试' + ts]);
await tryVariant('B 名称+英文名', ['BG测试' + ts + 'b', 'bgtest' + ts + 'b']);
await tryVariant('C 名称+英文名+描述', ['BG测试' + ts + 'c', 'bgtest' + ts + 'c', undefined, undefined, '诊断用']);
await tryVariant('D 显式 fileFormat 字符串', ['BG测试' + ts + 'd', 'bgtest' + ts + 'd', undefined, undefined, '诊断用', undefined, 'eprj3']);
await tryVariant('E 全 undefined 占位', ['BG测试' + ts + 'e', undefined, undefined, undefined, undefined, undefined, undefined]);

out.variants = tried;
return JSON.stringify(out).slice(0, 11000);
