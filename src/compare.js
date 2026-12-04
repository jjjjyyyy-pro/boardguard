#!/usr/bin/env node
/**
 * 前后对比报告：把「修改前」与「二次复核后」的两份解释结果合成一页。
 *
 * 用法：node src/compare.js out/from-eda.explain.json out/from-eda-fixed.explain.json
 * 输出：out/closed-loop.html
 */
const fs = require('fs');
const path = require('path');

const root = path.join(__dirname, '..');
const beforePath = process.argv[2] || path.join(root, 'out', 'from-eda.explain.json');
const afterPath = process.argv[3] || path.join(root, 'out', 'from-eda-fixed.explain.json');

const before = JSON.parse(fs.readFileSync(beforePath, 'utf8'));
const after = JSON.parse(fs.readFileSync(afterPath, 'utf8'));

const key = i => i.rule + '|' + i.item;
const afterKeys = new Set((after.issues || []).map(key));
const beforeKeys = new Set((before.issues || []).map(key));

const fixed = (before.issues || []).filter(i => !afterKeys.has(key(i)));
const remain = (after.issues || []).filter(i => beforeKeys.has(key(i)) || true);

const esc = s => String(s).replace(/[&<>]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[c]));
const LV = {
	blocked: { c: '#d93025', t: '必须改' },
	extra: { c: '#e37400', t: '会加价' },
	confirm: { c: '#8250df', t: '需确认' },
	none: { c: '#1a7f37', t: '无影响' }
};

const html = `<!DOCTYPE html>
<html lang="zh-CN"><head><meta charset="utf-8"><title>BoardGuard 闭环复核报告</title>
<style>
body{font-family:-apple-system,"Segoe UI","Microsoft YaHei",sans-serif;background:#f6f7f9;color:#1f2328;margin:0;padding:32px}
.wrap{max-width:920px;margin:0 auto}
h1{font-size:23px;margin:0 0 6px}
.sub{color:#656d76;font-size:13px;margin-bottom:22px}
.flow{display:flex;align-items:center;gap:10px;margin-bottom:22px;flex-wrap:wrap}
.pill{background:#fff;border:1px solid #e5e7eb;border-radius:10px;padding:12px 16px;min-width:118px}
.pill .n{font-size:22px;font-weight:600}
.pill .l{font-size:12px;color:#656d76}
.arrow{color:#8b949e;font-size:18px}
h2{font-size:15px;margin:26px 0 10px;padding-bottom:6px;border-bottom:1px solid #e5e7eb}
.item{background:#fff;border:1px solid #e5e7eb;border-radius:10px;padding:12px 14px;margin-bottom:8px}
.item .top{display:flex;gap:8px;align-items:center;flex-wrap:wrap;font-size:13px}
.tag{font-size:11px;padding:2px 8px;border-radius:999px;color:#fff}
.mono{font-family:ui-monospace,Consolas,monospace;font-size:12px;color:#656d76}
.small{font-size:12.5px;color:#3d444d;margin-top:6px;line-height:1.5}
.ok{color:#1a7f37;font-weight:600}
.foot{margin-top:26px;font-size:12px;color:#656d76;text-align:center}
</style></head><body><div class="wrap">
<h1>BoardGuard 闭环复核</h1>
<div class="sub">${esc(before.project)} ｜ 修改前 → 自动修复 → 二次复核 ｜ ${new Date().toISOString().replace('T', ' ').slice(0, 19)}</div>

<div class="flow">
  <div class="pill"><div class="n" style="color:#d93025">${(before.issues || []).length}</div><div class="l">修改前问题</div></div>
  <div class="arrow">→</div>
  <div class="pill"><div class="n" style="color:#1a7f37">${fixed.length}</div><div class="l">自动修掉</div></div>
  <div class="arrow">→</div>
  <div class="pill"><div class="n" style="color:#8250df">${remain.length}</div><div class="l">剩余（需人工）</div></div>
</div>

<h2>已自动修复（${fixed.length}）</h2>
${fixed.map(i => `<div class="item">
  <div class="top"><span class="tag" style="background:#1a7f37">已修</span><b>${esc(i.nickname)}</b><span class="mono">${esc(i.item)}</span></div>
  <div class="small"><b>原来：</b>${esc(i.message)}</div>
  <div class="small"><b>改法：</b>${esc(i.howToFix)}</div>
</div>`).join('') || '<div class="item">无</div>'}

<h2>仍需人工处理（${remain.length}）</h2>
${remain.map(i => {
		const lv = LV[i.cost?.level] || LV.confirm;
		return `<div class="item">
  <div class="top"><span class="tag" style="background:${lv.c}">${lv.t}</span><b>${esc(i.nickname)}</b><span class="mono">${esc(i.item)}</span></div>
  <div class="small"><b>为什么：</b>${esc(i.plainWhy)}</div>
  <div class="small"><b>怎么处理：</b>${esc(i.howToFix)}</div>
  <div class="small"><b>不改的后果：</b>${esc(i.cost?.text || '')}</div>
</div>`;
	}).join('') || '<div class="item"><span class="ok">全部通过 ✓</span></div>'}

<div class="foot">BoardGuard · 规则判定 + AI 解释 + 自动修复规划 + 二次复核 ｜ 数据来自嘉立创EDA 真实工程</div>
</div></body></html>`;

const outPath = path.join(root, 'out', 'closed-loop.html');
fs.writeFileSync(outPath, html);
console.log(JSON.stringify({ ok: true, before: (before.issues || []).length, fixed: fixed.length, remain: remain.length, out: 'out/closed-loop.html' }, null, 2));
