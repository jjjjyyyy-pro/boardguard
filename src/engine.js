#!/usr/bin/env node
/**
 * DFM pre-check engine.
 * Input : normalized board geometry JSON (see cases/sample-board.json for schema)
 * Output: report JSON + HTML
 *
 * Usage: node src/engine.js cases/sample-board.json
 */
const fs = require('fs');
const path = require('path');

const rulesFile = path.join(__dirname, '..', 'rules', 'dfm-rules.json');
const RULES = JSON.parse(fs.readFileSync(rulesFile, 'utf8')).rules;
const R = Object.fromEntries(RULES.map(r => [r.id, r]));

const inputPath = process.argv[2];
if (!inputPath) {
  console.error('usage: node src/engine.js <board.json>');
  process.exit(1);
}
const board = JSON.parse(fs.readFileSync(inputPath, 'utf8'));

const issues = [];
const add = (ruleId, item, message, loc, fix) => {
  const r = R[ruleId];
  issues.push({
    rule: ruleId,
    nickname: r ? r.nickname : ruleId,
    severity: r ? r.severity : 'info',
    item,
    message,
    location: loc,
    suggestion: fix,
    why: r ? r.why : ''
  });
};

/* ---------- geometry helpers ---------- */
const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);

function distPointToSegment(p, a, b) {
  const dx = b[0] - a[0], dy = b[1] - a[1];
  const len2 = dx * dx + dy * dy;
  if (len2 === 0) return dist(p, a);
  let t = ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / len2;
  t = Math.max(0, Math.min(1, t));
  return dist(p, [a[0] + t * dx, a[1] + t * dy]);
}

function bboxOfPoints(pts, pad = 0) {
  const xs = pts.map(p => p[0]), ys = pts.map(p => p[1]);
  return {
    x1: Math.min(...xs) - pad, y1: Math.min(...ys) - pad,
    x2: Math.max(...xs) + pad, y2: Math.max(...ys) + pad
  };
}

function rectGap(a, b) {
  const dx = Math.max(0, Math.max(a.x1 - b.x2, b.x1 - a.x2));
  const dy = Math.max(0, Math.max(a.y1 - b.y2, b.y1 - a.y2));
  return Math.hypot(dx, dy);
}

const outline = board.boardOutline || [];
const outlineClosed = outline.length >= R.OUTLINE_CLOSED.value;
const segments = outline.map((p, i) => [p, outline[(i + 1) % outline.length]]);

/* ---------- 1. outline ---------- */
// 区分两种情形：根本没画板框（工程未完成，提示级） vs 画了但不闭合（设计缺陷，阻断级）
if (!outline.length) {
  add('OUTLINE_MISSING', 'boardOutline',
    '工程里没有检测到板框，板边距离检查已跳过',
    '-',
    '在板框层绘制一圈闭合外形（扩展 API 不提供板框绘制，需在编辑器里手工画）');
} else if (!outlineClosed) {
  add('OUTLINE_CLOSED', 'boardOutline',
    `板框只有 ${outline.length} 个顶点，无法构成闭合外形`, '-', '补全板框为闭合多段线');
}

/* ---------- 2. track width ---------- */
(board.tracks || []).forEach(t => {
  if (t.width < R.TRACK_MIN_WIDTH.value) {
    add('TRACK_MIN_WIDTH', t.id,
      `线宽 ${t.width}mm < 工艺下限 ${R.TRACK_MIN_WIDTH.value}mm`,
      `${t.points[0][0]},${t.points[0][1]} (${t.layer})`,
      `加宽到 ≥${R.TRACK_MIN_WIDTH.value}mm；若电流较大建议 ≥0.25mm`);
  }
});

/* ---------- 3. edge clearance for copper points ---------- */
function checkEdge(itemId, pt) {
  if (!segments.length) return;
  const d = Math.min(...segments.map(([a, b]) => distPointToSegment(pt, a, b)));
  if (d < R.EDGE_CLEARANCE.value) {
    add('EDGE_CLEARANCE', itemId,
      `铜皮距板边 ${d.toFixed(3)}mm < 要求 ${R.EDGE_CLEARANCE.value}mm`,
      `${pt[0]},${pt[1]}`,
      '把该对象向板内移动，或修改板框让出铣边余量');
  }
}
(board.tracks || []).forEach(t => t.points.forEach(p => checkEdge(t.id, p)));
(board.pads || []).forEach(p => checkEdge(p.id, [p.x, p.y]));
(board.vias || []).forEach(v => checkEdge(v.id, [v.x, v.y]));

/* ---------- 4. via drill + annular ring ---------- */
(board.vias || []).forEach(v => {
  if (v.drill < R.VIA_MIN_DRILL.value) {
    add('VIA_MIN_DRILL', v.id,
      `过孔孔径 ${v.drill}mm < 下限 ${R.VIA_MIN_DRILL.value}mm`,
      `${v.x},${v.y}`,
      `改为 ≥${R.VIA_MIN_DRILL.value}mm；若必须用更小孔需走高阶工艺并加价`);
  }
  const ring = (v.pad - v.drill) / 2;
  if (ring < R.VIA_MIN_ANNULAR_RING.value) {
    add('VIA_MIN_ANNULAR_RING', v.id,
      `孔环单边 ${ring.toFixed(3)}mm < 要求 ${R.VIA_MIN_ANNULAR_RING.value}mm`,
      `${v.x},${v.y}`,
      `加大焊盘到 ≥${(v.drill + 2 * R.VIA_MIN_ANNULAR_RING.value).toFixed(2)}mm，或减小孔径`);
  }
});

/* ---------- 5. silkscreen over pad ---------- */
const padsBox = (board.pads || []).map(p => ({
  id: p.id,
  box: { x1: p.x - p.w / 2, y1: p.y - p.h / 2, x2: p.x + p.w / 2, y2: p.y + p.h / 2 }
}));
(board.silkscreen || []).forEach(s => {
  const sBox = { x1: s.x - s.w / 2, y1: s.y - s.h / 2, x2: s.x + s.w / 2, y2: s.y + s.h / 2 };
  padsBox.forEach(p => {
    const gap = rectGap(sBox, p.box);
    if (gap < R.SILK_ON_PAD.value) {
      add('SILK_ON_PAD', s.id,
        `丝印与焊盘 ${p.id} 间距 ${gap.toFixed(3)}mm < ${R.SILK_ON_PAD.value}mm`,
        `${s.x},${s.y}`,
        '把丝印文字移开，或让 ENGINEER 在 CAM 阶段裁掉压焊盘部分');
    }
  });
});

/* ---------- 5b. pad to pad / pad annular ---------- */
const padList = board.pads || [];
for (let i = 0; i < padList.length; i++) {
  const a = padList[i];
  const aBox = { x1: a.x - a.w / 2, y1: a.y - a.h / 2, x2: a.x + a.w / 2, y2: a.y + a.h / 2 };

  for (let j = i + 1; j < padList.length; j++) {
    const b = padList[j];
    if (a.layer && b.layer && a.layer !== b.layer) continue;
    const bBox = { x1: b.x - b.w / 2, y1: b.y - b.h / 2, x2: b.x + b.w / 2, y2: b.y + b.h / 2 };
    const gap = rectGap(aBox, bBox);
    if (gap < R.PAD_TO_PAD.value) {
      add('PAD_TO_PAD', `${a.id}~${b.id}`,
        `焊盘边到边 ${gap.toFixed(3)}mm < 要求 ${R.PAD_TO_PAD.value}mm`,
        `${a.x},${a.y}`,
        '拉开焊盘间距到 ≥0.15mm；若结构受限，需在 CAM 阶段开阻焊桥并接受良率下降');
    }
  }

  // 插件孔焊盘环宽：pads 里带 hole 字段时检查（过孔另有过孔规则）
  if (a.hole > 0) {
    const ring = (Math.min(a.w, a.h) - a.hole) / 2;
    if (ring < R.PAD_ANNULAR.value) {
      add('PAD_ANNULAR', a.id,
        `环宽单边 ${ring.toFixed(3)}mm < 要求 ${R.PAD_ANNULAR.value}mm（焊盘 ${Math.min(a.w, a.h)} / 孔 ${a.hole}）`,
        `${a.x},${a.y}`,
        `加大焊盘到 ≥${(a.hole + 2 * R.PAD_ANNULAR.value).toFixed(2)}mm，或减小孔径`);
    }
  }
}

/* ---------- 6. drill to drill ---------- */
const drills = [
  ...(board.vias || []).map(v => ({ id: v.id, x: v.x, y: v.y, d: v.drill })),
  ...(board.holes || []).map(h => ({ id: h.id, x: h.x, y: h.y, d: h.d }))
];
for (let i = 0; i < drills.length; i++) {
  for (let j = i + 1; j < drills.length; j++) {
    const a = drills[i], b = drills[j];
    const gap = dist([a.x, a.y], [b.x, b.y]) - (a.d + b.d) / 2;
    if (gap < R.DRILL_TO_DRILL.value) {
      add('DRILL_TO_DRILL', `${a.id}~${b.id}`,
        `孔边净距 ${gap.toFixed(3)}mm < 建议 ${R.DRILL_TO_DRILL.value}mm`,
        `${a.x},${a.y}`,
        '拉开两个孔，或合并为一个更大孔');
    }
  }
}

/* ---------- 7. track to track clearance ---------- */
function segSegDist(a1, a2, b1, b2) {
  const cross = (o, p, q) => (p[0] - o[0]) * (q[1] - o[1]) - (p[1] - o[1]) * (q[0] - o[0]);
  const d1 = cross(b1, b2, a1), d2 = cross(b1, b2, a2);
  const d3 = cross(a1, a2, b1), d4 = cross(a1, a2, b2);
  if (((d1 > 0 && d2 < 0) || (d1 < 0 && d2 > 0)) && ((d3 > 0 && d4 < 0) || (d3 < 0 && d4 > 0))) return 0;
  return Math.min(
    distPointToSegment(a1, b1, b2), distPointToSegment(a2, b1, b2),
    distPointToSegment(b1, a1, a2), distPointToSegment(b2, a1, a2)
  );
}

const trk = board.tracks || [];
for (let i = 0; i < trk.length; i++) {
  for (let j = i + 1; j < trk.length; j++) {
    const a = trk[i], b = trk[j];
    if (a.layer !== b.layer) continue;
    const centre = segSegDist(a.points[0], a.points[1], b.points[0], b.points[1]);
    const gap = centre - a.width / 2 - b.width / 2;
    if (gap < R.CLEARANCE_MIN.value) {
      add('CLEARANCE_MIN', `${a.id}~${b.id}`,
        `两条 ${a.layer} 走线边到边间距 ${gap.toFixed(3)}mm < 要求 ${R.CLEARANCE_MIN.value}mm` +
        (gap < 0 ? '（实际已重叠/短路）' : ''),
        `${a.points[0][0]},${a.points[0][1]} ~ ${b.points[0][0]},${b.points[0][1]}`,
        `把其中一条平移让出 ≥${R.CLEARANCE_MIN.value}mm 间距；两条同网络可考虑合并为一条粗线`);
    }
  }
}

/* ---------- 8. via to track clearance ---------- */
(board.vias || []).forEach(v => {
  (board.tracks || []).forEach(t => {
    if (t.layer !== 'TOP' && t.layer !== 'BOTTOM') return;
    const centre = distPointToSegment([v.x, v.y], t.points[0], t.points[1]);
    const gap = centre - v.pad / 2 - t.width / 2;
    if (gap < R.VIA_TO_TRACK.value) {
      add('VIA_TO_TRACK', `${v.id}~${t.id}`,
        `过孔焊盘到 ${t.layer} 走线边到边 ${gap.toFixed(3)}mm < 要求 ${R.VIA_TO_TRACK.value}mm`,
        `${v.x},${v.y}`,
        '把走线绕开过孔，或缩小焊盘/孔径；若本来就该连在一起，请用同一网络并接受短接');
    }
  });
});

/* ---------- 9. acute angle between connected tracks ---------- */
const samePt = (a, b, tol = 0.01) => Math.abs(a[0] - b[0]) <= tol && Math.abs(a[1] - b[1]) <= tol;
const trkList = board.tracks || [];
for (let i = 0; i < trkList.length; i++) {
  for (let j = i + 1; j < trkList.length; j++) {
    const a = trkList[i], b = trkList[j];
    if (a.layer !== b.layer) continue;
    for (const [pa, otherA] of [[a.points[0], a.points[1]], [a.points[1], a.points[0]]]) {
      for (const [pb, otherB] of [[b.points[0], b.points[1]], [b.points[1], b.points[0]]]) {
        if (!samePt(pa, pb)) continue;
        const v1 = [otherA[0] - pa[0], otherA[1] - pa[1]];
        const v2 = [otherB[0] - pb[0], otherB[1] - pb[1]];
        const n1 = Math.hypot(...v1), n2 = Math.hypot(...v2);
        if (n1 < 1e-6 || n2 < 1e-6) continue;
        const cos = Math.max(-1, Math.min(1, (v1[0] * v2[0] + v1[1] * v2[1]) / (n1 * n2)));
        const angle = Math.acos(cos) * 180 / Math.PI;
        if (angle < R.ACUTE_ANGLE.value) {
          add('ACUTE_ANGLE', `${a.id}~${b.id}`,
            `两条走线在 (${pa[0]},${pa[1]}) 处夹角 ${angle.toFixed(1)}° < ${R.ACUTE_ANGLE.value}°，形成酸性夹角`,
            `${pa[0]},${pa[1]}`,
            '把拐角改成钝角（≥90° 最稳），或用圆弧过渡，避免蚀刻残铜');
        }
      }
    }
  }
}

/* ---------- summary ---------- */
const errors = issues.filter(i => i.severity === 'error').length;
const warnings = issues.filter(i => i.severity === 'warning').length;
const missingOutline = issues.some(i => i.rule === 'OUTLINE_MISSING');
const report = {
  project: board.project,
  generatedAt: new Date().toISOString(),
  rulesVersion: JSON.parse(fs.readFileSync(rulesFile, 'utf8')).meta.version,
  summary: {
    total: issues.length,
    errors,
    warnings,
    verdict: errors > 0 ? 'BLOCKED' : warnings > 0 ? 'RISKY' : 'PASS',
    verdictText: errors > 0
      ? '存在会导致做不出来或强制加价的问题，建议修改后再下单'
      : warnings > 0
        ? '可以下单，但存在会被工程处理/影响良率的隐患'
        : missingOutline
          ? '几何工艺全部达标；但板框尚未绘制，补上后才能下单'
          : '未发现工艺风险，可以直接打样'
  },
  issues
};

const outDir = path.join(__dirname, '..', 'out');
fs.mkdirSync(outDir, { recursive: true });
const base = path.basename(inputPath, '.json');
fs.writeFileSync(path.join(outDir, `${base}.report.json`), JSON.stringify(report, null, 2));

/* ---------- HTML ---------- */
const color = { error: '#d93025', warning: '#e37400', info: '#1a73e8' };
const esc = s => String(s).replace(/[&<>]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[c]));
const html = `<!DOCTYPE html>
<html lang="zh-CN"><head><meta charset="utf-8">
<title>DFM 预检报告 - ${esc(report.project)}</title>
<style>
body{font-family:-apple-system,"Segoe UI","Microsoft YaHei",sans-serif;background:#f6f7f9;color:#1f2328;margin:0;padding:32px}
.wrap{max-width:880px;margin:0 auto}
h1{font-size:22px;margin:0 0 4px}
.sub{color:#656d76;font-size:13px;margin-bottom:24px}
.summary{display:flex;gap:12px;margin-bottom:24px}
.card{flex:1;background:#fff;border:1px solid #e5e7eb;border-radius:10px;padding:16px}
.card .n{font-size:26px;font-weight:600}
.card .l{font-size:12px;color:#656d76;margin-top:2px}
.verdict{background:#fff;border:1px solid #e5e7eb;border-left:4px solid ${errors ? color.error : warnings ? color.warning : '#1a7f37'};border-radius:10px;padding:14px 16px;margin-bottom:24px}
.issue{background:#fff;border:1px solid #e5e7eb;border-radius:10px;padding:14px 16px;margin-bottom:10px}
.issue h3{margin:0 0 6px;font-size:14px}
.tag{display:inline-block;font-size:11px;padding:1px 7px;border-radius:999px;color:#fff;margin-right:8px;vertical-align:1px}
.meta{font-size:12px;color:#656d76;margin:4px 0}
.fix{font-size:13px;margin-top:8px;padding-top:8px;border-top:1px dashed #e5e7eb}
.fix b{color:#0b6b3a}
</style></head><body><div class="wrap">
<h1>可制造性预检报告</h1>
<div class="sub">工程：${esc(report.project)} ｜ 规则库 v${report.rulesVersion} ｜ ${report.generatedAt.replace('T', ' ').slice(0, 19)}</div>
<div class="summary">
  <div class="card"><div class="n">${report.summary.total}</div><div class="l">问题总数</div></div>
  <div class="card"><div class="n" style="color:${color.error}">${errors}</div><div class="l">阻断级</div></div>
  <div class="card"><div class="n" style="color:${color.warning}">${warnings}</div><div class="l">风险级</div></div>
</div>
<div class="verdict"><b>结论：${esc(report.summary.verdict)}</b> — ${esc(report.summary.verdictText)}</div>
${issues.map(i => `<div class="issue">
  <h3><span class="tag" style="background:${color[i.severity]}">${i.severity === 'error' ? '阻断' : i.severity === 'warning' ? '风险' : '提示'}</span>${esc(i.nickname)} · ${esc(i.item)}</h3>
  <div class="meta">${esc(i.message)}</div>
  <div class="meta">位置：${esc(i.location)}</div>
  <div class="fix"><b>建议：</b>${esc(i.suggestion)}<br><span style="color:#656d76">为什么：${esc(i.why)}</span></div>
</div>`).join('')}
</div></body></html>`;

fs.writeFileSync(path.join(outDir, `${base}.report.html`), html);

console.log(JSON.stringify({
  ok: true,
  project: report.project,
  verdict: report.summary.verdict,
  total: report.summary.total,
  errors,
  warnings,
  json: `out/${base}.report.json`,
  html: `out/${base}.report.html`
}, null, 2));
