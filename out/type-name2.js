(function(){
const modal=document.querySelector('.ant-modal');
const el=[...modal.querySelectorAll('input')].filter(i=>i.type==='text')[1];
el.focus(); el.select();
document.execCommand('insertText', false, 'BoardGuard DFM');
return el.value+' len='+el.value.length;
})()
