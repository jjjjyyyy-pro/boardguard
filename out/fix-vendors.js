(function(){
const modal = document.querySelector('.ant-modal');
if (!modal) return 'no-modal';
const setVal = (el, v) => {
  const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set;
  setter.call(el, v);
  el.dispatchEvent(new Event('input', { bubbles: true }));
  el.dispatchEvent(new Event('change', { bubbles: true }));
};
const vIn = [...modal.querySelectorAll('input')].filter(i => i.type === 'text' && i.placeholder && i.placeholder.includes('厂商'));
const want = ['智谱 GLM-4-32B', 'DeepSeek V3.2 / chat / reasoner'];
vIn.forEach((el, i) => setVal(el, want[i] || ''));
return vIn.map(i => i.value).join(' | ');
})()
