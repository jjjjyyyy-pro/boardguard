(function(){
const modal=document.querySelector('.ant-modal');
const el=[...modal.querySelectorAll('input')].filter(i=>i.type==='text')[1];
const setter=Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set;
setter.call(el,'BoardGuard 自动改板助手');
el.dispatchEvent(new Event('input',{bubbles:true}));
el.dispatchEvent(new Event('change',{bubbles:true}));
el.dispatchEvent(new Event('blur',{bubbles:true}));
return el.value+' ('+el.value.length+')';
})()
