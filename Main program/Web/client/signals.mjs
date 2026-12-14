import {btn,esc,icon} from './icons.mjs';
import {L} from './preferences.mjs';

const methods=()=>({
    '':L('All methods','全部方法'),interfaces:L('Shared interfaces','共享接口'),
    context:L('Parent context','上层背景'),analogy:L('Structural analogy','结构类比')
});
const status=lead=>lead.tentative?L('Tentative','弱线索'):(lead.repeated||lead.alignment?.repeated)?L('Repeated pattern','重复模式'):L('For review','待核查');
const count=lead=>lead.support+' '+({
    interfaces:L('interfaces','个接口'),context:L('outside links','条外围关系'),analogy:L('branches','个分支')
})[lead.method];
const select=(name,label,items,value)=>`<select id="${name}" aria-label="${label}" title="${label}">${Object.entries(items)
    .map(([k,v])=>`<option value="${k}" ${k===value?'selected':''}>${v}</option>`).join('')}</select>`;

export function potentialLinks({map,api,modal,link,title}) {
    let current;
    const size=({result,tab})=>tab.signalWeak?result.items.length:result.items.filter(r=>!r.tentative).length;
    function sync(tab,graph,id,options) {
        const panel=document.querySelector('#signals');
        if (!panel||!tab.signals||!document.querySelector('[data-action=signals]')||!id) {
            current=null;
            map.hint(null);
            if (panel) {
                panel.hidden=!tab.signals||!document.querySelector('[data-action=signals]');
                panel.textContent=L('Select a node to explore potential links.','选择节点，探索潜在联系。');
            }
            return;
        }
        const {signalMethod:method='',signalScale:scale=''}=tab;
        const args={...options,id,includeWeak:true,limit:12};
        if (method) args.method=method;
        if (scale) Object.assign(args,{round:graph.round,destinationRound:graph.destinationRound});
        panel.hidden=false;
        const key=JSON.stringify(args);
        if (current?.graph===graph&&current.key===key&&current.tab===tab) return render();
        map.hint(null);
        const request=current={tab,graph,key,index:0};
        render();
        api('hypotheses',args).then(result=>{
            if (request!==current) return;
            request.result=result;
            render();
        }).catch(error=>{
            if (request!==current) return;
            current=null;
            map.hint(null);
            const box=document.querySelector('#signals');
            if (box) box.textContent=error.message;
        });
    }
    function render() {
        const panel=document.querySelector('#signals');
        if (!panel) return;
        const {result,tab,index,graph}=current;
        const weak=result?.items.filter(row=>row.tentative).length;
        const length=result&&size(current);
        const item=length?result.items[index]:null;
        const focus=panel.contains(document.activeElement)?document.activeElement:null;
        const marked=map.hint(item)??[0,0];
        const label=L('Observation scales','观察尺度');
        const scope=`L${graph.round} × L${graph.destinationRound}`;
        const warning=result&&[result.local&&L('Local','局部'),result.exhausted?L('Budget reached','已达计算上限'):result.limited&&L('Partial scan','部分搜索'),
            result.tied&&L('Rank tie','有并列')].filter(Boolean).join(' · ');
        let body=result?L('No candidates in this search.','本次搜索未发现候选。'):L('Looking for patterns…','正在查找模式…');
        if (!item&&weak) body=L('Only tentative matches found.','仅找到弱线索。');
        if (item) {
            const endpoint=(unit,side,seen)=>{
                const first=unit.members.includes(result.id)?result.id:unit.members[0];
                const size=unit.members.length;
                return `<span class="lead-end ${side}"><b>L${unit.round}</b><span>${esc(title(first))}</span>${size>1?' +'+(size-1):''}${seen<size?`<small title="${L('Visible members','可见成员')}">${seen}/${size}</small>`:''}</span>`;
            };
            body=`<div class="lead-ends">${endpoint(item.source,'source',marked[0])}${endpoint(item.target,'target',marked[1])}</div>
                <div class="lead-summary"><strong>${status(item)}</strong> ${count(item)}${item.viaRound!=null?' · L'+item.viaRound:''}</div>
                <div class="lead-nav">${btn('back',L('Previous candidate','上一条'),'signalPrev',length===1?'disabled':'')}
                <span>${index+1} / ${length}${result.truncated&&(!weak||tab.signalWeak)?'+':''}</span>
                ${btn('arrow',L('Next candidate','下一条'),'signalNext',length===1?'disabled':'')}
                ${btn('info',L('Inspect evidence','查看依据'),'signalDetails','',L('Evidence','依据'))}</div>`;
        }
        panel.innerHTML=`<div class="lead-tools">${select('signalMethod',L('Discovery method','发现方法'),methods(),tab.signalMethod||'')}
            ${select('signalScale',label,{'':L('Auto scales','自动尺度'),current:scope},tab.signalScale||'')}</div>
            ${body}
            ${weak?btn('signals',L('Include tentative matches','显示弱线索'),'signalWeak','aria-pressed="'+!!tab.signalWeak+'"',
                L('Include tentative','显示弱线索')+' · '+weak+(result.truncated?'+':'')):''}
            ${warning?`<small>${warning}</small>`:''}`;
        if (focus) panel.querySelector(focus.id?'#'+focus.id:'[data-action="'+focus.dataset.action+'"]')?.focus({preventScroll:true});
    }
    function details(lead,result) {
        const evidence=new Map(result.evidence.map(e=>[e.id,e]));
        const members=unit=>unit.members.map(id=>link(id)).join(' · ');
        const row=(unit,side)=>`<div class="lead-end ${side}"><b>L${unit.round}</b><div>${members(unit)}</div></div>`;
        const facts=ids=>ids.map(id=>{
            const e=evidence.get(id);
            return e?`<button data-action="edge" data-id="${esc(id)}" title="${L('Inspect recorded link','查看原始联系')}">${esc(title(e.subject))} <b>${esc(e.predicate)} ${icon('arrow',14)}</b> ${esc(title(e.object))}</button>`:'';
        }).join('');
        const names={inputs:L('Shared inputs','共同输入'),uses:L('Shared uses','共同去向'),relay:L('Opposite roles','收发角色相反'),
            margins:L('Contacts at both margins','两端各自的外围联系'),outside:L('Outside both endpoints','排除两端后的联系')};
        const examples=lead.examples.map((e,i)=>`<section><h4>${names[e.kind]||L('Branch pair ','分支对 ')+(i+1)}
            ${e.via?' · L'+e.via.round:''}${e.gap?' · '+L('Different members, no shared node','落在不同成员上，无共同节点'):''}</h4>
            ${facts(e.evidence)}${e.via&&e.via.members.length>1?`<details><summary>${L('Interface members','接口成员')} · ${e.via.members.length}</summary>${members(e.via)}</details>`:''}</section>`).join('');
        const a=lead.alignment;
        const trace=lead.scales.length<2?'':`<details class="lead-trace"><summary>${L('Same members across scales','相同成员的尺度记录')} · ${lead.scales.length}</summary>
            ${lead.scales.map(point=>`<div>L${point.round} × L${point.destinationRound}${point.viaRound!=null?' · '+L('via ','经 ')+'L'+point.viaRound:''}　${count({...lead,support:point.support})}${point.gaps?' · '+L('split ','分落 ')+point.gaps:''} · ${status(point)}</div>`).join('')}</details>`;
        const checks=[count(lead),
            lead.gaps!=null&&L(lead.gaps+' split across members',lead.gaps+' 个分落在不同成员上'),
            lead.beyondSingle!=null&&L(lead.beyondSingle+' beyond a single member',lead.beyondSingle+' 个无法由同一成员覆盖'),
            lead.expected!=null&&L('Expected '+lead.expected?.toFixed(2)+' outside', '外围基线 '+lead.expected?.toFixed(2)),
            lead.survive!=null&&L(lead.survive+' remain after removing the largest contributor','移除最大贡献者后保留 '+lead.survive+' 条'),
            a&&L('Other pairs '+a.observed+' · peak in '+a.controls+' shuffles '+a.peak,'留出本对后另有 '+a.observed+' 对 · '+a.controls+' 次打乱最高 '+a.peak+' 对')].filter(Boolean);
        const note={
            interfaces:L('Both ends touch the same external units. A split interface does not establish a path.','两端接触相同的外部单元。接触不同成员时，不能据此建立路径。'),
            context:L('The parent groups still interact after removing both endpoints.','移除候选两端后，上层单元之间仍有联系。'),
            analogy:L('The same pairs of link types and directions recur on separate branches.','不同分支上重复出现相同的关系类型与方向组合。')
        }[lead.method];
        modal(methods()[lead.method]+' · '+status(lead),`<div class="body lead-proof">
            ${row(lead.source,'source')}${row(lead.target,'target')}
            <p>${note} ${L('This is a hypothesis. No link has been added.','仅为结构猜测，未添加任何关系。')}</p>
            <div class="lead-checks">${checks.join(' · ')}</div>
            ${trace}
            ${a?.repeated?`<details><summary>${L('Other pairs with the same pattern','同一模式的其他配对示例')}</summary>
                ${a.examples.map(pair=>`<p>${members(pair.source)}　×　${members(pair.target)}</p>`).join('')}</details>`:''}
            ${lead.parents?`<details><summary>${L('Parent groups','上层单元')} · L${lead.viaRound}</summary>${lead.parents.map(g=>`<p>${members(g)}</p>`).join('')}</details>`:''}
            ${examples}
            <small>${L('Recorded examples','原始关系示例')} · ${result.searched.length} ${L('scale pairs searched','种尺度组合')}${result.local?' · '+L('Local snapshot','局部快照'):''}
            ${result.interrupted?' · '+L('Stopped at ','中断于 ')+'L'+esc(result.interrupted.replace('/',' × L')):result.limited?' · '+L('Partial scan','部分搜索'):''}</small>
        </div>`);
    }
    function act(action) {
        const {result,index}=current;
        if (action==='signalDetails') return details(result.items[index],result);
        const {tab}=current;
        if (action==='signalWeak') {
            tab.signalWeak=!tab.signalWeak;
            current.index=0;
        } else {
            const length=size(current);
            current.index=(index+(action==='signalPrev'?-1:1)+length)%length;
        }
        render();
    }
    return {sync,act};
}
