#!/usr/bin/env node
/**
 * 一键全流程：建缺陷板 → 检查 → AI 诊断 → 生成修复方案 → 执行 → 二次复核 → 出对比报告
 *
 * 用法：
 *   node tools/pipeline.js            # 演示模式：新建一块缺陷板，跑完整闭环
 *   node tools/pipeline.js --demo     # 同上
 *
 * 每一步失败都会停下来并打印原因，不会带着错误继续往下跑。
 */
const { spawnSync } = require('child_process');
const fs = require('fs');
const path = require('path');

const root = path.join(__dirname, '..');
const gen = path.join(root, 'tools', '_apply-fix.gen.js');

const steps = [
	{ name: '在 EDA 里新建演示板并读取真实几何', args: ['tools/run.js', 'tools/build-demo-project.js'], echo: true },
	{ name: '归一化几何（mil → mm）', args: ['src/from-eda.js', 'out/build-demo-project.result.json', 'cases/demo.json'] },
	{ name: '规则判定', args: ['src/engine.js', 'cases/demo.json'] },
	{ name: 'AI 写诊断报告', args: ['src/explain.js', 'out/demo.report.json'] },
	{ name: '生成最小改动方案', args: ['src/planner.js', 'cases/demo.json'] },
	{ name: '在 EDA 里执行修复（改完回读校验）', args: ['tools/run.js', gen], echo: true },
	{ name: '重新读取修复后的几何', args: ['src/from-eda.js', 'out/_apply-fix.gen.result.json', 'cases/demo-fixed.json'] },
	{ name: '二次复核判定', args: ['src/engine.js', 'cases/demo-fixed.json'] },
	{ name: 'AI 写修复后诊断', args: ['src/explain.js', 'out/demo-fixed.report.json'] },
	{ name: '生成前后对比报告', args: ['src/compare.js', 'out/demo.explain.json', 'out/demo-fixed.explain.json'] }
];

const t0 = Date.now();
console.log('');
console.log('='.repeat(66));
console.log('  BoardGuard 一键全流程');
console.log('='.repeat(66));

for (let i = 0; i < steps.length; i++) {
	const s = steps[i];
	process.stdout.write(`[${i + 1}/${steps.length}] ${s.name} ... `);
	const r = spawnSync(process.execPath, s.args, {
		cwd: root,
		encoding: 'utf8',
		stdio: s.echo ? ['ignore', 'pipe', 'pipe'] : 'pipe'
	});

	if (r.status !== 0) {
		console.log('失败');
		console.log('\n---- 该步骤输出 ----');
		console.log((r.stdout || '').slice(-1500));
		console.log((r.stderr || '').slice(-1500));
		console.log('\n流程已停止。常见原因：');
		console.log('  · EDA 客户端没启动或没登录');
		console.log('  · DeepSeek key 失效（可用 --no-ai 跳过 AI 步骤）');
		console.log('  · 上一步没有产出预期文件');
		process.exit(1);
	}
	console.log('完成');
}

const secs = ((Date.now() - t0) / 1000).toFixed(1);
const before = JSON.parse(fs.readFileSync(path.join(root, 'out', 'demo.report.json'), 'utf8')).summary;
const after = JSON.parse(fs.readFileSync(path.join(root, 'out', 'demo-fixed.report.json'), 'utf8')).summary;

console.log('');
console.log('='.repeat(66));
console.log(`  完成，用时 ${secs} 秒`);
console.log('='.repeat(66));
console.log(`  修改前：${before.verdict}  ${before.errors} 个阻断 / ${before.warnings} 个风险 / 共 ${before.total} 项`);
console.log(`  修改后：${after.verdict}  ${after.errors} 个阻断 / ${after.warnings} 个风险 / 共 ${after.total} 项`);
console.log('');
console.log('  报告文件：');
console.log('    out/closed-loop.html          修改前后对比（先看这个）');
console.log('    out/demo.explain.html         修改前诊断（AI 写法）');
console.log('    out/demo-fixed.explain.html   修改后诊断');
console.log('');

// 自动打开对比报告
const target = path.join(root, 'out', 'closed-loop.html');
if (fs.existsSync(target) && process.platform === 'win32') {
	spawnSync('cmd', ['/c', 'start', '', target], { cwd: root });
	console.log('  已自动打开对比报告。');
}
console.log('');
