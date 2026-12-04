#!/usr/bin/env node
/**
 * 多模型交叉验证：同一份 DFM 结论，让多个厂商的模型各自独立判断「不改直接下单会怎样」，
 * 再和规则表的判定比对，看模型之间、模型与规则之间的一致性。
 *
 * 为什么这么设计：
 *   我们不问模型"怎么改"（那是生成任务，各有各的说法），而是问一个**有标准答案的判断**，
 *   这样才能量化"多模型是否一致"，而不是拿几段不同的文字说"大家都不错"。
 *
 * 用法：node src/multimodel.js out/demo.explain.json
 * 配置：bin/config.json 里的 models 数组；不配则用 DeepSeek 的 chat / reasoner 两档
 */
const fs = require('fs');
const path = require('path');

const root = path.join(__dirname, '..');
const inputPath = process.argv[2] || path.join(root, 'out', 'demo.explain.json');
const data = JSON.parse(fs.readFileSync(inputPath, 'utf8'));

function loadConfig() {
	try { return JSON.parse(fs.readFileSync(path.join(root, 'bin', 'config.json'), 'utf8')); } catch { return {}; }
}
const cfg = loadConfig();

const PROVIDERS = (cfg.models && cfg.models.length) ? cfg.models.filter(m => m.enabled !== false) : [
	{ name: 'deepseek-chat', vendor: 'DeepSeek', baseUrl: 'https://api.deepseek.com', model: 'deepseek-chat', apiKey: cfg.deepseekApiKey },
	{ name: 'deepseek-reasoner', vendor: 'DeepSeek', baseUrl: 'https://api.deepseek.com', model: 'deepseek-reasoner', apiKey: cfg.deepseekApiKey }
].filter(p => p.apiKey);

// 规则表判定 → 期望答案
const EXPECT = { blocked: 'A', extra: 'B', confirm: 'C', none: 'D' };
const LABEL = {
	A: '必须改：不改做不出来，或做出来是坏板',
	B: '要加价：能做，但必须换更贵的工艺档',
	C: '需确认：工程会代改或要你确认后才能做',
	D: '无影响：按常规工艺正常生产'
};

const issues = (data.issues || []).map((i, n) => ({
	no: n + 1,
	rule: i.rule,
	nickname: i.nickname,
	fact: i.message,
	expected: EXPECT[i.cost.level] || 'C',
	level: i.cost.level
}));

const SYS = [
	'你是 PCB 厂 CAM 工程师。用户会给你一条 DFM 检查结果。',
	'请判断：如果客户坚持不改，直接拿这块板下单，工厂端的结论是哪一个？',
	'只输出一个字母，不要任何其他字符：',
	'A = 必须改：不改就做不出来，或者做出来是坏板',
	'B = 要加价：能做，但必须换到更贵的工艺档（如更细线、激光钻孔）',
	'C = 需确认：能做，工程会代改，或在生产前要求客户确认',
	'D = 无影响：按常规工艺正常生产'
].join('\n');

async function askOne(provider, issue) {
	const body = {
		model: provider.model,
		temperature: 0,
		max_tokens: 2500,
		messages: [
			{ role: 'system', content: SYS },
			{ role: 'user', content: `规则：${issue.nickname}\n实测：${issue.fact}` }
		]
	};
	const res = await fetch(provider.baseUrl.replace(/\/$/, '') + '/chat/completions', {
		method: 'POST',
		headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + provider.apiKey },
		body: JSON.stringify(body),
		signal: AbortSignal.timeout(60000)
	});
	if (!res.ok) throw new Error(`${provider.name} HTTP ${res.status} ${(await res.text()).slice(0, 120)}`);
	const j = await res.json();
	const txt = (j.choices?.[0]?.message?.content || '').trim().toUpperCase();
	const m = txt.match(/[ABCD]/);
	return m ? m[0] : '?';
}

(async () => {
	if (!PROVIDERS.length) {
		console.error('没有可用的模型配置（bin/config.json 的 models 或 deepseekApiKey）');
		process.exit(1);
	}

	const matrix = {};           // provider -> [answers]
	const usage = {};

	for (const p of PROVIDERS) {
		matrix[p.name] = [];
		process.stdout.write(`[${p.name}] `);
		for (const it of issues) {
			try {
				await new Promise(r => setTimeout(r, 400));
				const a = await askOne(p, it);
				matrix[p.name].push(a);
				process.stdout.write(a);
			} catch (e) {
				matrix[p.name].push('E');
				process.stdout.write('E');
				usage[p.name] = (usage[p.name] || '') + ' ' + e.message.slice(0, 80);
				console.error('\n  [' + p.name + '] ' + e.message.slice(0, 80));
			}
		}
		console.log('');
	}

	// 统计
	const names = Object.keys(matrix);
	const rows = issues.map((it, i) => {
		const answers = names.map(n => matrix[n][i]);
		const agreeWithRule = answers.filter(a => a === it.expected).length;
		const distinct = new Set(answers.filter(a => /[ABCD]/.test(a)));
		return {
			...it,
			idx: i,
			answers,
			agreeWithRule,
			unanimous: distinct.size <= 1
		};
	});

	const perModel = names.map(n => {
		const hit = rows.filter(r => matrix[n][r.idx] === r.expected).length;
		return { model: n, agreement: hit, total: rows.length };
	});

	const unanimousCount = rows.filter(r => r.unanimous).length;
	const agreeAll = rows.filter(r => r.agreeWithRule === names.length).length;

	/* ---------- 输出 ---------- */
	const esc = s => String(s).replace(/[&<>]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[c]));
	const head = names.map(n => `<th>${esc(n)}</th>`).join('');

	const html = `<!DOCTYPE html>
<html lang="zh-CN"><head><meta charset="utf-8"><title>BoardGuard 多模型交叉验证</title>
<style>
body{font-family:-apple-system,"Segoe UI","Microsoft YaHei",sans-serif;background:#f6f7f9;color:#1f2328;margin:0;padding:32px}
.wrap{max-width:960px;margin:0 auto}
h1{font-size:22px;margin:0 0 6px}
.sub{color:#656d76;font-size:13px;margin-bottom:22px}
.cards{display:flex;gap:12px;margin-bottom:22px}
.card{flex:1;background:#fff;border:1px solid #e5e7eb;border-radius:10px;padding:16px}
.card .n{font-size:24px;font-weight:600}
.card .l{font-size:12px;color:#656d76;margin-top:2px}
table{width:100%;border-collapse:collapse;background:#fff;border:1px solid #e5e7eb;border-radius:10px;overflow:hidden;font-size:13px}
th,td{padding:9px 10px;text-align:left;border-bottom:1px solid #eef0f3;vertical-align:top}
th{background:#fafbfc;font-weight:600;font-size:12px;color:#57606a}
td.mono{font-family:ui-monospace,Consolas,monospace;font-size:12px;color:#656d76}
.ok{color:#1a7f37;font-weight:600}
.bad{color:#d93025;font-weight:600}
.legend{margin-top:14px;font-size:12px;color:#656d76;line-height:1.7}
</style></head><body><div class="wrap">
<h1>多模型交叉验证</h1>
<div class="sub">同一份 DFM 结论，交给 ${names.length} 个模型独立判断「不改直接下单工厂会怎么处理」，再与规则表比对 ｜ ${new Date().toISOString().replace('T', ' ').slice(0, 19)}</div>

<div class="cards">
  <div class="card"><div class="n">${issues.length}</div><div class="l">参与验证的问题</div></div>
  <div class="card"><div class="n">${names.length}</div><div class="l">模型数</div></div>
  <div class="card"><div class="n">${unanimousCount}</div><div class="l">模型之间判断一致的条目</div></div>
  <div class="card"><div class="n">${agreeAll}</div><div class="l">全部模型都与规则表一致的条目</div></div>
</div>

<table>
<tr><th>#</th><th>规则 / 实测</th><th>规则判定</th>${head}<th>一致</th></tr>
${rows.map(r => `<tr>
  <td>${r.no}</td>
  <td><b>${esc(r.nickname)}</b><div class="mono">${esc(r.fact)}</div></td>
  <td class="mono">${r.expected} · ${esc(LABEL[r.expected])}</td>
  ${r.answers.map(a => `<td class="${a === r.expected ? 'ok' : 'bad'}">${esc(a)}</td>`).join('')}
  <td>${r.agreeWithRule}/${names.length}</td>
</tr>`).join('')}
</table>

<div class="legend">
<b>A</b> 工厂拒单 ｜ <b>B</b> 强制加价 ｜ <b>C</b> 工程代改/需确认 ｜ <b>D</b> 无影响<br>
「规则判定」列来自规则表（可复现、可审计）；模型列是各模型的独立判断。<br>
各模型与规则一致率：${perModel.map(p => `${esc(p.model)} ${p.agreement}/${p.total}`).join(' ｜ ')}
${Object.keys(usage).length ? '<br><span class="bad">调用异常：' + esc(JSON.stringify(usage)) + '</span>' : ''}
</div>
</div></body></html>`;

	const outPath = path.join(root, 'out', 'multimodel.html');
	fs.writeFileSync(outPath, html);
	fs.writeFileSync(path.join(root, 'out', 'multimodel.json'), JSON.stringify({ generatedAt: new Date().toISOString(), models: names, rows, perModel }, null, 2));

	console.log('');
	console.log(JSON.stringify({
		ok: true,
		models: names,
		issues: issues.length,
		unanimous: unanimousCount,
		agreeWithRulesAll: agreeAll,
		perModel,
		html: 'out/multimodel.html'
	}, null, 2));
})();
