#!/usr/bin/env node
/**
 * 生成视频配音：调用硅基流动 TTS 逐段合成，测出每段时长，供 build.js 对齐画面。
 * 输出：video/audio/0X.mp3 + video/audio/durations.json
 */
const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');

const ROOT = path.join(__dirname, '..');
const DIR = path.join(ROOT, 'video', 'audio');
fs.mkdirSync(DIR, { recursive: true });

const FFMPEG = [path.join(ROOT, 'vendor', 'ffmpeg.exe'), 'C:/Program Files/EVCapture/ffmpeg.exe',
	'C:/Users/jiayang/AppData/Local/JianyingPro/Apps/10.2.0.13877/ffmpeg.exe']
	.find(p => fs.existsSync(p));

const cfg = JSON.parse(fs.readFileSync(path.join(ROOT, 'bin', 'config.json'), 'utf8'));
const KEY = (cfg.models || []).map(m => m.apiKey).find(Boolean) || cfg.deepseekApiKey;

const MODEL = 'FunAudioLLM/CosyVoice2-0.5B';
const VOICE = 'FunAudioLLM/CosyVoice2-0.5B:bella';

const lines = [
	['01-title', '打样之前，先把它会让你赔钱的毛病，全挑出来。'],
	['02-pain', '设计规则检查，只告诉你规则对不对。它不会告诉你，这家工厂能不能做，会不会偷偷加钱。官方那套可制造性检查，个人版直接给你一句：不可用。'],
	['03-read', '它不读你填的参数，它读工程里真实的东西。你看，我填的是零点一五毫米的孔，软件存下来，变成了零点一五二四。'],
	['04-report', '查完，每条只说三件事：为什么危险，怎么改，不改会怎样。'],
	['05-nl', '你也可以直接说人话。比如这句：把不达标的孔环和细线，都改到合规。它就翻成五条具体操作。'],
	['06-fix', '但改多少，不是它说了算。低于工艺下限的，本地校验会给你抬回来。'],
	['07-loop', '改完，再查一遍。八个问题，修掉七个。剩下一个板框，这个接口画不了，它就直说：你得自己画。'],
	['08-multimodel', '换一家厂商的模型，再看一遍。谁同意，谁不同意，为什么，全摆出来。'],
	['09-end', '三个测试案例，一条命令就能复现。哪些做不到，也写在文档里。']
];

const durOf = file => {
	const r = spawnSync(FFMPEG, ['-i', file], { encoding: 'utf8' });
	const m = (r.stderr || '').match(/Duration:\s*(\d+):(\d+):(\d+\.\d+)/);
	if (!m) return 0;
	return (+m[1]) * 3600 + (+m[2]) * 60 + parseFloat(m[3]);
};

(async () => {
	const result = {};
	for (const [id, text] of lines) {
		const out = path.join(DIR, id + '.mp3');
		process.stdout.write('tts ' + id + ' ... ');
		const r = await fetch('https://api.siliconflow.cn/v1/audio/speech', {
			method: 'POST',
			headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + KEY },
			body: JSON.stringify({ model: MODEL, voice: VOICE, input: text, response_format: 'mp3', speed: 1.12 }),
			signal: AbortSignal.timeout(60000)
		});
		if (r.status !== 200) { console.log('FAIL', r.status, (await r.text()).slice(0, 120)); process.exit(1); }
		fs.writeFileSync(out, Buffer.from(await r.arrayBuffer()));
		const d = durOf(out);
		result[id] = { file: out.replace(/\\/g, '/'), audio: +d.toFixed(2), dur: Math.ceil(d) + 1 };
		console.log(d.toFixed(2) + 's -> 画面 ' + result[id].dur + 's');
	}
	fs.writeFileSync(path.join(DIR, 'durations.json'), JSON.stringify(result, null, 2));
	const total = Object.values(result).reduce((s, v) => s + v.dur, 0);
	console.log('总时长约 ' + Math.floor(total / 60) + ' 分 ' + (total % 60) + ' 秒');
})();
