---
name: boardguard-dfm
description: 打样前可制造性预检。读取嘉立创EDA（专业版）当前工程的真实几何数据，对照工艺能力表判定线宽/间距/孔径/孔环/板边等风险，输出中文诊断报告、最小改动修复方案，并支持改后二次复核。触发词：DFM、可制造性、能不能打样、会不会加价、下单前检查、孔环、线宽不够、板子做不出来。
---

# BoardGuard 可制造性预检 Skill

## 什么时候用

用户在**下单打样之前**想确认这块板能不能做、会不会被工厂拒单或加价；
或者已知某些参数偏小（线宽、间距、孔径、孔环），想看具体差多少、怎么改。

## 前置条件

- 本机已安装嘉立创EDA 专业版（4.1.60+），且客户端正在运行
- CLI 路径写在 `bin/config.json` 的 `cli` 字段
- 需要用 `invoke --ext-uuid eda` 才能读写工程（外部交互权限）

## 标准流程（四步，逐步确认）

### 1. 读取当前工程几何

```bash
node tools/run.js tools/build-and-read.js     # 会在编辑器里建演示板并回读
```

若是检查**用户已有的工程**，不要跑上面这条（它会新建板子）。改用只读方式：

```bash
node tools/run.js tools/read-only.js          # 只读当前打开的 PCB，不修改任何内容
node src/from-eda.js out/read-only.result.json cases/current.json
```

**判断标准**：`cases/current.json` 里 `tracks` + `vias` 数量 > 0，说明读到了真实数据。
如果为 0，向用户确认：EDA 里是否已打开 PCB 文档（只有打开文档，画布 API 才可用）。

### 2. 规则判定

```bash
node src/engine.js cases/current.json
```

输出 `out/<case>.report.json`。看 `summary.verdict`：

| verdict | 含义 | 下一步 |
|---|---|---|
| BLOCKED | 有阻断级问题，做不出来或必加价 | 必须给修复建议 |
| RISKY | 能做，但有隐患 | 提示并说明后果 |
| PASS | 未发现工艺风险 | 告知可下单（注意看是否缺板框） |

### 3. 翻译成人话

```bash
node src/explain.js out/<case>.report.json
```

输出 `out/<case>.explain.html`。**这一步的产物才是给用户看的**，
`report.json` 是给程序看的。给用户讲结论时优先引用 `cost.text`（不改会怎样）。

### 4. 需要修的话，生成并执行最小改动方案

```bash
node src/planner.js cases/current.json         # 生成 out/fix-plan.json
node tools/run.js tools/_apply-fix.gen.js      # 在编辑器里执行（会真的改板）
node src/from-eda.js out/_apply-fix.gen.result.json cases/after.json
node src/compare.js out/<case>.explain.json out/after.report.explain.json
```

**执行前必须向用户确认**：这一步会真的修改工程里的图元。
把 `fix-plan.json` 里的动作列表展示给用户，得到同意后再执行。

## 自然语言改板（Agent 入口）

用户不想说参数、只想说需求时，用这个：

```bash
node src/agent.js "把不达标的孔环和细线都改到合规" cases/current.json
node src/agent.js "电源线加粗到 0.5mm" cases/current.json
```

内部是一条完整的 Agent 回路：**理解意图 → 读现状 → 产出操作计划 → 本地安全校验 → 生成可执行脚本**。

三条护栏（模型说了不算，本地校验说了算）：

1. 图元 id 必须是板子上真实存在的，模型编造的 id 会被拒
2. 取值不许卡在工艺下限上：默认按推荐值给（线宽 0.25 / 孔径 0.3 / 孔环 0.15），
   低于下限的会被自动抬到下限并记录在 `safetyNotes`
3. 单次位移超过 50mm、线宽超过 5mm 这类明显理解错误的操作直接拒绝

执行前把 `out/nl-plan.json` 里的操作列表给用户看，得到确认再跑 `bin/run-nl.cmd`。

## 硬规矩（不要违反）

1. **成本等级由规则表决定，不要让模型自己判断**。等级只取四个值：
   `blocked`（做不出来）、`extra`（需加价）、`confirm`（需工程确认）、`none`。
   理由：判定必须可复现，同一块板两次结论必须一致。
2. **不要承诺自动修板框**。扩展 API 没有开放 `PCB_PrimitivePolyline`，
   板框只能在编辑器里手工画。遇到缺板框，如实说"需要你手动画一圈闭合外形"。
3. **只认读回来的真实值，不做假设**。EDA 会对输入取整
   （例如填 0.15mm 的孔，实际存成 0.1524mm），报告里必须用实测值。
4. **没有数据就不要编**。焊盘、丝印目前读不到时，明确说"本版本不检查焊盘/丝印"，
   不要给一个"看起来检查过"的结论。

## 常见问题的回答口径

| 用户问 | 怎么答 |
|---|---|
| 这板能打吗 | 引用 verdict + 阻断数量 + 最致命的那一条是什么 |
| 会加钱吗 | 引用 `cost.level`：blocked/extra 就是会，confirm 视工程而定 |
| 帮我改好 | 先展示 fix-plan，说明会真的改板，得到同意再执行 |
| 官方不是有 DFM 吗 | 官方 DFM 仅私有化构建可用，个人版调用直接返回不可用 |

## 当前能力边界（如实告知，不要夸大）

- ✅ 走线宽度、线间距、过孔孔径、孔环、过孔到走线、锐角、板边距（有板框时）
- ⚠️ 焊盘、丝印、阻焊桥：几何读取接口未验证通过，本版本不检查
- ❌ 板框绘制：API 不提供，必须手工画
- ❌ 叠层/阻抗：只读取叠层厚度，不做阻抗计算
