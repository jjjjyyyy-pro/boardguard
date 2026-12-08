#!/usr/bin/env node
/**
 * 把配音贴到视频上：每段音频按画面时长补静音，拼接后与视频合并。
 * 输入：video/BoardGuard-demo.mp4、video/audio/*.mp3、video/audio/durations.json、video/concat.txt
 * 输出：video/BoardGuard-demo-带配音.mp4
 */
const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');

const ROOT = path.join(__dirname, '..');
const FFMPEG = [path.join(ROOT, 'vendor', 'ffmpeg.exe'), 'C:/Program Files/EVCapture/ffmpeg.exe',
	'C:/Users/jiayang/AppData/Local/JianyingPro/Apps/10.2.0.13877/ffmpeg.exe']
	.find(p => fs.existsSync(p));

const durs = JSON.parse(fs.readFileSync(path.join(ROOT, 'video', 'audio', 'durations.json'), 'utf8'));

// 画面时长以 concat.txt 为准（配音短于画面时补静音，长于画面时以画面为准）
const frameDurs = JSON.parse(fs.readFileSync(path.join(ROOT, 'video', 'concat-durations.json'), 'utf8'));

const ids = Object.keys(durs);
const tmp = path.join(ROOT, 'video', 'audio', 'padded');
fs.mkdirSync(tmp, { recursive: true });

const parts = [];
ids.forEach((id, i) => {
	const target = frameDurs[i] || durs[id].dur;
	const out = path.join(tmp, id + '.wav');
	const r = spawnSync(FFMPEG, ['-y', '-i', durs[id].file, '-af', 'apad', '-t', String(target),
		'-ar', '44100', '-ac', '2', out], { encoding: 'utf8' });
	if (!fs.existsSync(out)) { console.error('补静音失败', id, (r.stderr || '').slice(-300)); process.exit(1); }
	parts.push(out);
	console.log('pad', id, '->', target + 's');
});

const listFile = path.join(tmp, 'list.txt');
fs.writeFileSync(listFile, parts.map(p => `file '${p.replace(/\\/g, '/')}'`).join('\n'));
const audioWav = path.join(tmp, 'full.wav');
let r = spawnSync(FFMPEG, ['-y', '-f', 'concat', '-safe', '0', '-i', listFile, '-c', 'copy', audioWav], { encoding: 'utf8' });
if (!fs.existsSync(audioWav)) { console.error('音频拼接失败', (r.stderr || '').slice(-400)); process.exit(1); }

const src = path.join(ROOT, 'video', 'BoardGuard-silent.mp4');
const out = path.join(ROOT, 'video', 'BoardGuard-demo-带配音.mp4');
r = spawnSync(FFMPEG, ['-y', '-i', src, '-i', audioWav, '-c:v', 'copy', '-af', 'loudnorm=I=-16:TP=-1.5:LRA=11', '-c:a', 'aac', '-b:a', '160k', '-ar', '48000',
	'-shortest', out], { encoding: 'utf8' });
if (!fs.existsSync(out)) { console.error('合并失败', (r.stderr || '').slice(-500)); process.exit(1); }
console.log('done:', out, (fs.statSync(out).size / 1048576).toFixed(1) + 'MB');
