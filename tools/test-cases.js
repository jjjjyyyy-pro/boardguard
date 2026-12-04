#!/usr/bin/env node
/**
 * 测试案例自检：逐个跑规则引擎，与 cases/expected.json 比对。
 * 用法：node tools/test-cases.js        （npm test 同效）
 * 退出码：0 全部通过；1 有案例不符合预期
 */
const { spawnSync } = require('child_process');
const fs = require('fs');
const path = require('path');

const root = path.join(__dirname, '..');
const spec = JSON.parse(fs.readFileSync(path.join(root, 'cases', 'expected.json'), 'utf8'));

let pass = 0, fail = 0;
const rows = [];

for (const c of spec.cases) {
	const file = path.join(root, c.file);
	if (!fs.existsSync(file)) {
		rows.push([c.name, '—', 'MISSING', c.file + ' 不存在']);
		fail++;
		continue;
	}

	const r = spawnSync(process.execPath, [path.join(root, 'src', 'engine.js'), file], { encoding: 'utf8' });
	if (r.status !== 0) {
		rows.push([c.name, '—', 'CRASH', (r.stderr || '').slice(0, 120)]);
		fail++;
		continue;
	}

	const base = path.basename(c.file, '.json');
	const report = JSON.parse(fs.readFileSync(path.join(root, 'out', `${base}.report.json`), 'utf8'));
	const got = {
		verdict: report.summary.verdict,
		errors: report.summary.errors,
		warnings: report.summary.warnings
	};
	const ok = Object.entries(c.expect).every(([k, v]) => got[k] === v);
	rows.push([
		c.name,
		`${got.verdict} (${got.errors}E/${got.warnings}W)`,
		ok ? 'PASS' : 'FAIL',
		ok ? '' : `期望 ${c.expect.verdict} (${c.expect.errors}E/${c.expect.warnings}W)`
	]);
	ok ? pass++ : fail++;
}

const w = [34, 20, 8];
console.log('');
console.log('案例'.padEnd(w[0]) + '实测'.padEnd(w[1]) + '结果');
console.log('-'.repeat(78));
for (const [n, got, res, extra] of rows) {
	console.log(String(n).padEnd(w[0]) + String(got).padEnd(w[1]) + res + (extra ? '  ← ' + extra : ''));
}
console.log('-'.repeat(78));
console.log(`合计：${pass} 通过 / ${fail} 失败  （共 ${rows.length} 个案例）`);
console.log('');

process.exit(fail === 0 ? 0 : 1);
