# BoardGuard — 打样前可制造性预检 Agent

> 在点“下单”之前，先把会让你赔钱、返工、被迫加价的问题挑出来。

嘉立创EDA（专业版）的 AI 助手。读取真实工程数据，对照嘉立创工艺能力表做规则检查，
输出一份**非工程师也能看懂**的中文诊断报告：哪里有问题、为什么危险、改哪个参数。

## 为什么做这个

- 打样一次几十到几百元，返工一次赔时间赔钱，但多数人下单前只跑一次 DRC
- DRC 检查的是“设计规则”，不是“工厂能不能做、会不会加价”
- 现有开源项目（easyeda-agent、jlcmcp）覆盖的是“画板自动化”，没有覆盖“下单前风险预检”

## 现状

| 模块 | 状态 |
|---|---|
| 规则引擎（8 条工艺规则 + 线间距检查） | ✅ 可运行 |
| 样例板检出（4 类缺陷） | ✅ 已通过 |
| **真实 EDA 工程读取（lceda-pro CLI）** | ✅ **已打通，读回 6 线 / 3 孔** |
| **真实板子检出（7 处缺陷全命中）** | ✅ **已通过** |
| **自动修复规划 + 二次复核（8 → 1）** | ✅ **已通过（6 个动作修掉 7 个问题）** |
| HTML 报告 | ✅ 已生成 |
| AI 解释层（DeepSeek） | ✅ 已接入（成本等级由规则表决定，模型只负责表达） |

## 快速开始

```bash
# 方式 A：跑内置样例
node src/engine.js cases/sample-bad-board.json

# 方式 B：跑从真实 EDA 工程读回的数据
node src/from-eda.js                                   # mil -> mm 归一化
node src/engine.js cases/from-eda.json                 # 出报告

# 方式 C：Windows 双击 bin/run-step7.cmd（在运行中的 EDA 里画板并回读）
```

输出：`out/<case>.report.json`（机器可读）与 `out/<case>.report.html`（人话报告）。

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

| 规则 | 级别 | 默认值 |
|---|---|---|
| 最小线宽 | 阻断 | 0.127mm |
| 最小间距 | 阻断 | 0.127mm |
| 最小过孔孔径 | 阻断 | 0.2mm |
| 最小孔环 | 阻断 | 0.13mm |
| 铜到板边距离 | 阻断 | 0.2mm |
| 丝印压焊盘 | 风险 | 0.15mm |
| 孔到孔间距 | 风险 | 0.5mm |
| 板框未绘制 | 提示 | —（跳过板边检查） |
| 板框不闭合 | 阻断 | ≥3 段 |

## 测试案例（`npm test` 自动核对）

四个案例的输入都是**真实 EDA 工程读回的几何**（最后一个除外，用于无 EDA 环境验证）。

```bash
npm test
# 案例                                实测              结果
# 缺陷板（真实 EDA 工程）                BLOCKED (7E/0W)  PASS
# 自动修复后回读                        PASS (0E/0W)     PASS
# 合格板（真实 EDA 新工程）              PASS (0E/0W)     PASS
# 内置样例坏板（无需 EDA 环境）           BLOCKED (4E/1W)  PASS
```

| 案例 | 构造方式 | 预期 | 用途 |
|---|---|---|---|
| 缺陷板 | 真实工程，3 条 0.1mm 细线 + 两条重叠走线 + 孔 0.1524/环 0.023 + 孔 0.2997/环 0.005 | 7 阻断 | 验证检出能力 |
| 修复后 | 对缺陷板执行 6 个最小改动动作后回读 | 0 阻断 | 验证修复真的有效 |
| 合格板 | 真实新工程，线 0.25 / 间距 0.5 / 孔 0.3 盘 0.6 | 0 阻断 | **验证零误报** |
| 样例坏板 | 纯 JSON，不需要 EDA | 4 阻断 + 1 风险 | 无环境也能验证引擎 |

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
