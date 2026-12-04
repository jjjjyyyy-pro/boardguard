/**
 * 通用 doc 查询助手：node tools/docq.js <className> [methodName]
 * 把结果打印为精简 JSON，便于阅读。
 */
const { spawnSync } = require('child_process');
const fs = require('fs');
const path = require('path');

const root = path.join(__dirname, '..');
const cfg = JSON.parse(fs.readFileSync(path.join(root, 'bin', 'config.json'), 'utf8'));

const cls = process.argv[2];
const method = process.argv[3];
if (!cls) { console.error('usage: node tools/docq.js <Class> [method]'); process.exit(1); }

const args = ['doc', 'api', '--class-name', cls];
if (method) args.push('--method-name', method);

const r = spawnSync(cfg.cli, args, { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024, windowsHide: true });
const text = (r.stdout || '').trim();
const i = text.indexOf('{"ok"');
if (i < 0) { console.error('NO JSON:', text.slice(0, 500), r.stderr.slice(0, 300)); process.exit(1); }
const v = JSON.parse(text.slice(i, text.lastIndexOf('}') + 1)).value;

const outDir = path.join(root, 'out', 'doc-methods');
fs.mkdirSync(outDir, { recursive: true });
fs.writeFileSync(path.join(outDir, (method ? cls + '.' + method : cls) + '.json'), JSON.stringify(v, null, 2), 'utf8');

if (v.values) {
  console.log('== enum ' + cls + ' ==');
  v.values.forEach(x => console.log('  ' + (x.writeAs || x.key || x.name) + ' = ' + JSON.stringify(x.value)));
} else if (v.methods) {
  console.log('== class ' + cls + ' (' + v.methods.length + ' methods) ==');
  v.methods.forEach(m => console.log('  ' + m.name));
} else if (v.fields) {
  console.log('== type ' + cls + ' ==');
  v.fields.forEach(f => console.log('  ' + f.name + ': ' + f.type));
} else {
  console.log(JSON.stringify(v).slice(0, 2000));
}
