import {L} from './preferences.mjs';
import {esc} from './icons.mjs';

let md;
function math(source,displayMode) {
    try {
        return window.katex.renderToString(source.trim(),{displayMode,trust:false,strict:'ignore',
            maxSize:15,maxExpand:500,throwOnError:true});
    } catch {
        return '<code class="math-error" title="'+L('Invalid formula','公式语法错误')+'">'+esc(source)+'</code>';
    }
}
function parser() {
    const m=window.markdownit({html:false,linkify:false,breaks:false});
    m.disable('image');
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
export function markdown(source,names) {
    md??=parser();
    return md.render(source,{names});
}
