(function(){
const P = {"name":"BoardGuard｜打样前 DFM 预检与自动改板助手","repo":"https://github.com/jjjjyyyy-pro/boardguard","video":"https://boardguard-demo.app.workbuddy.host/?sharecode=A42HFAQKBB","brief":"【完成情况：核心闭环已跑通，全部结论可复现】\n\n一、立项目标与完成度\n\n1. 读取真实工程数据（100%）\n通过 lceda-pro CLI 的扩展接口，在编辑器会话内读取当前 PCB 的真实几何：\n线宽、所在层、起止坐标、过孔孔径与环径、叠层厚度。已实测读回 6 条走线、3 个过孔，\n含真实 UUID 与坐标。所有数值以读回值为准——例如输入 0.15mm 的孔，EDA 实际存为\n0.1524mm，报告里用的是 0.1524mm，不做任何假设。\n\n2. 工艺规则判定（13 条）\n覆盖最小线宽、最小间距、过孔孔径、孔环、过孔到走线间距、铜到板边距离、锐角走线、\n丝印压焊盘、孔到孔间距、焊盘间距、焊盘环宽、板框有效性等。\n每条问题定位到具体图元 ID 与坐标，不给笼统分数。\n其中焊盘类两条规则引擎已实现并通过合成用例，但尚未在真实工程上验证，README 中已如实标注。\n\n3. 人话诊断（已完成）\n规则判定后经模型生成三段式说明：为什么危险 / 怎么改 / 不改会怎样，\n并按「做不出来 / 需加价 / 需确认 / 无影响」四级量化成本影响。\n成本等级由规则表决定、不由模型自由判断，保证同一块板两次运行结论一致。\n\n4. 自动修复 + 二次复核（已完成）\n在真实工程上实测：一块含 7 处缺陷的板，自动生成 6 个最小改动动作\n（3 条线加宽至 0.25mm、1 条线平移让出间距、1 个过孔改孔径、1 个焊盘加大），\n每步改完立即回读校验，再重新扫描：问题从 8 个降到 1 个，\n剩余 1 项为板框缺失——扩展接口未开放板框绘制，工具如实提示需人工补画，不假装能修。\n\n5. 自然语言改板（已完成）\n用户可用自然语言下达需求（如\"把不达标的孔环和细线都改到合规\"），\n模型将需求翻译为图元操作计划，再由本地安全校验拦截越界/编造/量级异常的操作后执行。\n设计原则：模型负责\"想改什么\"，数值下限由规则表兜底。\n\n6. 测试案例（5 个，一条命令复现）\nnpm test 自动核对：缺陷板 7 阻断、修复后 0 阻断、合格板 0 阻断、内置样例坏板、焊盘用例，\n全部按预期通过。前三个案例的数据来自真实 EDA 工程读回。\n\n二、已验证的模型厂商\n智谱 GLM-4-32B、DeepSeek-V3.2、DeepSeek 官方 chat/reasoner。\n用同一份 DFM 结论做交叉验证：让每个模型独立判断\"客户坚持不改会怎样\"，\n再与规则表比对。实测 GLM 与规则一致 7/8、DeepSeek 6/8，\n其中一条分歧暴露出规则表本身对 0.1mm 线宽判定偏严，已列入优化项并写入文档。\n\n三、能力边界（写在 README 里，不回避）\n· 走线与过孔类问题：能查、能自动改\n· 焊盘类：规则已实现，真实板尚未验证\n· 板框：接口不支持绘制，必须手工画\n· 不做自动布局布线；不做阻抗计算\n\n四、复现方式\ngit clone 后 npm test 即可跑通 5 个案例；有 EDA 环境时 node tools/pipeline.js\n可一键跑完\"建板→诊断→修复→复核→对比页\"全流程。","vendors":["智谱（GLM-4-32B）","DeepSeek（DeepSeek-V3.2 / chat / reasoner）"]};
const setVal = (el, v) => {
  const proto = el.tagName === 'TEXTAREA' ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
  const setter = Object.getOwnPropertyDescriptor(proto, 'value').set;
  setter.call(el, v);
  el.dispatchEvent(new Event('input', { bubbles: true }));
  el.dispatchEvent(new Event('change', { bubbles: true }));
  el.dispatchEvent(new Event('blur', { bubbles: true }));
};
const modal = document.querySelector('.ant-modal');
if (!modal) return 'no-modal';
const inputs = [...modal.querySelectorAll('input')].filter(i => i.type === 'text');
const ta = modal.querySelector('textarea');
const done = [];
if (inputs[1]) { setVal(inputs[1], P.name); done.push('name'); }
if (inputs[2]) { setVal(inputs[2], P.repo); done.push('repo'); }
if (inputs[3]) { setVal(inputs[3], P.video); done.push('video'); }
if (ta) { setVal(ta, P.brief); done.push('brief'); }
const vIn = inputs.slice(4).filter(i => i.placeholder && i.placeholder.includes('厂商'));
P.vendors.forEach((v, i) => { if (vIn[i]) { setVal(vIn[i], v); done.push('vendor'+i); } });
return done.join(',');
})()