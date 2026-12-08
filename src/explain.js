#!/usr/bin/env node
/**
 * AI 解释层：把"冷冰冰的规则告警"翻译成"人话 + 具体怎么改 + 会不会加钱"。
 *
 * 输入：out/<case>.report.json（规则引擎输出）
 * 输出：out/<case>.explain.json  结构化解释
 *       out/<case>.explain.html  增强版报告（含成本影响与优先级）
 *
 * 用法：
 *   node src/explain.js out/from-eda.report.json
 *   DEEPSEEK_API_KEY=sk-xxx node src/explain.js out/from-eda.report.json
 *   node src/explain.js out/from-eda.report.json --no-ai    # 只用本地模板
 *
 * API key 读取顺序：环境变量 DEEPSEEK_API_KEY > bin/config.json 的 deepseekApiKey
 */
const fs = require('fs');
const path = require('path');

const root = path.join(__dirname, '..');
const reportPath = process.argv[2] || path.join(root, 'out', 'from-eda.report.json');
const noAi = process.argv.includes('--no-ai');

const report = JSON.parse(fs.readFileSync(reportPath, 'utf8'));
const base = path.basename(reportPath, '.report.json');

function readKey() {
	if (process.env.DEEPSEEK_API_KEY) return process.env.DEEPSEEK_API_KEY.trim();
	try {
		const cfg = JSON.parse(fs.readFileSync(path.join(root, 'bin', 'config.json'), 'utf8'));
		if (cfg.deepseekApiKey && !/^sk-?x+$/i.test(cfg.deepseekApiKey)) return cfg.deepseekApiKey.trim();
	} catch { /* ignore */ }
	return null;
}

/* ---------- 成本影响：规则 -> 打样代价 ---------- */
const COST = {
	TRACK_MIN_WIDTH: { level: 'blocked', text: '低于常规工艺下限，需升级到更细线工艺（加价）或直接做不出来' },
	CLEARANCE_MIN: { level: 'blocked', text: '短路风险，通常被工厂退回改板或直接报废' },
	VIA_MIN_DRILL: { level: 'extra', text: '需激光钻孔/更高阶工艺，单价明显上升' },
	VIA_MIN_ANNULAR_RING: { level: 'blocked', text: '破环开路，做出来就是坏板，返工重打' },
	EDGE_CLEARANCE: { level: 'blocked', text: '铣边切到铜，短路或露铜，需改板框重打' },
	SILK_ON_PAD: { level: 'confirm', text: '工程会裁掉压焊盘的丝印，不加价但会丢标识（可能装反）' },
	DRILL_TO_DRILL: { level: 'confirm', text: '孔壁过近易破孔，工厂可能要求拉大孔距后再下单' },
	OUTLINE_CLOSED: { level: 'blocked', text: 'CAM 直接拒单，无法进入生产' },
	OUTLINE_MISSING: { level: 'confirm', text: '没有成品尺寸无法排产，需先在板框层画闭合外形' },
	VIA_TO_TRACK: { level: 'blocked', text: '钻孔啃到走线，形成缺口或短路，需改板重打' },
	ACUTE_ANGLE: { level: 'confirm', text: '酸性夹角会残留铜，工厂可能要求整改后再排产' },
	PAD_TO_PAD: { level: 'confirm', text: '连锡风险，工厂会要求拉开间距或开阻焊桥，良率下降' },
	PAD_ANNULAR: { level: 'blocked', text: '钻孔偏移即破环，焊点强度不足，需改焊盘重做' }
};

/* ---------- 本地兜底解释（无 key 时也能出报告） ---------- */
function localExplain(issue) {
	const fix = {
		TRACK_MIN_WIDTH: `把该段线宽改到 ≥0.127mm；若走电流较大，建议直接给到 0.25mm 以上`,
		CLEARANCE_MIN: `把其中一条线整体平移，让边到边间距 ≥0.127mm；同网络可考虑合并成一条宽线`,
		VIA_MIN_DRILL: `孔径改到 ≥0.2mm；确实需要更小孔必须走高阶工艺（会加价）`,
		VIA_MIN_ANNULAR_RING: `焊盘外径至少给到「孔径 + 0.26mm」；或把孔径缩小`,
		EDGE_CLEARANCE: `把铜皮往板内移，或扩大板框，让出 ≥0.2mm 铣边余量`,
		SILK_ON_PAD: `把丝印文字/线移出焊盘范围，避免被工程裁掉`,
		DRILL_TO_DRILL: `拉开两个孔的中心距，或合并成一个更大的孔`,
		OUTLINE_CLOSED: `用板框层画一条闭合轮廓，并确认没有自相交`
	}[issue.rule] || issue.suggestion;

	return {
		rule: issue.rule,
		item: issue.item,
		plainWhy: issue.why,
		howToFix: fix,
		cost: COST[issue.rule] || { level: 'confirm', text: '需工程师确认' },
		priority: issue.severity === 'error' ? 1 : 2
	};
}

/* ---------- AI 解释 ---------- */
async function aiExplain(issues, key) {
	const sys = [
		'你是资深 PCB 工艺工程师（10 年 PCB 厂 CAM 经验），负责把 DFM 检查结果翻译给不懂工艺的硬件开发者。',
		'对每条问题只写三件事：',
		'1. plainWhy：不改就下单，板子会怎么坏（说现象和后果，不堆术语，不重复数值）',
		'2. howToFix：改哪个参数、改成多少，一句话能直接执行',
		'3. costText：**如果不改**直接下单，工厂端会怎么处理——拒单 / 强制加价换工艺 / 工程代改但仍能做 / 无影响。禁止写"改完不加钱"这类讲修改成本的句子，必须讲"不改的后果"。',
		'语言：简体中文，工程口语，每条控制在 55 字以内。不要复述规则名，不要写"建议检查"这类空话。',
		'只输出 JSON 数组，不要 markdown 代码块，不要任何解释文字。'
	].join('\n');

	const user = JSON.stringify({
		task: '为下面每个 DFM 问题输出等长 JSON 数组，元素结构 {"rule","item","plainWhy","howToFix","costText"}',
		issues: issues.map(i => ({
			rule: i.rule, item: i.item, nickname: i.nickname,
			severity: i.severity, message: i.message, location: i.location
		}))
	});

	const res = await fetch('https://api.deepseek.com/chat/completions', {
		method: 'POST',
		headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + key },
		body: JSON.stringify({
			model: 'deepseek-chat',
			temperature: 0.2,
			messages: [{ role: 'system', content: sys }, { role: 'user', content: user }]
		})
	});

	if (!res.ok) throw new Error('DeepSeek HTTP ' + res.status + ' ' + (await res.text()).slice(0, 200));
	const data = await res.json();
	const text = data.choices?.[0]?.message?.content || '';
	const json = text.replace(/^```(?:json)?/i, '').replace(/```$/, '').trim();
	const arr = JSON.parse(json);
	if (!Array.isArray(arr)) throw new Error('返回不是数组');
	return arr;
}

/* ---------- 主流程 ---------- */
(async () => {
	const issues = report.issues || [];
	const key = noAi ? null : readKey();
	let explained = [];
	let engine = 'local-template';

	if (key && issues.length) {
		try {
			const arr = await aiExplain(issues, key);
			// 关键设计：成本等级由规则表决定（可复现、可审计），模型只负责把话说清楚
			explained = issues.map((i, n) => {
				const a = arr[n] || {};
				const fb = localExplain(i);
				return {
					rule: i.rule, item: i.item,
					plainWhy: a.plainWhy || fb.plainWhy,
					howToFix: a.howToFix || fb.howToFix,
					cost: {
						level: fb.cost.level,
						text: a.costText || a.cost && a.cost.text || fb.cost.text
					},
					priority: i.severity === 'error' ? 1 : 2
				};
			});
			engine = 'deepseek-chat';
		} catch (e) {
			console.error('[warn] AI 解释失败，回退本地模板：' + e.message);
			explained = issues.map(localExplain);
		}
	} else {
		explained = issues.map(localExplain);
		if (issues.length) console.error('[info] 未配置 DEEPSEEK_API_KEY，使用本地模板解释');
	}

	const merged = issues.map((i, n) => ({ ...i, ...explained[n] }));
	const levelOrder = { blocked: 0, extra: 1, confirm: 2, none: 3 };
	merged.sort((a, b) => (levelOrder[a.cost.level] ?? 9) - (levelOrder[b.cost.level] ?? 9) || a.priority - b.priority);

	const blocked = merged.filter(m => m.cost.level === 'blocked').length;
	const extra = merged.filter(m => m.cost.level === 'extra').length;
	const confirm2 = merged.filter(m => m.cost.level === 'confirm').length;

	const out = {
		engine,
		project: report.project,
		generatedAt: new Date().toISOString(),
		verdict: report.summary.verdict,
		costSummary: { blocked, extra, confirm: confirm2, payableRisk: blocked > 0 || extra > 0 },
		issues: merged
	};

	const outDir = path.join(root, 'out');
	fs.writeFileSync(path.join(outDir, `${base}.explain.json`), JSON.stringify(out, null, 2));

	/* ---------- HTML ---------- */
	const esc = s => String(s).replace(/[&<>]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[c]));
	const LV = {
		blocked: { c: '#d93025', t: '做不出来 / 必须改' },
		extra: { c: '#e37400', t: '需加价工艺' },
		confirm: { c: '#8250df', t: '需工程确认' },
		none: { c: '#1a7f37', t: '无成本影响' }
	};
	const verdictText = blocked > 0
		? `这块板现在下单会被拒或做坏。有 ${blocked} 处必须修改的硬问题。`
		: extra > 0
			? `能做，但有 ${extra} 处会触发加价工艺。改掉能省钱。`
			: confirm2 > 0
				? `能做、不加价，但 ${confirm2} 处会被工程改动或影响良率。`
				: '可以直接下单打样。';

	const html = `<!DOCTYPE html>
<html lang="zh-CN"><head><meta charset="utf-8"><title>BoardGuard 预检报告 - ${esc(report.project)}</title>
<style>
body{font-family:-apple-system,"Segoe UI","Microsoft YaHei",sans-serif;background:#f6f7f9;color:#1f2328;margin:0;padding:32px}
.wrap{max-width:900px;margin:0 auto}
h1{font-size:23px;margin:0 0 6px}
.sub{color:#656d76;font-size:13px;margin-bottom:22px}
.verdict{background:#fff;border:1px solid #e5e7eb;border-left:4px solid ${blocked ? '#d93025' : extra ? '#e37400' : '#1a7f37'};border-radius:10px;padding:16px 18px;margin-bottom:18px}
.verdict .big{font-size:16px;font-weight:600;margin-bottom:4px}
.summary{display:flex;gap:10px;margin-bottom:22px}
.card{flex:1;background:#fff;border:1px solid #e5e7eb;border-radius:10px;padding:14px}
.card .n{font-size:24px;font-weight:600}
.card .l{font-size:12px;color:#656d76;margin-top:2px}
.issue{background:#fff;border:1px solid #e5e7eb;border-radius:10px;padding:14px 16px;margin-bottom:10px}
.issue h3{margin:0 0 8px;font-size:14px;display:flex;align-items:center;gap:8px;flex-wrap:wrap}
.tag{font-size:11px;padding:2px 8px;border-radius:999px;color:#fff;font-weight:500}
.row{font-size:13px;margin:6px 0;line-height:1.55}
.row b{color:#0b6b3a;font-weight:600}
.mono{font-family:ui-monospace,Consolas,monospace;font-size:12px;color:#656d76}
.foot{margin-top:22px;font-size:12px;color:#656d76;text-align:center}
</style></head><body><div class="wrap">
<h1>BoardGuard 预检报告</h1>
<div class="sub">${esc(report.project)} ｜ 解释引擎：${esc(out.engine)} ｜ ${out.generatedAt.replace('T', ' ').slice(0, 19)}</div>

<div class="verdict">
  <div class="big">${esc(verdictText)}</div>
  <div class="mono">${blocked} 处硬问题 · ${extra} 处加价项 · ${confirm2} 处需确认</div>
</div>

<div class="summary">
  <div class="card"><div class="n">${merged.length}</div><div class="l">问题总数</div></div>
  <div class="card"><div class="n" style="color:#d93025">${blocked}</div><div class="l">必须改</div></div>
  <div class="card"><div class="n" style="color:#e37400">${extra}</div><div class="l">会加价</div></div>
  <div class="card"><div class="n" style="color:#8250df">${confirm2}</div><div class="l">需确认</div></div>
</div>

${merged.map(i => {
		const lv = LV[i.cost.level] || LV.confirm;
		return `<div class="issue">
  <h3><span class="tag" style="background:${lv.c}">${lv.t}</span>${esc(i.nickname)}<span class="mono">${esc(i.item)}</span></h3>
  <div class="row"><b>为什么危险：</b>${esc(i.plainWhy)}</div>
  <div class="row"><b>怎么改：</b>${esc(i.howToFix)}</div>
  <div class="row"><b>对打样的影响：</b>${esc(i.cost.text)}</div>
  <div class="row mono">实测：${esc(i.message)}｜位置：${esc(i.location)}</div>
</div>`;
	}).join('')}

<div class="foot">BoardGuard · 规则库 + AI 解释层 · 数据来自嘉立创EDA 真实工程</div>
</div></body></html>`;

	fs.writeFileSync(path.join(outDir, `${base}.explain.html`), html);

	console.log(JSON.stringify({
		ok: true,
		engine,
		issues: merged.length,
		blocked, extra, confirm: confirm2,
		json: `out/${base}.explain.json`,
		html: `out/${base}.explain.html`
	}, null, 2));
})();
