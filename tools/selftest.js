// 自检：验证 node 能以非 ASCII 路径 spawn lceda-pro（只跑只读命令 doctor）
const { spawnSync } = require('child_process');
const fs = require('fs');
const path = require('path');
const root = path.join(__dirname, '..');
const cfg = JSON.parse(fs.readFileSync(path.join(root, 'bin', 'config.json'), 'utf8'));
console.log('cli path:', cfg.cli);
console.log('exists:', fs.existsSync(cfg.cli));
const r = spawnSync(cfg.cli, ['doctor'], { encoding: 'utf8', windowsHide: true });
console.log('status:', r.status);
console.log('error:', r.error && r.error.message);
console.log('stdout head:', (r.stdout || '').slice(0, 600));
console.log('stderr head:', (r.stderr || '').slice(0, 400));
