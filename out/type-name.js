(function(){
const modal=document.querySelector('.ant-modal');
const el=[...modal.querySelectorAll('input')].filter(i=>i.type==='text')[1];
el.focus();
el.select();
document.execCommand('insertText', false, 'BoardGuard 自动改板助手');
el.dispatchEvent(new Event('input',{bubbles:true}));
return el.value+' len='+el.value.length;
})()
