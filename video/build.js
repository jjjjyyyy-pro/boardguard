#!/usr/bin/env node
/**
 * 渲染演示视频画面并编码（9 个画面，每场淡入淡出）。
 *
 * 依赖：
 *   · CDP 代理（localhost:3456）—— 用浏览器渲染画面并截图
 *   · 开源 ffmpeg —— vendor/ffmpeg.exe（来自 npm 包 @ffmpeg-installer/win32-x64，
 *     即 GitHub 开源项目 kekal/ffmpeg-installer 的 Windows 构建）
 *
 * 用法：node video/build.js
 * 产出：video/frames/*.png、video/clips/*.mp4、video/BoardGuard-silent.mp4
 */
const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');

const ROOT = path.join(__dirname, '..');
const FRAMES = path.join(ROOT, 'video', 'frames');
const CLIPS = path.join(ROOT, 'video', 'clips');
const SCENES = path.join(ROOT, 'video', 'scenes');
[FRAMES, CLIPS, SCENES].forEach(d => fs.mkdirSync(d, { recursive: true }));

const FFMPEG = [
	path.join(ROOT, 'vendor', 'ffmpeg.exe'),
	'C:/Program Files/EVCapture/ffmpeg.exe'
].find(p => fs.existsSync(p));
if (!FFMPEG) {
	console.error('找不到 ffmpeg。请执行：npm i @ffmpeg-installer/win32-x64');
	console.error('然后把 node_modules/@ffmpeg-installer/win32-x64/ffmpeg.exe 放到 vendor/');
	process.exit(1);
}

const PROXY = 'http://localhost:3456';
const b64 = p => fs.existsSync(p) ? 'data:image/png;base64,' + fs.readFileSync(p).toString('base64') : '';
const IMG_REPORT = b64('D:/Downloads/crop-report.png');
const IMG_LOOP = b64('D:/Downloads/crop-loop.png');
const IMG_MM = b64('D:/Downloads/crop-mm.png');

const CSS = `
*{box-sizing:border-box;margin:0;padding:0}
html,body{width:100%;height:100%;overflow:hidden;background:#0d1117}
.stage{position:fixed;inset:0;display:flex;flex-direction:column;background:#0d1117;color:#e6edf3;
  font-family:"Microsoft YaHei","Segoe UI",system-ui,sans-serif}
.head{padding:3.2vh 5.5vw 0}
.brand{display:flex;align-items:center;gap:1.1vw}
.dot{width:1.4vh;height:1.4vh;border-radius:.4vh;background:#2f81f7}
.brand b{font-size:2.4vh;letter-spacing:.05vh}
.kicker{color:#7d8590;font-size:1.8vh;margin-top:.7vh}
.body{flex:1;padding:1.5vh 5.5vw;display:flex;flex-direction:column;justify-content:center;min-height:0}
.cap{background:#161b22;border-top:1px solid #30363d;padding:2.4vh 5.5vw;font-size:2.95vh;line-height:1.5;color:#c9d1d9;flex:none}
.cap b{color:#fff}
h1{font-size:7vh;line-height:1.22;letter-spacing:-.1vh}
h2{font-size:5vh;line-height:1.38;letter-spacing:-.05vh}
.sub{font-size:2.9vh;color:#8b949e;margin-top:2vh}
.num{color:#2f81f7}
.card{background:#161b22;border:1px solid #30363d;border-radius:1.2vh;padding:2.6vh 2.8vw}
.grid{display:grid;gap:2vh}
.term{background:#0b0f14;border:1px solid #30363d;border-radius:1.2vh;padding:2.2vh 2vw;
  font-family:Consolas,"Courier New",monospace;font-size:2.4vh;line-height:1.62;color:#a5d6ff;white-space:pre-wrap}
.term .g{color:#7ee787}.term .m{color:#8b949e}.term .y{color:#f2cc60}.term .w{color:#e6edf3}
.shot{border:1px solid #30363d;border-radius:1.2vh;overflow:hidden;background:#f6f7f9}
.shot img{display:block;width:100%;height:auto}
table{border-collapse:collapse;width:100%;font-size:2.5vh}
th,td{border-bottom:1px solid #30363d;padding:1.5vh 1.1vw;text-align:left}
th{color:#7d8590;font-weight:600;font-size:2.1vh}
td.ok{color:#3fb950}
`;

const page = (body, cap) => `<!DOCTYPE html><html lang="zh-CN"><head><meta charset="utf-8"><style>${CSS}</style></head>
<body><div class="stage">
  <div class="head"><div class="brand"><span class="dot"></span><b>BoardGuard</b></div>
    <div class="kicker">打样前的自动改板助手</div></div>
  <div class="body">${body}</div>
  <div class="cap">${cap}</div>
</div></body></html>`;

const scenes = [
	{
		id: '01-title', dur: 10,
		html: page(`<h1>打样之前，<br>先把<span class="num">会让你赔钱</span>的问题挑出来。</h1>
      <div class="sub">读取真实 EDA 工程 → 工艺判定 → 自动改板 → 二次复核</div>`,
			`打样一次几十到几百块，做坏了就得重来。但下单之前，大多数人只跑一次 <b>DRC</b>。`)
	},
	{
		id: '02-pain', dur: 12,
		html: page(`<h2>DRC 查的是<b>「设计规则对不对」</b><br>不查<b>「这家工厂能不能做、会不会加钱」</b></h2>
      <div class="card" style="margin-top:3.4vh">
        <div style="font-size:2.3vh;color:#8b949e;margin-bottom:1vh">调用官方 DFM 接口的真实返回：</div>
        <div class="term" style="color:#ff7b72">DFM 仅在私有化构建可用</div>
      </div>`,
			`官方有这套检查，但<b>只卖给买私有化部署的企业</b>。个人和中小团队，下单前没有工具可用。`)
	},
	{
		id: '03-read', dur: 14,
		html: page(`<div class="grid" style="grid-template-columns:1.12fr .88fr">
        <div class="term"><span class="m">// 从工程里读回的真实几何</span>
{ "PrimitiveId": "908efec0…",
  "Layer": 1,         <span class="m">// TOP</span>
  "StartX": 393.701,  <span class="m">// mil</span>
  "LineWidth": 9.843 }

{ "HoleDiameter": 5.9,
  "Diameter": 7.87 }  <span class="m">// 过孔</span>

<span class="g">6 条走线 · 3 个过孔 · 真实 UUID</span></div>
        <div class="card">
          <div style="font-size:2.3vh;color:#8b949e">我填的是</div>
          <div style="font-size:4.4vh;margin:.6vh 0 1.6vh">0.15 mm 孔</div>
          <div style="font-size:2.3vh;color:#8b949e">EDA 实际存成</div>
          <div style="font-size:4.4vh;margin:.6vh 0;color:#f2cc60">0.1524 mm</div>
          <div style="font-size:2.2vh;color:#8b949e;margin-top:1.4vh">所以只认读回来的值，不做任何假设</div>
        </div></div>`,
			`数据不是预设的，是通过 <b>lceda-pro 扩展接口</b>从工程里实时读出来的。`)
	},
	{
		id: '04-report', dur: 14,
		html: page(`<div class="shot"><img src="${IMG_REPORT}"></div>`,
			`每条问题只回答三件事：<b>为什么危险、怎么改、不改会怎样</b>。`)
	},
	{
		id: '05-nl', dur: 14,
		html: page(`<div class="grid" style="grid-template-columns:.9fr 1.1fr">
        <div class="term"><span class="m"># 你只需要说人话</span>
<span class="w">$ node src/agent.js</span>
  <span class="y">"把不达标的孔环和细线
   都改到合规"</span>

<span class="g">模型输出 5 条具体操作</span></div>
        <div class="card" style="font-size:2.55vh;line-height:2.05">
          <div><span style="color:#7ee787">1</span> 线宽 0.10 → <b>0.25 mm</b></div>
          <div><span style="color:#7ee787">2</span> 线宽 0.10 → <b>0.25 mm</b></div>
          <div><span style="color:#7ee787">3</span> 线宽 0.10 → <b>0.25 mm</b></div>
          <div><span style="color:#7ee787">4</span> 过孔 0.152/0.20 → <b>0.30/0.60 mm</b></div>
          <div><span style="color:#7ee787">5</span> 焊盘 0.31 → <b>0.60 mm</b></div>
        </div></div>`,
			`模型把需求翻译成操作，<b>但改多少不由它说了算</b>——低于工艺下限的会被本地校验兜住。`)
	},
	{
		id: '06-fix', dur: 12,
		html: page(`<div class="card"><table>
          <tr><th>动作</th><th>对象</th><th>改动</th><th>依据</th></tr>
          <tr><td>加宽走线 ×3</td><td>0.1 mm 细线</td><td class="ok">→ 0.25 mm</td><td>最小线宽</td></tr>
          <tr><td>平移走线 ×1</td><td>Y 20.08</td><td class="ok">→ 20.427 mm</td><td>最小间距</td></tr>
          <tr><td>改过孔 ×1</td><td>孔 0.152 / 盘 0.198</td><td class="ok">→ 0.3 / 0.6 mm</td><td>最小孔径</td></tr>
          <tr><td>改焊盘 ×1</td><td>盘 0.310</td><td class="ok">→ 0.6 mm</td><td>最小孔环</td></tr>
        </table></div>`,
			`执行时<b>每一步改完立刻回读校验</b>，不是调完接口就算成功。`)
	},
	{
		id: '07-loop', dur: 14,
		html: page(`<div class="shot"><img src="${IMG_LOOP}"></div>`,
			`原来 8 个问题，修掉 7 个。剩下 1 个是板框 —— <b>API 做不到，就如实说需要手动画</b>。`)
	},
	{
		id: '08-multimodel', dur: 12,
		html: page(`<div class="shot"><img src="${IMG_MM}"></div>`,
			`同一份结论交给多个厂商的模型交叉审计，<b>分歧与原因全部公开</b>。`)
	},
	{
		id: '09-end', dur: 11,
		html: page(`<h2>三个测试案例，一条命令复现</h2>
      <div class="term" style="margin-top:2.4vh"><span class="m">$</span> npm test
<span class="g">缺陷板（真实 EDA 工程）   BLOCKED (7E)    PASS</span>
<span class="g">自动修复后回读            PASS (0E)       PASS</span>
<span class="g">合格板（真实新工程）       PASS (0E)       PASS</span>
<span class="g">内置样例坏板              BLOCKED (4E/1W) PASS</span></div>
      <div class="sub" style="margin-top:2.4vh">github.com/jjjjyyyy-pro/boardguard</div>`,
			`能力边界写在 README 里：走线与过孔能查能改；<b>板框必须手画；不做自动布线</b>。`)
	}
];

// 画面时长跟随配音：先跑 video/audio.js，再跑本脚本
const audioDurFile = path.join(ROOT, 'video', 'audio', 'durations.json');
if (fs.existsSync(audioDurFile)) {
	const a = JSON.parse(fs.readFileSync(audioDurFile, 'utf8'));
	scenes.forEach(s => { if (a[s.id]) s.dur = a[s.id].dur; });
	console.log('画面时长已对齐配音');
}

async function P(p, body) {
	for (let i = 0; i < 4; i++) {
		try {
			return (await fetch(PROXY + p, { method: body === undefined ? 'GET' : 'POST', body })).text();
		} catch (e) {
			if (i === 3) throw e;
			await new Promise(r => setTimeout(r, 800 * (i + 1)));
		}
	}
}
const sleep = ms => new Promise(r => setTimeout(r, ms));
const run = args => spawnSync(FFMPEG, args, { encoding: 'utf8' });

(async () => {
	const tabRes = await P('/new', 'about:blank');
	let tid;
	try { tid = JSON.parse(tabRes).targetId; } catch { console.error('无法创建标签页：', tabRes.slice(0, 120)); process.exit(1); }
	await sleep(800);

	const clips = [];
	for (const s of scenes) {
		const exists = path.join(CLIPS, s.id + '.mp4');
		if (fs.existsSync(exists) && !process.env.FORCE) {
			clips.push({ id: s.id, file: exists, dur: s.dur });
			console.log('skip', s.id, s.dur + 's');
			continue;
		}
		const f = path.join(SCENES, s.id + '.html');
		fs.writeFileSync(f, s.html, 'utf8');
		await P('/navigate?target=' + tid, 'file:///' + f.replace(/\\/g, '/'));
		await sleep(1500);
		const png = path.join(FRAMES, s.id + '.png');
		await P(`/screenshot?target=${tid}&file=${png.replace(/\\/g, '/')}`);
		if (!fs.existsSync(png)) { console.error('截图失败', s.id); process.exit(1); }

		const clip = path.join(CLIPS, s.id + '.mp4');
		const vf = 'crop=min(iw\\,ih*16/9):min(ih\\,iw*9/16),scale=1920:1080,' +
			`fade=t=in:st=0:d=0.35,fade=t=out:st=${(s.dur - 0.35).toFixed(2)}:d=0.35,format=yuv420p`;
		const r = run(['-y', '-loop', '1', '-t', String(s.dur), '-i', png, '-vf', vf,
			'-r', '25', '-c:v', 'libx264', '-crf', '19', '-preset', 'medium', clip]);
		if (!fs.existsSync(clip)) { console.error('编码失败', s.id, (r.stderr || '').slice(-400)); process.exit(1); }
		clips.push({ id: s.id, file: clip, dur: s.dur });
		console.log('clip', s.id, s.dur + 's', (fs.statSync(clip).size / 1024).toFixed(0) + 'KB');
	}

	const list = path.join(ROOT, 'video', 'clips.txt');
	fs.writeFileSync(list, clips.map(c => `file '${c.file.replace(/\\/g, '/')}'`).join('\n'));
	const silent = path.join(ROOT, 'video', 'BoardGuard-silent.mp4');
	const r2 = run(['-y', '-f', 'concat', '-safe', '0', '-i', list, '-c', 'copy', silent]);
	if (!fs.existsSync(silent)) { console.error('拼接失败', (r2.stderr || '').slice(-400)); process.exit(1); }

	fs.writeFileSync(path.join(ROOT, 'video', 'concat-durations.json'), JSON.stringify(clips.map(c => c.dur)));
	console.log('无声成片', (fs.statSync(silent).size / 1048576).toFixed(1) + 'MB', '总时长', clips.reduce((a, c) => a + c.dur, 0) + 's');
})();
