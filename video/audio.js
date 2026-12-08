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
const VOICE = 'FunAudioLLM/CosyVoice2-0.5B:alex';

const lines = [
	['01-title', '打样之前，先把会让你赔钱的问题挑出来。'],
	['02-pain', 'DRC 只查设计规则对不对，不查这家工厂能不能做、会不会加钱。官方的 DFM 接口，个人版直接返回不可用。'],
	['03-read', '它不是读你填的参数，而是直接读工程里的真实几何。我填零点一五毫米的孔，EDA 实际存成零点一五二四毫米。'],
	['04-report', '每条问题只回答三件事：为什么危险，怎么改，不改会怎样。'],
	['05-nl', '你也可以只说人话。比如这句：把不达标的孔环和细线都改到合规。它会把要求翻译成五条具体操作。'],
	['06-fix', '每个操作都标了依据哪条规则，数值低于工艺下限的，会被本地校验自动抬到下限。'],
	['07-loop', '改完再查一遍。原来八个问题，修掉七个，剩一个板框，接口做不到，它如实说需要手动画。'],
	['08-multimodel', '同一份结论，交给不同厂商的模型交叉审计，分歧和原因全部公开。'],
	['09-end', '三个测试案例，一条命令复现。能力边界也写在文档里。']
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
			body: JSON.stringify({ model: MODEL, voice: VOICE, input: text, response_format: 'mp3', speed: 1.0 }),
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
