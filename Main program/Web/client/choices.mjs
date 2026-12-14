import {esc,icon} from './icons.mjs';
import {L} from './preferences.mjs';

// Keep the draft in the calling form. This single chooser exists only while editing a value.
export function choices(button,{label,items,value,exclude,custom=false,multiple=false,maxItems=Infinity,change}) {
    const host=button.closest('dialog');
    host.querySelector('.chooser')?.remove();
    const box=document.createElement('div');
    box.className='chooser';
    box.setAttribute('popover','auto');
    box.setAttribute('role','group');
    box.setAttribute('aria-label',label);
    box.innerHTML=`<div class="choice-search">${icon('search',15)}<input autocomplete="off" aria-label="${esc(label)}" maxlength="${custom||120}" placeholder="${esc(label)}"></div><div class="choice-list"></div>`;
    host.append(box);
    const options=box.lastElementChild,input=box.querySelector('input');
    const selected=new Set(multiple?value:[value]);
    function render() {
        const text=input.value.trim();
        const matching=items.filter(x=>x.toLowerCase().includes(text.toLowerCase()));
        const row=(x,add=false)=>`<button type="button" data-choice="${esc(x)}" aria-pressed="${selected.has(x)}">
            ${add?icon('add',16):''}<span>${esc(x)}</span>${selected.has(x)?icon('check',16):''}</button>`;
        const create=custom&&text&&text!==exclude&&!items.includes(text)&&(!multiple||selected.size<maxItems);
        options.innerHTML=matching.map(x=>row(x)).join('')+(create?row(text,true):'')||
            `<small>${L('No matches. Manage terms in Settings.','没有匹配项，可前往设置管理词条。')}</small>`;
    }
    box.addEventListener('toggle',()=>{if (!box.matches(':popover-open')) box.remove();});
    box.onclick=e=>{
        const option=e.target.closest('[data-choice]');
        if (!option) return;
        const x=option.dataset.choice;
        if (multiple) {
            if (selected.has(x)) selected.delete(x);
            else if (selected.size<maxItems) {
                selected.add(x);
                if (!items.includes(x)) {items.push(x);input.value='';}
            }
            change([...selected]);render();input.focus();
        } else {box.hidePopover();change(x);}
    };
    box.onkeydown=e=>{
        if (e.key==='Enter') {
            e.preventDefault();e.stopPropagation();
            if (e.target===input) {
                const exact=[...options.children].find(o=>o.dataset.choice===input.value.trim());
                (exact||options.querySelector('button'))?.click();
            } else e.target.click();
        }
        if (e.key==='ArrowDown'||e.key==='ArrowUp') {
            e.preventDefault();
            const next=e.key==='ArrowDown'?(e.target===input?options.firstElementChild:e.target.nextElementSibling):e.target.previousElementSibling;
            (next||input).focus();
        }
    };
    input.oninput=e=>{e.stopPropagation();render();};
    render();
    const pos=button.getBoundingClientRect();
    box.showPopover();
    box.style.left=Math.max(6,Math.min(pos.left,innerWidth-box.offsetWidth-10))+'px';
    box.style.top=(pos.bottom+292<innerHeight?pos.bottom+5:Math.max(8,pos.top-292))+'px';
    input.focus();
}
