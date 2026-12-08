# BoardGuard — 打样前的自动改板助手

> 参赛话题：#嘉立创EDA AI生态热身赛

在点下单打样之前，把会让你赔钱、返工、被迫加价的问题**查出来、改好、再复查一遍**。

嘉立创EDA（专业版）的 DFM Agent：读真实工程数据 → 13 条工艺规则判定 → 自动执行最小改动 → 二次复核。

| 实测结果 | 数字 |
|---|---|
| 缺陷板检出 | **7 处阻断**（含孔环只剩 0.005mm 的过孔） |
| 自动修复 | 6 个动作，问题 **8 → 1** |
| 测试案例 | **5 个**，`npm test` 全绿 |
| 多模型交叉验证 | 智谱 GLM 7/8、DeepSeek 6/8 与规则表一致 |
| 能力边界 | 板框必须手画、不做自动布线，README 明写 |

支持自然语言下指令：

```bash
node src/agent.js "把不达标的孔环和细线都改到合规"
# → set_line_width 7ed169dc → 0.25mm
# → resize_via     69418970 → 孔 0.3 / 盘 0.6
```

## 长什么样

| 诊断报告（每条都有定位、改法、后果） | 自动修复前后对比 |
|---|---|
| ![报告](docs/img/report.png) | ![对比](docs/img/closed-loop.png) |

[![test](https://github.com/jjjjyyyy-pro/boardguard/actions/workflows/test.yml/badge.svg)](https://github.com/jjjjyyyy-pro/boardguard/actions/workflows/test.yml)

## 演示视频

**在线观看：https://boardguard-demo.app.workbuddy.host/?sharecode=A42HFAQKBB**（1 分 34 秒）

本地文件：`video/BoardGuard-demo-带配音.mp4`，9 个画面，中文配音 + 字幕，
画面里的报告、对比页、多模型表格全部来自真实运行截图。

生成链（全部开源工具）：

| 环节 | 工具 |
|---|---|
| 画面渲染 | 自建 HTML 场景 + 浏览器截图（CDP） |
| 视频编码 | ffmpeg —— GitHub 项目 ffmpeg-installer 的 Windows 构建（npm 包 @ffmpeg-installer/win32-x64） |
| 中文配音 | CosyVoice2（硅基流动 API） |

```bash
npm i @ffmpeg-installer/win32-x64           # 取开源 ffmpeg
cp node_modules/@ffmpeg-installer/win32-x64/ffmpeg.exe vendor/ffmpeg.exe
node video/build.js                          # 渲染 9 个画面并编码
node video/audio.js                          # 合成配音
node video/mux.js                            # 合并成片
```

## 为什么做这个

- 打样一次几十到几百元，返工一次赔时间赔钱，但多数人下单前只跑一次 DRC
- DRC 检查的是"设计规则一致性"，不是"这家工厂能不能做、会不会加价"
- **官方 DFM 只在私有化部署版本可用**：个人版调用 `pcb_Dfm.getDfmRules()` 直接返回
  「DFM 仅在私有化构建可用」——普通用户和中小团队，下单前真的没有工具可查
- 现有开源项目（easyeda-agent、jlcmcp）覆盖的是"从零画板自动化"，
  没有覆盖"画完之后、下单之前的质量关卡"

## 它能做什么（四步闭环）

```
读真实工程  →  逐条判定  →  自动改并回读校验  →  二次复核出对比
   ↑                                                  │
   └──────────────  11 条工艺规则，全部定位到图元  ←────┘
```

## 现状

| 模块 | 状态 |
|---|---|
| 真实 EDA 工程读取（lceda-pro CLI） | ✅ 读回 6 线 / 3 孔，含真实 UUID 与坐标 |
| 规则库（11 条工艺规则） | ✅ 可运行 |
| 真实板子检出 | ✅ 7 处缺陷全命中 |
| **自动修复 + 二次复核** | ✅ 6 个动作修掉 7 个问题（8 → 1） |
| **自然语言改板 Agent** | ✅ 意图 → 计划 → 安全校验 → 执行 → 复查 |
| AI 解释层（DeepSeek） | ✅ 成本等级由规则表决定，模型只负责表达 |
| 测试案例 | ✅ 4 个，`npm test` 全绿 |
| Agent Skill 形态 | ✅ `skill/boardguard-dfm/SKILL.md` |

## 快速开始

```bash
npm test                                   # 五个案例自检，一条命令验证
node tools/pipeline.js                     # 一键全流程：建板→诊断→修复→复核→对比页（需 EDA 运行中）

node src/engine.js cases/from-eda.json     # 规则判定
node src/explain.js out/from-eda.report.json   # 人话报告（需 DeepSeek key）
node src/planner.js cases/from-eda.json    # 生成最小改动方案
node src/agent.js "把孔环都改到合规"        # 自然语言改板
node src/compare.js                        # 修改前后对比
```

输出：`out/<case>.report.json`（机器可读）、`.report.html`（规则报告）、
`.explain.html`（人话报告）、`closed-loop.html`（前后对比）。

## 已验证的真实链路（2026-12-04）

```
lceda-pro CLI (bridge 4.1.123)
  → dmt_Project.openProject / dmt_EditorControl.openDocument
  → pcb_PrimitiveLine.create / pcb_PrimitiveVia.create（画含缺陷的板）
  → pcb_PrimitiveLine.getAll / pcb_PrimitiveVia.getAll（读回 mil 坐标）
  → src/from-eda.js（mil → mm）
  → src/engine.js（规则判定）
  → out/from-eda.report.html
```

实测检出（真实工程 `PCB1`，非构造数据）：

| # | 规则 | 实测值 | 判定 |
|---|---|---|---|
| 1 | 板框有效性 | 0 个顶点 | 阻断 |
| 2-4 | 最小线宽 | 0.1mm < 0.127mm | 阻断 ×3 |
| 5 | 最小过孔孔径 | 0.1524mm < 0.2mm | 阻断 |
| 6-7 | 最小孔环 | 0.023mm / 0.005mm < 0.13mm | 阻断 ×2 |
| 8 | 最小间距 | 两线重叠（-0.02mm） | 阻断 |

### 踩过的坑（写进 README 供他人参考）

- `dmt_Project.createProject` **只建不打开**，必须 `openProject`
- `dmt_Schematic.createSchematic` / `dmt_Pcb.createPcb` **会创建文档但返回 `undefined`**，
  UUID 必须从 `dmt_Pcb.getAllPcbsInfo()` / `dmt_Project.getCurrentProjectInfo()` 的工程树里取
- 任何画布 API 前必须 `dmt_EditorControl.openDocument(pcbUuid)`，否则报
  `Cannot read properties of null (reading 'primitiveId')`
- 空 PCB 没有网络，`pcb_PrimitiveLine.create` 的 `net` 传空字符串即可
- `pcb_Dfm.*` 在个人版返回“DFM 仅在私有化构建可用”——官方 DFM 只卖企业版，这正是本项目的空档

## 架构

```
嘉立创EDA 工程(.eprj3)
        │  lceda-pro invoke（扩展 API 读取几何）
        ▼
  cases/*.json  ← 归一化几何数据（tracks / vias / pads / silkscreen / outline）
        │
        ▼
  src/engine.js  ── rules/dfm-rules.json（工艺能力表）
        │
        ├──► out/*.report.json   机器可读
        └──► out/*.report.html   人话报告
                              │
                              └──► AI 解释层（DeepSeek）：为什么危险 / 怎么改 / 加不加钱
```

## 规则库

数值集中在 `rules/dfm-rules.json`，`verify: true` 的条目必须对照官方工艺能力表核对后再发布。

| 规则 | 级别 | 默认值 | 真实工程验证 |
|---|---|---|---|
| 最小线宽 | 阻断 | 0.127mm | ✅ |
| 最小间距 | 阻断 | 0.127mm | ✅ |
| 最小过孔孔径 | 阻断 | 0.2mm | ✅ |
| 最小孔环 | 阻断 | 0.13mm | ✅ |
| 过孔到走线间距 | 阻断 | 0.2mm | ✅ |
| 铜到板边距离 | 阻断 | 0.2mm | 需板框 |
| 锐角走线 | 风险 | 60° | ✅ |
| 丝印压焊盘 | 风险 | 0.15mm | 需丝印数据 |
| 孔到孔间距 | 风险 | 0.5mm | ✅ |
| 焊盘间距 | 风险 | 0.15mm | ⚠️ 规则已实现，真实板尚未验证 |
| 焊盘环宽 | 阻断 | 0.13mm | ⚠️ 同上 |
| 板框未绘制 | 提示 | —（跳过板边检查） | ✅ |
| 板框不闭合 | 阻断 | ≥3 段 | ✅ |

> 「真实工程验证」这一列是如实标注：焊盘类两条规则引擎已实现并通过合成用例，
> 但演示板里没有焊盘，**还没在真实工程上跑过一次**。宁可标未验证，也不写"全面覆盖"。

## 多模型交叉验证

同一份结论交给多个厂商的模型独立判断「不改直接下单会怎样」，再与规则表比对——
量化一致性，而不是拿几段措辞不同的文字说都挺好。

```
node src/explain.js out/demo.report.json      # 生成结论
node src/multimodel.js out/demo.explain.json  # 多模型验证 → out/multimodel.html
```

实测（缺陷板 8 条）：GLM-4-32B 与规则一致 7/8，DeepSeek-V3.2 6/8，两模型互相一致 5/8。
其中一条分歧暴露了**规则表本身可能偏严**（0.1mm 线宽判「做不出来」，实际更像「需加价」），已列入待优化项。
Qwen 与 Kimi 经聚合平台调用超时，未纳入统计，原因如实记录。详见 [docs/MULTIMODEL.md](docs/MULTIMODEL.md)。

## 测试案例（`npm test` 自动核对）

前三个案例读的是真实 EDA 工程数据，后两个是纯 JSON（无需 EDA 也能验证引擎）。

```bash
npm test
# 案例                                实测              结果
# 缺陷板（真实 EDA 工程）                BLOCKED (7E/0W)  PASS
# 自动修复后回读                        PASS (0E/0W)     PASS
# 合格板（真实 EDA 新工程）              PASS (0E/0W)     PASS
# 内置样例坏板（无需 EDA 环境）           BLOCKED (4E/1W)  PASS
# 焊盘规则用例（合成数据）                BLOCKED (1E/1W)  PASS
```

| 案例 | 构造方式 | 预期 | 用途 |
|---|---|---|---|
| 缺陷板 | 真实工程，3 条 0.1mm 细线 + 两条重叠走线 + 孔 0.1524/环 0.023 + 孔 0.2997/环 0.005 | 7 阻断 | 验证检出能力 |
| 修复后 | 对缺陷板执行 6 个最小改动动作后回读 | 0 阻断 | 验证修复真的有效 |
| 合格板 | 真实新工程，线 0.25 / 间距 0.5 / 孔 0.3 盘 0.6 | 0 阻断 | **验证零误报** |
| 样例坏板 | 纯 JSON，不需要 EDA | 4 阻断 + 1 风险 | 无环境也能验证引擎 |
| 焊盘用例 | 两焊盘间距 0.05mm、插件焊盘环宽 0.05mm | 1 阻断 + 1 风险 | 覆盖焊盘类规则 |

## 闭环复核实测（2026-12-04，真实工程）

```
修改前 8 个问题  →  自动修复 6 个动作  →  修掉 7 个问题  →  剩 1 个需人工（板框）
```

| 动作 | 对象 | 改动 | 依据 |
|---|---|---|---|
| 加宽走线 ×3 | 0.1mm 细线 | → 0.25mm | TRACK_MIN_WIDTH |
| 平移走线 ×1 | Y 20.08 | → 20.427mm | CLEARANCE_MIN |
| 改过孔 ×1 | 孔 0.1524 / 盘 0.198 | → 0.3 / 0.6mm | VIA_MIN_DRILL |
| 改焊盘 ×1 | 盘 0.310 | → 0.6mm | VIA_MIN_ANNULAR_RING |

二次复核结果：最小线间距 0.177mm（≥0.127 PASS）、孔环 0.150mm（≥0.13 PASS）。

**架构上的一条硬规矩**：成本等级（做不出来 / 会加价 / 需确认）由规则表决定，
模型只负责写"为什么危险 / 怎么改 / 不改的后果"三段话。
理由：判定必须可复现可审计，同板两次运行结论必须一致；语言表达才交给模型。

**明确承认的能力边界**：板框缺失无法自动修（扩展 API 未开放 PCB_PrimitivePolyline），
规划器会如实标注"需人工在板框层画闭合外形"，不假装能修。

### 相关命令

```bash
node src/from-eda.js out/build-and-read.result.json      # mil -> mm
node src/engine.js  cases/from-eda.json                  # 规则判定
node src/explain.js out/from-eda.report.json             # AI 解释（需 key）
node src/planner.js cases/from-eda.json                  # 生成最小改动方案
node src/compare.js                                      # 前后对比报告
```

## 目标验收表

| # | 验收项 | 判定方式 | 状态 |
|---|---|---|---|
| 1 | 能读取真实工程的线宽/孔数据 | `invoke` 返回 JSON 与 GUI 对照一致 | ✅ |
| 2 | 缺陷板逐条检出，无误报 | `npm test` 4/4 通过 | ✅ |
| 3 | 正常板 0 阻断告警 | 合格板跑出 PASS（0E/0W） | ✅ |
| 4 | 报告含位置 + 建议 + 风险说明 | 人工阅读 | ✅ 样例 |
| 5 | 一键运行，README 可复现 | `npm test` 一条命令 | ✅ |

## 合规说明

- 本项目为赛事期间新立项开发，未复用任何现有成品代码
- 依赖官方 `lceda-pro` CLI 与公开的工艺能力资料，架构思路参考社区公开项目
- 开发过程持续提交，保留完整记录

## 后续

1. 接入 CLI 抓真实几何（`lceda-pro doc api` 查 API）
2. 补齐 12~15 条规则
3. AI 解释层 + 修复建议
4. 3 个测试案例 + 演示视频
