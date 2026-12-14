// Templates store cursor stops only here. No placeholders enter Markdown or the preview.
const greek='alpha beta gamma delta epsilon varepsilon zeta eta theta vartheta iota kappa varkappa lambda mu nu xi pi varpi rho varrho sigma varsigma tau upsilon phi varphi chi psi omega Gamma Delta Theta Lambda Xi Pi Sigma Upsilon Phi Psi Omega';
const templates=[
    'frac{@}{@}','sqrt{@}','sum_{@}^{@}','int','int_{@}^{@}','lim_{@}','prod_{@}^{@}',
    'dfrac{@}{@}','tfrac{@}{@}','mod{@}','pmod{@}','binom{@}{@}','sqrt[@]{@}','partial','nabla','infty',
    'vec{@}','hat{@}','bar{@}','dot{@}','ddot{@}','tilde{@}','overline{@}','underline{@}',
    'widehat{@}','widetilde{@}','overrightarrow{@}','overbrace{@}^{@}','underbrace{@}_{@}',
    'mathbf{@}','mathrm{@}','mathcal{@}','mathbb{@}','mathit{@}','mathsf{@}','boldsymbol{@}',
    'text{@}','operatorname{@}','overset{@}{@}','underset{@}{@}','boxed{@}',
    'left(@\\right)','left[@\\right]','left\\{@\\right\\}','left|@\\right|','left\\|@\\right\\|',
    'left\\langle @\\right\\rangle',
    'begin{pmatrix}@ & @ \\\\ @ & @\\end{pmatrix}','begin{bmatrix}@ & @ \\\\ @ & @\\end{bmatrix}',
    'begin{cases}@ & @ \\\\ @ & @\\end{cases}','begin{aligned}@ &= @ \\\\ @ &= @\\end{aligned}'
];
const symbols=`sin cos tan cot sec csc arcsin arccos arctan sinh cosh tanh coth exp log ln lg
    min max arg det dim ker deg gcd inf sup limsup liminf bmod
    iint iiint oint oiint oiiint coprod bigcup bigcap bigoplus bigotimes
    cdot cdots ldots vdots ddots dots times div pm mp ast star circ bullet
    oplus otimes odot wedge vee land lor neg forall exists nexists emptyset varnothing
    in notin ni subset subseteq supset supseteq subsetneq supsetneq cap cup setminus
    le leq ge geq neq ne approx equiv sim simeq cong propto ll gg prec succ parallel perp
    to mapsto rightarrow leftarrow leftrightarrow Rightarrow Leftarrow Leftrightarrow
    longrightarrow longleftarrow Longrightarrow Longleftrightarrow implies iff uparrow downarrow
    therefore because angle triangle square hbar ell Re Im aleph wp dagger ddagger
    lfloor rfloor lceil rceil langle rangle lvert rvert lVert rVert mid vert Vert
    quad qquad space prime top bot vdash models`;
const entries=[...templates,...greek.split(' '),...symbols.split(/\s+/)].map(s=>{
    const template='\\'+s,code=template.replaceAll('@','');
    const name=s.match(/^[a-z]+/i)[0];
    const key=name==='begin'?s.split(/[{}]/)[1]:name;
    return {template,code,name,key,lower:key.toLowerCase()};
});
const standalone=new Set([...greek.split(' '),'frac','dfrac','tfrac','sqrt','binom','nabla','infty','hbar','partial','mathbb','mathbf','mathcal','pmatrix','bmatrix']);

// Follow the four formula delimiters used by render.mjs. Skip Markdown examples and escaped markers.
function context(text,at) {
    let fence='',ticks='',close='',start=0;
    const tokens=/^ {0,3}(`{3,}|~{3,})[^\n]*|`+|\\[\\`$()[\]]|\${1,2}|\n[ \t]*\n/gm;
    const prefix=text.slice(0,at);
    // Inline math and code end at paragraph breaks. Fenced examples can span paragraphs.
    if(!prefix.includes('```')&&!prefix.includes('~~~'))tokens.lastIndex=prefix.lastIndexOf('\n\n')+1;
    for(let match;(match=tokens.exec(prefix));) {
        const [token,block]=match;
        if (block) {
            if (!fence) fence=block;
            else if(block.startsWith(fence)&&token.trim()===block) fence='';
            ticks=close='';
        } else if (fence) continue;
        else if (token[0]==='\n') ticks=close='';
        else if (close) {if(token===close) close='';}
        else if (token[0]==='`') {if(!ticks||ticks===token)ticks=ticks?'':token;}
        else if (!ticks) {
            if(token==='$'||token==='$$') close=token;
            if(token==='\\(') close='\\)';
            if(token==='\\[') close='\\]';
            if(close) start=tokens.lastIndex;
        }
    }
    return {code:!!(fence||ticks),close,start};
}

export function suggest(text,at,manual=false) {
    if (/[a-z]/i.test(text[at]||'')) return;
    const [,slash,word]=/(\\?)([a-z]*)$/i.exec(text.slice(Math.max(0,at-40),at));
    if(!manual&&!slash&&word.length<2) return;
    const start=at-slash.length-word.length;
    let i=start;
    while(i&&text[i-1]==='\\') i--;
    if((start-i)%2)return;
    const lower=word.toLowerCase();
    const matches=entries.filter(e=>e.lower.startsWith(lower)||e.name==='begin'&&'begin'.startsWith(lower));
    if(!matches.length)return;
    const mode=context(text,start),line=text.slice(text.lastIndexOf('\n',start-1)+1,start);
    if(mode.code||/\[\[[^\]]*$/.test(line)||/(?:^|\s)[A-Za-z]:(?:\\[^\s]*)?$/.test(line))return;
    if(!slash&&!manual) {
        if(!mode.close&&!/^\s*\\[a-z]/i.test(line)&&
            (!standalone.has(word)||line.trim()&&!/[=+^_*/(<>{-]\s*$/.test(line)))return;
        if(/\\(?:text|operatorname)\{[^{}]*$/.test(line)) return;
    }
    const rank=e=>e.key===word?0:e.key.startsWith(word)?1:e.lower===lower?2:3;
    matches.sort((a,b)=>rank(a)-rank(b));
    // Completing a command in front of existing arguments should not insert another pair.
    const reuse=/^[{[_^]/.test(text[at]||'');
    const items=reuse?[...new Set(matches.map(e=>'\\'+e.name))].map(code=>({code,template:code})):matches;
    return {start,at,items};
}

export function missingBrackets(text,at) {
    const {close,start,code}=context(text,at);
    if(code)return '';
    const body=text.slice(close?start:text.lastIndexOf('\n',at-1)+1,at);
    if(!close&&!/^\s*\\[a-z]/i.test(body))return '';
    if(!body.trim()||/[,;=+\-*/\\]\s*$|\\(?:begin|end|text)\b/.test(body)) return '';
    const tail=text.slice(at).trimStart();
    if(tail&&(!close||!tail.startsWith(close)))return '';
    const pairs={'(':')','[':']','{':'}','\\{':'\\}','\\langle':'\\rangle','|':'|','\\|':'\\|'},stack=[];
    for(const [,side,token] of body.matchAll(/(?:\\(left|right)\s*)?(\\[{}|]|\\[lr]angle\b|[()[\]{}|])|\\./g)){
        if(!token||(!side&&(token.length>1||token==='|')))continue;
        if(side!=='right'&&pairs[token])stack.push((side?'\\right':'')+pairs[token]);
        else if(stack.pop()!==((side?'\\right':'')+token))return '';
    }
    return stack.reverse().join('');
}

// A completed display block must not gain a blank Markdown paragraph before its closing $$.
export function bracketEdit(text,at) {
    const before=text.slice(Math.max(0,at-80),at).match(/(?:\n[ \t]*)?(?:\$\$?|\\[)\]])$/)?.[0]||'';
    const start=at-before.length;
    const missing=missingBrackets(text,start);
    if(!missing)return;
    const end=before||text.slice(at).match(/^(?:[ \t]*\n[ \t]*)?(?:\$\$?|\\[)\]])/)?.[0]||'';
    return {start,end:start+end.length,value:missing+end+'\n'};
}

// Only render one page. These previews use the fixed catalog, never user-supplied TeX.
function preview(item) {
    if(item.html!==undefined)return item.html;
    let i=0;
    const sample=item.template.replaceAll('@',()=>'abcd'[i++]);
    try {
        return item.html=window.katex.renderToString(sample,{trust:false,strict:'ignore',output:'html'});
    } catch {return item.html='';}
}

export function attachLatex(box,config,L) {
    const menu=document.createElement('div'),mirror=document.createElement('div');
    menu.className='tex-menu';
    menu.hidden=true;
    mirror.className='tex-mirror';
    mirror.setAttribute('aria-hidden','true');
    box.form.append(mirror,menu);
    box.setAttribute('aria-autocomplete','list');
    let match,pageSize,selected,anchor,editing=false,composing=false;
    let stops=[],step=0,length=box.textLength;
    function hide() {
        match=null;
        menu.hidden=true;
        box.removeAttribute('aria-activedescendant');
        box.removeAttribute('aria-controls');
        window.removeEventListener('resize',hide);
    }
    function position() {
        if(!match)return;
        const rect=box.getBoundingClientRect();
        const x=rect.left+anchor.x-box.scrollLeft,y=rect.top+anchor.y-box.scrollTop;
        const bottom=Math.min(innerHeight,rect.bottom);
        if(y<rect.top-2||y>bottom)return hide();
        const width=menu.offsetWidth,height=menu.offsetHeight;
        menu.style.left=Math.max(6,Math.min(x-12,innerWidth-width-6))+'px';
        const top=y+anchor.line+3;
        menu.style.top=Math.max(5,top+height<innerHeight-4?top:y-height-4)+'px';
    }
    function locate() {
        // A textarea has no DOM range for its caret. Mirror the shorter side when near the end.
        const text=box.value,at=match.at,line=text.lastIndexOf('\n',at-1)+1;
        const style=getComputedStyle(box),leading=parseFloat(style.lineHeight);
        const bottom=box.scrollHeight>box.clientHeight&&line>text.length-at;
        mirror.style.width=box.clientWidth+'px';
        mirror.style.font=style.font;
        mirror.style.padding=style.padding;
        const marker=document.createElement('span');
        marker.textContent='\u200b';
        mirror.replaceChildren(text.slice(bottom?line:0,at),marker,bottom?text.slice(at):'');
        const base=bottom?box.scrollHeight-mirror.offsetHeight:0;
        anchor={x:marker.offsetLeft,y:marker.offsetTop+base,line:leading};
        mirror.replaceChildren();
        pageSize=Math.max(1,Math.min(6,Math.floor((innerHeight/2-58)/38)));
    }
    function paint() {
        const {items}=match,first=selected-selected%pageSize;
        const pages=Math.ceil(items.length/pageSize);
        const rows=items.slice(first,first+pageSize).map((item,i)=>`<button type="button" role="option" tabindex="-1"
            id="tex-${first+i}" data-index="${first+i}" aria-selected="${selected===first+i}">
            <span aria-hidden="true">${preview(item)}</span><code title="${item.code}">${item.name==='begin'?'\\begin{'+item.key+'}':item.code}</code></button>`).join('');
        menu.innerHTML=`<div id="tex-options" role="listbox" aria-label="${L('LaTeX commands','LaTeX 命令')}">${rows}</div>`+
            (pages>1?`<div class="tex-pages"><button type="button" tabindex="-1" data-dir="-1" aria-label="${L('Previous page','上一页')}" title="Page Up">‹</button>
            <small>${first/pageSize+1} / ${pages}</small><button type="button" tabindex="-1" data-dir="1" aria-label="${L('Next page','下一页')}" title="Page Down">›</button></div>`:'');
        box.setAttribute('aria-controls','tex-options');
        box.setAttribute('aria-activedescendant','tex-'+selected);
        menu.hidden=false;
        position();
    }
    function show(manual=false) {
        hide();
        if(composing||box.selectionStart!==box.selectionEnd||box!==document.activeElement)return;
        match=suggest(box.value,box.selectionStart,manual);
        if(!match)return;
        selected=0;
        locate();
        paint();
        if(match)window.addEventListener('resize',hide);
    }
    function move(dir,page=false) {
        const count=match.items.length;
        if(page&&count>pageSize) {
            const pages=Math.ceil(count/pageSize);
            selected=((Math.floor(selected/pageSize)+dir+pages)%pages)*pageSize;
        } else selected=(selected+dir+count)%count;
        paint();
    }
    function track() {
        const delta=box.textLength-length;
        length=box.textLength;
        if(!stops.length)return;
        if(box.selectionStart<stops[step]||box.selectionStart>stops[step+1]+delta)stops=[];
        for(let i=step+1;i<stops.length;i++)stops[i]+=delta;
    }
    function write(start,end,code,slots=[]) {
        hide();
        editing=true;
        try {
            box.focus();
            box.setSelectionRange(start,end);
            // Chromium's native edit preserves Ctrl+Z and emits the same input event as typing.
            if(!document.execCommand?.('insertText',false,code)) {
                box.setRangeText(code,start,end,'end');
                box.dispatchEvent(new Event('input',{bubbles:true}));
            }
            track();
            if(slots.length) {
                stops=[...slots.map(n=>start+n),start+code.length,...stops.slice(step+1)];
                step=0;
                box.setSelectionRange(stops[0],stops[0]);
            }
        } finally {editing=false;}
    }
    function accept(index) {
        const {items,start,at}=match,item=items[index];
        if(box.selectionStart!==at||box.selectionEnd!==at)return hide();
        const slots=Array.from(item.template.matchAll(/@/g),(m,i)=>m.index-i);
        if(box.value.slice(start,at)===item.code)return hide();
        write(start,at,item.code,slots);
    }
    menu.onmousedown=e=>e.preventDefault();
    menu.onclick=e=>{
        const b=e.target.closest('button');
        if(!b||!match)return;
        if(b.dataset.dir)move(+b.dataset.dir,true);
        else accept(+b.dataset.index);
    };
    box.addEventListener('compositionstart',()=>{composing=true;hide();});
    box.addEventListener('compositionend',()=>{composing=false;});
    box.addEventListener('blur',hide);
    box.addEventListener('pointerdown',()=>{hide();stops=[];});
    box.addEventListener('scroll',position);
    box.addEventListener('selectionchange',()=>{
        if(match&&(box.selectionStart!==match.at||box.selectionEnd!==match.at))hide();
    });
    box.addEventListener('input',e=>{
        if(editing)return;
        if(e.inputType?.startsWith('history')||!e.inputType)stops=[];
        track();
        if(!config.latexHints||e.isComposing||!['insertText','deleteContentBackward'].includes(e.inputType))return hide();
        show();
    });
    box.addEventListener('keydown',e=>{
        if(composing||e.isComposing||e.keyCode===229)return;
        const key=e.key;
        if(e.ctrlKey&&e.code==='Space'){e.preventDefault();return show(true);}
        if(e.ctrlKey||e.metaKey||e.altKey)return hide();
        if(match&&!e.shiftKey) {
            if(['ArrowUp','ArrowDown','PageUp','PageDown','Enter','Tab','Escape'].includes(key)){
                e.preventDefault();
                if(key==='Escape')return hide();
                if(key==='Enter'||key==='Tab')return accept(selected);
                return move(key.endsWith('Up')?-1:1,key.startsWith('Page'));
            }
        }
        if(key==='Tab'&&stops.length&&box.selectionStart===box.selectionEnd) {
            const next=step+(e.shiftKey?-1:1);
            if(next>=0&&next<stops.length&&box.selectionStart>=stops[step]&&box.selectionStart<=stops[step+1]){
                e.preventDefault();
                hide();
                step=next;
                box.setSelectionRange(stops[step],stops[step]);
                if(step===stops.length-1)stops=[];
                return;
            }
        }
        if(key==='Enter'&&!e.shiftKey&&config.latexBrackets&&box.selectionStart===box.selectionEnd) {
            const edit=bracketEdit(box.value,box.selectionStart);
            if(edit){e.preventDefault();write(edit.start,edit.end,edit.value);}
        }
        if(key==='Escape'||key==='Enter'||key==='Tab'||key.startsWith('Arrow'))hide();
    });
    box.form.querySelector('[data-action=math]').onclick=e=>{
        e.stopPropagation();
        const start=box.selectionStart,end=box.selectionEnd,value=box.value;
        const selected=value.slice(start,end);
        stops=[];
        if(start===end&&context(value,start).close){box.focus();return show(true);}
        const block=selected.includes('\n')||!selected&&(!start||value[start-1]==='\n')&&(!value[end]||value[end]==='\n');
        const open=block?'$$\n':'$',close=block?'\n$$':'$';
        write(start,end,open+selected+close,selected?[]:[open.length]);
    };
}
