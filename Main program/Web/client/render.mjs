import {L} from './preferences.mjs';
import {esc} from './icons.mjs';
import {figureRule} from './pictures.mjs';

let md,ready;
function resource(path) {
    return new Promise((resolve,reject)=>{
        const css=path.endsWith('.css'),el=document.createElement(css?'link':'script');
        if(css){el.rel='stylesheet';el.href=path;}
        else el.src=path;
        el.onload=resolve;
        el.onerror=()=>{el.remove();reject(Error(L('Reader could not load','正文组件加载失败')));};
        document.head.append(el);
    });
}
// Opening a map needs neither a Markdown parser nor the formula engine.
export function loadReader(){
    return ready??=Promise.all([
        window.markdownit||resource('/markdown.js'),window.katex||resource('/katex.min.js'),
        document.querySelector('link[href="/katex.min.css"]')||resource('/katex.min.css')
    ]).catch(error=>{ready=null;throw error;});
}
const formulas=new Map();
function math(source,displayMode) {
    try {
        const tex=source.trim(),key=(displayMode?'D':'I')+tex;
        if(formulas.has(key))return formulas.get(key);
        const html=window.katex.renderToString(tex,{displayMode,trust:false,strict:'ignore',
            maxSize:15,maxExpand:500,throwOnError:true});
        if(tex.length<=1024&&html.length<=8192){
            if(formulas.size>=128)formulas.delete(formulas.keys().next().value);
            formulas.set(key,html);
        }
        return html;
    } catch {
        return '<code class="math-error" title="'+L('Invalid formula','公式语法错误')+'">'+esc(source)+'</code>';
    }
}
function parser() {
    const m=window.markdownit({html:false,linkify:false,breaks:false});
    m.disable('image');
    figureRule(m);
    m.validateLink=url=>/^https?:\/\//i.test(url);
    m.renderer.rules.link_open=(tokens,i,options,env,self)=>{
        tokens[i].attrSet('rel','noopener noreferrer');
        tokens[i].attrSet('target','_blank');
        return self.renderToken(tokens,i,options);
    };
    m.inline.ruler.before('link','knowledge',(state,silent)=>{
        if (!state.src.startsWith('[[',state.pos) || state.linkLevel) return false;
        const match=/^\[\[([\p{L}\p{N}_.:-]{1,96})(?:#([^\]|\n]+))?(?:\|([^\]\n]+))?\]\]/u.exec(state.src.slice(state.pos));
        if (!match) return false;
        if (!silent) state.push('wiki','a',0).meta=match.slice(1);
        state.pos+=match[0].length;
        return true;
    });
    m.renderer.rules.wiki=(tokens,i,opts,env)=>{
        const [id,anchor,label]=tokens[i].meta;
        return `<a data-action="visit" data-id="${esc(id)}" data-anchor="${esc(anchor)}" href="#n/${encodeURIComponent(id)}">${esc(label||env.names.get(id)?.title||id)}</a>`;
    };
    m.inline.ruler.before('escape','formula',(state,silent)=>{
        const start=state.pos;
        const mark=state.src.startsWith('$$',start)?'$$':state.src[start]==='$'?'$':
            state.src.startsWith('\\(',start)?'\\)':state.src.startsWith('\\[',start)?'\\]':null;
        if (!mark) return false;
        let end=start;
        do { end=state.src.indexOf(mark,end+mark.length); } while (end>0 && state.src[end-1]==='\\');
        if (end<=start+mark.length || end>=state.posMax) return false;
        if (!silent) {
            const token=state.push('formula','math',0);
            token.content=state.src.slice(start+mark.length,end);
            token.block=mark==='$$'||mark==='\\]';
        }
        state.pos=end+mark.length;
        return true;
    });
    m.renderer.rules.formula=(tokens,i)=>math(tokens[i].content,tokens[i].block);
    m.renderer.rules.heading_open=(tokens,i,options,env,self)=>{
        tokens[i].attrSet('data-section',tokens[i+1].content);
        return self.renderToken(tokens,i,options);
    };
    return m;
}
export function markdown(source,names,pictures) {
    md??=parser();
    return md.render(source,{names,pictures});
}
