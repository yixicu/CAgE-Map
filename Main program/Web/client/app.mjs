import {L,config,updatePrefs} from './preferences.mjs';
import {compare,reviewQueue} from './review.mjs';
import {settingsPage} from './settings.mjs';
import {choices} from './choices.mjs';
import {transfers} from './transfer.mjs';
import {outline,extraFields,chooseField,markers,fieldNames} from './outline.mjs';
import {esc,icon,btn,field,secondary,kind,colors} from './icons.mjs';
import {download,exportCanvas} from './export.mjs';
import {markdown,loadReader} from './render.mjs';
import {attachPictures,previewFigures,bindFigures,portableMarkdown,viewFigure} from './pictures.mjs';
import {diagram,lenses,surfaceLabels} from './guide.mjs';
import {attachLatex} from './latex.mjs';
import {surfaces} from './surfaces.mjs';
import {potentialLinks} from './signals.mjs';
import {relationColor,neighborhoodLimit} from './layout.mjs';
import {representatives} from './relief.mjs';
import {glyph,shapeOf} from './space.mjs';
import {isPicture} from './artwork.mjs';

const $=q=>document.querySelector(q);
const workspace=$('#workspace'),dialog=$('#dialog'),sidebar=$('#sidebar'),inspect=$('#inspect');
const mobile=()=>matchMedia('(max-width: 760px)').matches;
let originName,verdict,status,messages;
function localize() {
    originName={human:L("Human",'人工'),ai:'AI',imported:L("Imported",'导入')};
    verdict={met:L("Conditions met",'条件成立'),unmet:L("Conditions not met",'条件不成立'),unknown:L("Unknown",'条件待定'),conflict:L("Conflict",'条件冲突')};
    status={derived:L("Derived",'可推出'),conditional:L("Conditional",'有条件成立'),conflict:L("Conflict",'冲突'),assumed:L("Assumed",'假设'),'not-derived':L("Not derived",'尚未推出')};
    $('#sideDivider').setAttribute('aria-label',L('Resize sidebar','调整导航宽度'));
    $('#divider').setAttribute('aria-label',L('Resize reader','调整阅读宽度'));
    messages={'Revision conflict':L("Revision changed. Keep your draft and check the latest version.",'版本已更新，请保留草稿，刷新后核对。'),'Review conflict':L("Review changed. Refresh the queue.",'该条目已变更，请刷新待审核列表。'),
    'Statement version pinned':L("Formal statements lock this revision.",'该节点已绑定形式语句，暂不开放直接修改。'),'Node unavailable':L("Reviewed node unavailable.",'找不到已审核的目标节点。'),'ID already exists':L("ID already in use.",'这个 ID 已被使用。'),
    'Access denied':L("Open an authorized window with the launcher.",'请用启动脚本打开已授权的本地窗口。'),'Invalid text':L("Complete all required fields.",'请填写完整内容。'),'Contradictory context':L("Conflicting conditions.",'上下文条件冲突。')};
    Object.assign(messages,{
        'Pending endpoints':L('Select both pending endpoints before approving the link.','请同时选择关系两端的待审节点。'),
        'Competing revisions':L('Choose one revision per node. Compare the proposals before approving.','同一节点有多份修订，请比较后只选择一份。'),
        'Removal version changed':L('The target changed. Refresh the review queue.','移除目标已变更，请刷新审核队列。'),
        'Removal target unavailable':L('The removal target is no longer available.','移除目标已不可用。'),
        'Outdated revision':L('A selected revision is out of date. Deselect it or reject it.','已选修订中有旧版本，请取消选择或驳回。'),
        'Map busy':L('Wait for the current request and switch again.','请等待本次处理完成后再切换。'),
        'Active map changed':L('Another window switched maps. Reload and check the map name.','其他窗口已经切图。请重新加载并确认图谱名称。'),
        'Invalid map name':L('Enter a map name of 1–64 characters.','请填写 1 到 64 个字符的图名。'),
        'Map name already exists':L('This name is in use. Check the library and removed maps.','同名图谱已存在，请检查图库及已移除图谱。'),
        'The map folder is unavailable':L('Map offline. Reconnect the drive and try again.','图谱位置不可用，请重新连接存储设备后重试。'),
        'Choose an existing local folder':L('Choose an existing local folder.','请选择已有的本地文件夹。'),
        'Choose a folder without links':L('Choose a folder without links or junctions.','请选择不含符号链接或目录联接的文件夹。'),
        'Choose a folder outside another map':L('Choose a folder outside other maps.','请选择其他图谱以外的文件夹。'),
        'Choose a folder outside the application and library':L('Choose a folder outside the app and library.','请选择程序和图库以外的文件夹。'),
        'Destination already exists':L('A folder with this ID already exists. Choose another location.','目标位置已有同名文件夹，请选择其他位置。'),
        'Cannot create a map folder here':L('Cannot create the map folder. Check write permissions.','无法创建图谱文件夹，请检查写入权限。'),
        'Enter the exact map name':L('Type the exact map name to confirm deletion.','请输入完整的图谱名称以确认删除。'),
        'Term already exists':L('Name already in use','名称已在使用'),
        'Term in use':L('This term is still in use','该词条仍在使用'),
        'Resolve pending proposals first':L('Review pending changes for this term first','请先审核涉及此词条的提案'),
        'Expected CAgE graph package':L('Choose a full graph package exported by CAgE Map.','请选择由 CAgE Map 导出的整图包。'),
        'Missing graph endpoint':L('A link points outside this package.','图谱中缺少某条关系的端点。'),
        'Missing illustration':L('An illustration is missing from this map. Reinsert its file.','当前图谱缺少配图，请重新插入原图。'),
        'Invalid illustration':L('Damaged or unsupported illustration.','配图损坏或格式不支持。'),
        'Illustrations too large for graph package':L('Images exceed the package limit. Copy the closed map database instead.','配图超出整图包限制，请复制已关闭的图谱数据库。'),
        'Graph ID conflict':L('ID conflict. Nothing was imported.','ID 冲突，已取消导入。'),
        'Unknown tag':L('Choose tags from the current vocabulary','请从当前词表中选择标签'),
        'Too many tags':L('Use at most 40 tags per node. Select fewer tags.','每个节点最多 40 个标签，请减少本次选择。')
    });
}
localize();
function defaults() {
    return {surface:config.surface,depth:config.depth,allNodes:false,radius:3,hidden:[],omit:[],mode:config.mode,given:[],origin:'',category:'',tag:'',kind:'',
        met:false,round:0,destinationRound:0,lens:'whole',focus:'',selected:null};
}
const emptyTab=()=>({ids:[null],at:0,q:''});
let prefs=defaults(),route=null,routeSerial=0;
let catalog,library,graph,names=new Map(),palette,stars=[],tabs=[emptyTab()],active=0,section='article',pending={items:[],total:0};
let vocabulary={field:[],kind:[],tags:[],predicates:[]};
let connections={retained:[],total:0},knownTitles=new Map();
let note,edges=[],currentId,revision=0,timer,dirty=false,saveBusy=false,modalRevision=0,reviewItem,searchSerial=0;
const tint=n=>palette?.get(field(n))||colors[0];
const title=id=>names.get(id)?.title||knownTitles.get(id)||id;
const lineKey=predicate=>`<i class="edge-key" style="--edge:${relationColor(predicate)}"></i>`;
const isDark=()=>document.documentElement.classList.contains('dark');

const uuid=()=>crypto.randomUUID();
const map=surfaces($('#network'),{visit,inspect:e=>guard(()=>edgeDialog(e)),choose:groupDialog,connect:linkDialog,
    deselect(){
        if(currentId) return guard(()=>select(null,{show:false,snapshot:graph,keepView:true}));
    },
    focus(id) {
        section='article';
        if (route) prefs.round=prefs.destinationRound=0;
        if (prefs.pan||prefs.surface==='universe') prefs.focus=id;
        const cached=!graph.local&&names.has(id)&&!route&&workspace.classList.contains('hiddenReader');
        return guard(()=>select(id,{reset:!prefs.pan||prefs.surface==='universe',show:false,snapshot:cached?graph:undefined}));
    },
    filter:()=>filterDialog(),create:n=>editor(null,n?.id),
    copy:id=>guard(async()=>{await navigator.clipboard.writeText('[['+id+']]');notify(L('Copied','已复制'));}),
    trace:(id,target)=>guard(()=>tracePath({id,target,depth:config.pathDepth,direction:config.direction,...options()})),
    hide(id) {
        if (route) clearRoute();
        if (id===prefs.focus) prefs.focus=id===currentId?'':currentId;
        if (!prefs.omit.includes(id)) prefs.omit.push(id);
        paintMap(false);
    }
});
const tag=(t,cls='')=>`<span class="tag ${cls}">${esc(t)}</span>`;
const dot=n=>`<i class="swatch" style="--tone:${tint(n)}"></i>`;
const opt=(id,label,selected)=>`<option value="${esc(id)}" ${id===selected?'selected':''}>${esc(label)}</option>`;
const no=text=>`<div class="empty">${esc(text)}</div>`;
const link=(id,label=title(id))=>`<a data-action="visit" data-id="${esc(id)}" href="#n/${encodeURIComponent(id)}">${esc(label)}</a>`;
const signals=potentialLinks({map,api,modal,link,title});
const tags=n=>(n.facets.tags??[]).map(t=>tag(t)).join('');
const quiet=(k,value)=>localStorage.setItem(library+':'+k,JSON.stringify(value));
const saved=(k,def)=>JSON.parse(localStorage.getItem(library+':'+k)??JSON.stringify(def));
function notify(text,delay=3100) {
    const el=$('#notice');
    clearTimeout(timer);
    el.textContent=text;
    el.hidden=false;
    (dialog.open?dialog:document.body).append(el);
    timer=setTimeout(()=>{ el.hidden=true; },delay);
}
async function guard(action) {
    try { await action(); }
    catch(e) { notify(messages[e.message]||e.message,6000); }
}
async function api(name,args={}) {
    const response=await fetch(args.figures||['inspectGraph','importGraph','newMap'].includes(name)?'/transfer':'/api',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({name,args,mapId:catalog?.active})});
    const data=await response.json();
    if (!response.ok) throw Error(data.error);
    library=data.library+(catalog&&catalog.active!=='default'?':'+catalog.active:'');
    return data.result;
}
function options() {
    return {given:prefs.given,predicateFilter:prefs.predicateFilter};
}
function query(id,autoScale=false) {
    return api('graph',{...options(),ifView:graph?.view??null,id,autoScale,universe:prefs.surface==='universe',allNodes:prefs.surface==='universe'||prefs.allNodes,relief:prefs.surface==='strata',radius:prefs.radius,round:prefs.round,destinationRound:prefs.destinationRound,lens:prefs.lens});
}
function install(data) {
    graph=data;
    names=new Map(data.nodes.map(n=>[n.id,n]));
    for (const n of data.nodes) knownTitles.set(n.id,n.title);
    const fields=[...new Set([...data.nodes.map(field),...vocabulary.field.map(t=>t.value)])];
    const order=['调和分析','数学基础','波动与信号','量子力学','推理示例'];
    fields.sort((a,b)=>(order.includes(a)?order.indexOf(a):99)-(order.includes(b)?order.indexOf(b):99));
    const known=saved('fieldColors',order),positions=new Map(known.map((f,i)=>[f,i]));
    const initial=known.length;
    for(const f of fields)if(!positions.has(f)){positions.set(f,known.length);known.push(f);}
    if(initial!==known.length)quiet('fieldColors',known);
    palette=new Map(fields.map(f=>[f,colors[positions.get(f)%colors.length]]));
    Object.assign(prefs,{key:library,round:data.round,destinationRound:data.destinationRound});
}
function orderedFields() {
    const rank=new Map(saved('fieldOrder',[]).map((f,i)=>[f,i]));
    return [...palette.keys()].sort((a,b)=>(rank.get(a)??rank.size)-(rank.get(b)??rank.size));
}
function sideNode(n) {
    return `<button data-action="visit" data-id="${esc(n.id)}" class="tree-node ${n.id===currentId?'on':''}" title="${esc(n.title)}" aria-haspopup="menu">
        ${icon('file',15)}<span class="title-clip"><b>${esc(n.title)}</b></span>${markers(n,palette)}</button>`;
}
const branches=new Map();
function branchRows(f) {
    const {group,total,extra}=branches.get(f);
    const related=extra?btn('layers',L('Secondary field','作为副领域'),'secondaryNodes','class="also-in" data-q="'+esc(f)+'"',L('Secondary','副领域')+' · '+extra):'';
    const rows=group.sort((a,b)=>a.id==='fourier'?-1:b.id==='fourier'?1:a.title.localeCompare(b.title,'zh')).slice(0,100);
    const selected=names.get(currentId);
    if (selected&&field(selected)===f&&!rows.includes(selected)) rows.push(selected);
    const more=total>rows.length?btn('down',L('Load more','加载更多'),'loadBranch','data-offset="0"',L('Load more','加载更多')):'';
    return rows.map(sideNode).join('')+more+related+(!total?btn('add',L('New node','新建节点'),'createInField','data-q="'+esc(f)+'"',L('New node','新建节点')):'');
}
async function loadBranch(button) {
    const branch=button.parentElement;
    const field=branch.previousElementSibling.dataset.field;
    const shown=new Set([...branch.querySelectorAll('.tree-node')].map(el=>el.dataset.id));
    button.disabled=true;
    try {
        let offset=+button.dataset.offset;
        while (button.isConnected) {
            const {items,next}=await api('search',{field,fieldScope:'primary',limit:100,offset});
            if (!button.isConnected) return;
            const more=items.filter(n=>!shown.has(n.id));
            button.insertAdjacentHTML('beforebegin',more.map(sideNode).join(''));
            if (!next) {button.remove();return;}
            button.dataset.offset=offset=next;
            if (more.length) return;
        }
    } finally {button.disabled=false;}
}
let renderedVocabulary;
function paintSide() {
    renderedVocabulary=vocabulary;
    const top=$('.tree')?.scrollTop??0;
    const opened=saved('opened',[field(names.get(currentId))]);
    const counts=new Map(vocabulary.field.map(t=>[t.value,t]));
    const byField=new Map(orderedFields().map(f=>[f,[]]));
    for (const n of graph.nodes) byField.get(field(n)).push(n);
    branches.clear();
    const groups=[...byField].map(([f,group])=>{
        const total=counts.get(f)?.primaryCount??group.length;
        const extra=(counts.get(f)?.count??total)-total;
        branches.set(f,{group,total,extra});
        return `<details ${opened.includes(f)?'open':''}><summary data-field="${esc(f)}" title="${esc(f)} · ${L('Drag to reorder','拖动排序')} · Alt + ↑ ↓">${icon('right',14)}<i class="swatch" style="--tone:${palette.get(f)}"></i><span>${esc(f)}</span><small>${total}${extra?' <i>+'+extra+'</i>':''}</small></summary>
            <div class="branch">${opened.includes(f)?branchRows(f):''}</div></details>`;
    }).join('');
    const rail=workspace.classList.contains('compact')&&innerWidth>980;
    sidebar.innerHTML=`<div class="brand"><img src="/brand.ico" alt=""><span>CAgE <b>Map</b></span>${btn(rail?'right':'sidebar',rail?L("Expand sidebar",'展开导航'):L("Collapse sidebar",'收起导航'),'side')}</div>
        <button data-action="search" class="search" title="${L("Search library · Ctrl K","搜索知识 · Ctrl K")}" aria-label="${L("Search library","搜索知识")}">${icon('search',17)}<span>${L("Search library","搜索知识")}</span><kbd>Ctrl K</kbd></button>
        <nav>${btn('star',L("Favorites",'我的收藏'),'favorites','',L("<span>Favorites</span>",'<span>收藏</span>'))}
        ${btn('review',L("Review queue",'待审核'),'inbox','',L("<span>Review</span>",'<span>审核</span>')+(pending.total?'<em>'+pending.total+'</em>':''))}</nav>
        <div class="section-label">${icon('library',16)}<label class="map-picker">
           <select id="mapSelect" aria-label="${L('Maps','图谱')}" title="${L('Library','知识目录')} · ${esc(catalog.maps.find(m=>m.id===catalog.active).name)}">
            ${catalog.maps.map(m=>opt(m.id,m.name,catalog.active)).join('')}${opt('new',L('＋ New map','＋ 新建图谱'))}</select>${icon('down',14)}</label>
           ${btn('folderPlus',L('New field','新建领域'),'newField')}${btn('fold',L('Collapse all fields','折叠全部领域'),'tree')}</div>
        <div class="tree">${groups||no(L("No nodes yet",'还没有节点'))}</div>
        <div class="transfer">${btn('import',L('Import graph, Markdown or text','导入整图、Markdown 或文本'),'import','',L("<span>Import</span>",'<span>导入</span>'))}
        ${btn('export',L("Export",'导出'),'export',names.size?'':'disabled',L("<span>Export</span>",'<span>导出</span>'))}</div>
        <div class="dock">${btn('stats',L("Graph statistics",'图谱统计'),'stats')}${btn(isDark()?'sun':'moon',isDark()?L("Light mode",'浅色模式'):L("Dark mode",'深色模式'),'theme')}${btn('settings',L('Settings','设置'),'settings')}</div>
        <div class="library">${btn('trash',L('Trash','垃圾桶'),'trashList')}
        <small>${graph.total} ${L(graph.total===1?'Node':'Nodes',"节点")}</small>${btn('copy',L('Copy map ID','复制图谱 ID')+' · '+catalog.active,'copyMap')}
        ${btn('rotate',L("Refresh library",'刷新知识库'),'refresh')}</div>`;
    $('.tree').scrollTop=top;
}
// Keep expanded branches, scroll and any extra pages the reader has loaded.
function selectInTree(id){
    const button=id&&sidebar.querySelector('.tree-node[data-id="'+CSS.escape(id)+'"]');
    if(id&&!button)return paintSide();
    sidebar.querySelector('.tree-node.on')?.classList.remove('on');
    if(button)button.classList.add('on');
}
function paintTabs() {
    const tab=tabs[active];
    $('#tabs').innerHTML=`<div class="history">${btn('sidebar',L("Open sidebar",'打开导航'),'side','class="unfold"')}
        ${btn('left',L("Back",'后退'),'prev',!tab?.at?'disabled':'')}${btn('right',L("Forward",'前进'),'next',!tab||tab.at===tab.ids.length-1?'disabled':'')}</div>
        <div class="tablist">${tabs.map((t,i)=>{
            const id=t.ids[t.at],label=id?title(id):L('New tab','新标签页');
            return `<div class="tab ${i===active?'active':''}"><button data-action="tab" data-index="${i}" title="${esc(label)}">
                ${icon(id?'file':'graph',16)}<span>${esc(label)}</span></button>${btn('close',L("Close tab",'关闭标签'),'closeTab','data-index="'+i+'"')}</div>`;
        }).join('')}${btn('add',L("New tab",'打开新标签'),'newTab')}</div>
        <div class="tools">${btn('graph',L("Show map",'查看图谱'),'showMap','class="mobileGraph"')}
        ${btn('add',L("New node",'新建节点'),'create','class="primary"',L("New",'新建'))}</div>`;
    $('.tab.active')?.scrollIntoView({block:'nearest',inline:'nearest'});
}
function syncSignals() {
    const t=tabs[active];
    signals.sync(t,graph,!route&&t.signals&&graph.nodes.length?currentId:null,
        {...options(),lens:prefs.lens,radius:prefs.radius,allNodes:!graph.local});
}
function paintMap(reset) {
    const {depth,round,destinationRound,lens}=prefs;
    if (!graph.nodes.length) {
        $('#controls').innerHTML='';
        syncSignals();
        map.show(graph,{...prefs,tab:tabs[active]},names,tint,true);
        $('#network').innerHTML=`<div class="empty">${L('No nodes yet','还没有知识节点')}</div>`;
        return;
    }
    const filtering=prefs.predicateFilter||prefs.kind||prefs.tag||prefs.origin||prefs.category||prefs.given.length||prefs.met||prefs.mode!=='network'||lens!=='whole'||destinationRound!==round;
    const stacked=prefs.surface==='strata'&&!route;
    const macro=!route&&!!(round||destinationRound);
    const space=prefs.surface==='universe';
    const surfaces=surfaceLabels();
    // Map actions expose their accessible names without native tooltip overlays.
    const control=(key,name,action,attrs,label)=>btn(key,name,action,attrs,label,false);
    const scale=macro?'L'+round+(destinationRound===round?'':' → L'+destinationRound):
        stacked&&graph.companion?'L0 + L'+graph.companion.round:L('Nodes','节点');
    const expanded=!!tabs[active].controls;
    const ranges=[[1,L("1 hop",'一跳邻域')],[2,L("2 hops",'二跳邻域')],[3,L("3 hops",'三跳邻域')]];
    const large=graph.total>neighborhoodLimit;
    if (large) ranges.push([0,L('Nearby','附近')+' · '+neighborhoodLimit]);
    ranges.push([large?'all':0,L('All nodes','全库图谱')+' · '+graph.total]);
    $('#controls').innerHTML=`<div class="toolshelf">
        <div class="map-actions">
          ${control('down',L('Map controls','图谱控制'),'mapTools','aria-controls="mapTools" aria-expanded="'+expanded+'"')}
          <label class="projection">${icon({plane:'plane',sphere:'sphere',strata:'layers',universe:'universe'}[prefs.surface])}
            <select id="surface" aria-label="${L('Surface','显示曲面')}" ${route&&!space?'disabled':''}>${Object.entries(surfaces).map(([k,v])=>opt(k,v,prefs.surface)).join('')}</select></label>
          ${currentId?control('focus',L('Center on selection','以当前节点为中心'),'focus'):''}
          ${control('fit',L('Fit view','适应画布'),'fit')}
        </div>
        <div id="selectionTools" role="group" aria-label="${L('Select and move','选区移动')}" hidden>
          ${control('boxSelect',L('Box select (B)','矩形框选 (B)'),'pickTool','data-tool="box" aria-pressed="false"',L('Box','框选'))}
          ${control('lasso',L('Freehand select (L)','自由套索 (L)'),'pickTool','data-tool="lasso" aria-pressed="false"',L('Lasso','套索'))}
          <output id="selectionCount" aria-label="${L('Selected nodes','已选节点')}">0</output>
          ${control('undo',L('Undo move (Ctrl+Z)','撤销移动 (Ctrl+Z)'),'undoMove','disabled')}
          ${control('check',L('Done (Esc)','完成 (Esc)'),'endSelection')}
        </div>
        <div id="mapTools" ${expanded?'':'hidden'}>
          <div class="map-actions secondary-actions">
          ${control('filter',L('View & filters','视角与筛选'),'filter',filtering?'class="accent"':'')}
          ${control('legend',L('Link legend','连线图例'),'legend',prefs.hidden.length?'class="accent"':'')}
          ${route?'':control('signals',L('Potential links','潜在联系'),'signals','aria-controls="signals" aria-pressed="'+!!tabs[active].signals+'"')}
          ${space?'':'<i></i>'}${space?'':control('pan',L('Free pan','自由拖拽'),'pan','aria-pressed="'+!!prefs.pan+'"')}
          ${space?'':control('pickArea',L('Select and move','选区移动'),'selectArea','aria-controls="selectionTools" aria-pressed="false"')}
          ${(!macro||stacked)&&prefs.omit.length?control('rotate',L("Restore hidden nodes",'恢复隐藏节点'),'unhide'):''}
          ${graph.local&&graph.nodes.length<neighborhoodLimit&&prefs.radius<12&&!route?control('expand',L("Load more neighbors",'继续加载周边'),'extendView'):''}
          </div>
          <div class="range-zoom">
            <label>${icon('graph',16)}<select aria-label="${L("Neighborhood","图谱范围")}" id="depth" ${route||space?'disabled':''}>${ranges.map(([k,v])=>opt(k,v,space?(large?'all':0):large&&prefs.allNodes?'all':depth)).join('')}</select></label>
            <div class="zoom">${control('minus',L("Zoom out",'缩小'),'out')}<button id="zoom" aria-label="${L("Reset zoom","恢复比例")}" data-action="fit">100%</button>${control('add',L("Zoom in",'放大'),'in')}</div>
          </div>
          <div class="lens">${icon('layers',16)}
            <select id="lens" aria-label="${L('Organization','组织方式')}" ${route?'disabled':''}>${lenses().map(([k,v])=>opt(k,v,lens)).join('')}</select>
            ${control('info',L('About this view','关于此视角'),'lensInfo',graph.analysis?.limited?'class="accent"':'')}
          </div>
          <label class="scale">${icon('graph',16)}
            <input id="scale" type="range" min="0" max="${graph.rounds.at(-1)}" step="1" value="${route?0:round}" aria-label="${L("Scale","观察尺度")}" ${route||graph.rounds.length===1?'disabled':''}>
            <output>${scale}</output>
          </label>
        </div>
        <div id="signals" aria-live="polite" hidden></div></div>`;
    if (route) {
        const {ids,path}=route;
        const reversed=path.filter(h=>h.reversed).length;
        $('#controls').insertAdjacentHTML('beforeend',`<div class="trail floater" >${icon('route',16)}
          <span>${esc(title(ids[0]))}</span>${icon('arrow',15)}<span>${esc(title(ids.at(-1)))}</span>
          <small>${path.length} ${L(path.length===1?'step':'steps','步')}${reversed?` · ${reversed} ${L('backward','逆向')}`:''}</small>${control('close',L('Clear path','清除路径'),'clearRoute')}</div>`);
    }
    map.show(displayGraph(),{...prefs,route,tab:tabs[active]},names,tint,reset);
    syncSignals();
}
function displayGraph() {
    if (!route) return graph;
    const pathEdges=new Map(route.path.flatMap(h=>h.fact.supports.map(e=>[e.id,e])));
    return {...graph,round:0,destinationRound:0,groups:[],flows:[],
        nodes:graph.nodes.concat(route.nodes.filter(n=>!names.has(n.id))),
        edges:graph.edges.filter(e=>!pathEdges.has(e.id)).concat([...pathEdges.values()].map(e=>({...e,verdict:'met'})))};
}
function paintHeader() {
    const starred=stars.includes(note.id);
    const wide=workspace.classList.contains('wide');
    const floating=prefs.surface==='universe';
    const grips=floating?['n','s','w','e','nw','ne','sw','se'].map(edge=>
        `<i class="reader-grip" data-edge="${edge}" style="cursor:${edge}-resize" aria-hidden="true"></i>`).join(''):'';
    inspect.innerHTML=`${grips}<div class="inspect-bar">
      <div class="seg">${[['article',L("Read",'正文')],['relations',L("Links",'关联')],['explore',L("Explore",'探索')]].map(([id,label])=>
          `<button data-action="section" data-section="${id}" class="${section===id?'on':''}">${label}${id==='relations'?'<small>'+connections.total+'</small>':''}</button>`).join('')}</div>
      <div>${btn(wide?'shrink':'expand',wide?L("Back to map",'返回图谱'):L("Expand reader",'展开阅读'),'wide')}${btn('close',L("Close reader",'收起阅读栏'),'hideReader')}</div></div>
      <div class="read-scroll"><div class="read-inner">
      <div class="meta" style="--tone:${tint(note)}">${dot(note)}<div class="field-names" title="${esc(fieldNames(note))}">${esc(fieldNames(note))}</div><span>/</span>${esc(kind(note))}
      <div class="actions">${btn('star',starred?L("Unfavorite",'取消收藏'):L("Favorite",'收藏'),'star',starred?'class="starred"':'')}
      ${btn('edit',L("Edit node",'编辑正文'),'edit',note.statements.length?L("disabled title=\"Formal statement locked\"",'disabled title="已绑定形式语句"'):'')}${btn('more',L("Node actions",'节点操作'),'more')}</div></div>
      <h1>${esc(note.title)}</h1>
      <div class="chips">${tags(note)}</div>
      ${connections.retained.length?`<div class="retained"><span>${icon('history',15)}${connections.retained.length} ${L("links to review","条继承待审")}</span>
          <button data-action="approveAll" title="${L("Approve all retained links for this node","通过当前节点的全部继承关系")}">${icon('check',15)}${L("Approve all","全部通过")}</button></div>`:''}
      <div id="content"></div></div></div>`;
}
async function paintReader(anchor) {
    if (!note) return;
    paintHeader();
    const el=$('#content'),id=note.id;
    if (section==='article') {
        await loadReader();
        if(!el.isConnected||note?.id!==id)return;
        el.innerHTML=`<article>${markdown(note.markdown,names)}</article>
            <footer>${esc(note.id)}　·　v${note.version}　·　${originName[note.origin]}${note.revisionOrigin===note.origin?'':' / '+originName[note.revisionOrigin]+L(" revision",' 修订')}　·　${L("Reviewed","已审核")}</footer>`;
        if (anchor) requestAnimationFrame(()=>{
            const target=[...el.querySelectorAll('[data-section]')].find(h=>h.dataset.section===anchor);
            if (target) target.scrollIntoView({block:'start'}); else notify(L("Section not found ",'未找到章节 ')+anchor);
        });
    } else if (section==='relations') {
        el.innerHTML=`<div class="relations">${edges.map(e=>relationship(e,id)).join('')||no(L("No explicit links",'没有显式关系'))}</div>
          ${connections.next?L("<button data-action=\"moreEdges\">Load more</button>",'<button data-action="moreEdges">加载更多</button>'):''}`;
        const [refs,proof]=await Promise.all([api('references',{id}),note.statements.length?proofHtml(id):'']);
        if (!el.isConnected) return;
        el.insertAdjacentHTML('beforeend',`
          ${refs.length?L("<h3>Backlinks</h3>",'<h3>正文反向引用</h3>')+refs.map(r=>`<p>${link(r.id,r.title)}</p>`).join(''):''}
          ${proof?L("<h3>Reasoning</h3>",'<h3>推理依据</h3>')+proof:''}`);
    } else {
        const [near,placement]=await Promise.all([api('suggest',{id,...options(),scale:prefs.depth||4}),graph.analysis?null:api('locate',{id,given:prefs.given,lens:prefs.lens})]);
        if (!el.isConnected) return;
        const groups=(graph.companion||graph).groups.filter(g=>g.members.includes(id));
        const lists=[[L('Reach','可达程度'),near.rows,'reach',near.tiedOutside],[graph.local?L('Local prediction','局部预测'):L('Prediction','结构预测'),graph.suggestions,'probability']];
        if (graph.analysis) lists.unshift([L('Peers','相近节点'),graph.peers,'affinity']);
        else lists.push([L('Placement','位置候选'),placement.candidates.top,'score',placement.candidates.tiedOutside]);
        el.innerHTML=`${groups.map(g=>`<button class="group-link" data-action="group" data-id="${esc(g.id)}">${icon('layers')}L${g.id.split('/')[1]} · ${g.members.length} ${L("members","个成员")}${icon('right',14)}</button>`).join('')}
            <div class="score-tabs">${lists.map(([label],i)=>`<button data-action="scores" data-index="${i}" aria-pressed="${i===0}">${label}</button>`).join('')}</div>
            ${lists.map(([,rows,key,tie],i)=>`<div class="ranking" ${i?'hidden':''}>
            ${scores(rows,key)}${tie?tag(L("Tied at cutoff",'末位并列')):''}</div>`).join('')}`;
    }
}
function relationship(e,id) {
    const forward=e.subject===id,other=forward?e.object:e.subject;
    const label=forward?e.objectTitle:e.subjectTitle;
    return `<div class="line relation">${icon(forward?'arrow':'back',16)}${link(other,label)}
        <button data-action="edge" data-id="${esc(e.id)}" title="${esc(e.basis)}">${lineKey(e.predicate)}${esc(e.predicate)}
        ${e.inherited?L("<b>Pending</b>",'<b>待审</b>'):e.verdict==='met'?'':' · '+verdict[e.verdict]}${icon('right',14)}</button></div>`;
}
function scores(rows,key) {
    if (key==='affinity') return rows.map(r=>affinityRow(r,true)).join('')||no(L('No supported pairs','暂无有依据的相近节点'));
    const peak=Math.max(...rows.map(row=>row[key]),1e-10);
    return rows.map(r=>`<div class="line score">${dot(names.get(r.id))}${link(r.id)}<i style="--fraction:${100*r[key]/peak}%"></i>
        <span>${r.tied?L("Tie ",'并列 '):''}${r[key].toFixed(3)}</span>${r.id===currentId?'':btn('route',L('Show path on map','在图谱中显示路径'),'trace','data-id="'+esc(r.id)+'"')}</div>`).join('')||no(L("Not enough evidence",'当前结构没有足够线索'));
}
async function approveAll() {
    if (saveBusy||!connections.retained.length) return;
    saveBusy=true;
    const count=connections.retained.length;
    try {
        await api('approveInherited',{id:currentId,version:note.version,expected:connections.retained,requestId:uuid()});
        await refresh();
        notify(L("Approved ",'已通过 ')+count+L(" retained links",' 条继承关系'));
    } finally {saveBusy=false;}
}
async function proofHtml(id) {
    const data=await api('reason',{id,given:prefs.given});
    const lookup=v=>link(data.statements.find(s=>s.versionId===v).node);
    return data.proofs.map(p=>`<div class="proof">${tag(status[p.status])}
        ${p.proof.map(step=>`<p>${(step.premises||[]).map(lookup).join(' + ')} ${step.premises?' → ':''} ${lookup(step.conclusion)}
        <br>${esc(step.basis)} <small>${esc(step.ruleVersion??L("Premise",'前提'))}</small></p>`).join('')}</div>`).join('');
}
function closeSide() { workspace.classList.remove('drawer'); }
function rememberTab() {
    const t=tabs[active];
    let view;
    if (map.ready()) view=map.checkpoint();
    t.state={prefs:{...prefs,...(view?{manual:view.manual}:{})},section,camera:route?.camera??view?.camera,
        route:route?.request,scroll:$('.read-scroll')?.scrollTop||0,
        panels:['hiddenReader','wide','reading'].filter(c=>workspace.classList.contains(c))};
}
async function activateTab(index,closing=false) {
    if (!closing) rememberTab();
    active=index;
    const t=tabs[index],state=t.state;
    prefs=state?.prefs??defaults();
    section=state?.section??'article';
    for (const c of ['hiddenReader','wide','reading']) workspace.classList.toggle(c,state?.panels.includes(c)??false);
    const id=t.ids[t.at];
    // A cleared tab may still be looking at a particular neighbourhood.
    const neighborhood=!id&&state?.prefs.focus;
    await select(id,{remember:false,reset:!state,show:false,neighborhood});
    if (active!==index||t!==tabs[active]) return;
    if (state?.camera) map.restore(state.camera);
    if (state?.scroll&&$('.read-scroll')) $('.read-scroll').scrollTop=state.scroll;
    if (state?.route) await tracePath(state.route);
}
async function newPage(id=null,anchor) {
    rememberTab();
    prefs=defaults();
    workspace.classList.remove('wide','reading','hiddenReader');
    section='article';
    tabs.push(emptyTab());
    active=tabs.length-1;
    await select(id,{show:!!id,reset:true,anchor});
}
async function select(id,{remember=true,anchor,reset=false,show=true,snapshot,autoScale=false,keepView=false,neighborhood}={}) {
    const scroll=id===currentId&&!show?$('.read-scroll')?.scrollTop:0;
    const serial=++revision;
    ++routeSerial;
    const read=id&&(show||!workspace.classList.contains('hiddenReader'));
    const [data,article,links]=await Promise.all([snapshot??query(neighborhood||id,autoScale),read?api('read',{id,limit:4000000}):null,
        read?api('connections',{id,...options()}):{items:[],total:0,retained:[]}]);
    if (serial!==revision) return;
    if(data.unchanged){
        if(graph?.view!==data.unchanged)throw Error('View changed');
        graph.suggestions=data.suggestions;
        graph.peers=data.peers;
    }
    const reused=data===graph||!!data.unchanged;
    if(!reused)install(data);
    const row=article||names.get(id);
    if(!keepView)route=null;
    currentId=id||null;
    prefs.selected=currentId;
    prefs.omit=prefs.omit.filter(key=>key!==id);
    if (!id) {
        if(!keepView)prefs.focus=names.has(neighborhood)?neighborhood:'';
    } else if (!prefs.focus||reset||!names.has(prefs.focus)) prefs.focus=id;
    if (remember) {
        const t=tabs[active];
        if (currentId!==t.ids[t.at]) {t.ids.splice(++t.at,Infinity,currentId);}
    }
    note=row;
    connections=links;
    edges=links.items;
    if (!id) {
        inspect.replaceChildren();
        workspace.classList.remove('wide','reading');
        workspace.classList.add('hiddenReader');
    } else if (show) {
        workspace.classList.remove('hiddenReader');
        if (mobile()) workspace.classList.add('reading');
    }
    document.title=(id?note.title+' · ':'')+'CAgE Map';
    history.replaceState(null,'',id?'/#n/'+encodeURIComponent(id):'/');
    if (id&&(reset||show)) {
        const opened=saved('opened',[]);
        const name=field(row);
        if (!opened.includes(name)) quiet('opened',[...opened,name]);
    }
    if(reused&&renderedVocabulary===vocabulary)selectInTree(currentId);
    else paintSide();
    paintTabs();paintMap(reset);
    if (id&&(reset||show)) $('.tree-node.on')?.scrollIntoView({block:'nearest'});
    if (workspace.classList.contains('hiddenReader')) inspect.replaceChildren();
    else await paintReader(anchor);
    if (scroll&&serial===revision&&$('.read-scroll')) $('.read-scroll').scrollTop=scroll;
}
function visit(id,newTab=false,anchor,locate=false) {
    if (dialog.open && !dismiss()) return;
    closeSide();
    if (newTab) return guard(()=>newPage(id,anchor));
    section='article';
    if (locate||route||(!names.has(id)&&graph.local)) prefs.round=prefs.destinationRound=0;
    return guard(()=>select(id,{anchor,reset:true}));
}
async function refresh(id=currentId,show=false) {
    const seq=++revision;
    const [queue,terms,snapshot]=await Promise.all([api('pendingCount'),api('vocabulary'),query(id)]);
    if (seq!==revision) return;
    vocabulary=terms;
    pending=queue;
    stars=saved('stars',[]);
    await select(id,{snapshot,reset:!currentId||show,show:show||(!currentId&&!!id&&!mobile())});
}

function dismiss(force=false) {
    if ((!force&&saveBusy)||(!force&&dirty&&!confirm(L("Discard unsaved changes?",'放弃未保存的修改？')))) return false;
    dirty=false;
    modalRevision++;
    if (dialog.contains($('#notice'))) document.body.append($('#notice'));
    pictures?.dispose();pictures=null;
    dialog.close();
    queue=confirmation=reviewItem=null;
    dialog.replaceChildren();
    return true;
}
function modal(heading,body,cls='') {
    pictures?.dispose();pictures=null;
    modalRevision++;
    if (dialog.contains($('#notice'))) document.body.append($('#notice'));
    dirty=false;
    dialog.className=cls;
    dialog.innerHTML=`<div class="dialog-title"><h2 id="heading">${esc(heading)}</h2>${btn('close',L("Close",'关闭'),'dismiss')}</div>${body}`;
    dialog.setAttribute('aria-labelledby','heading');
    if (!dialog.open) dialog.showModal();
    dialog.scrollTop=0;
    dialog.querySelector('[autofocus]')?.focus();
}
function footer(action,label,extra='') {
    return `<div class="foot">${extra}${btn('check',label,action,'class="primary"',label)}</div>`;
}
function input(label,key,value='',props='') {
    return `<label>${label}<input name="${key}" value="${esc(value)}" ${props}></label>`;
}
function form() { return Object.fromEntries(new FormData($('dialog form'))); }
async function search(more=false) {
    const serial=++searchSerial,box=$('#results');
    if (!box) return;
    const offset=more?Number(box.dataset.next):0,q=$('#keyword').value;
    const secondaryField=box.dataset.secondary;
    const result=await api('search',{q,offset,limit:30,...(secondaryField?{field:secondaryField,fieldScope:'secondary'}:{})});
    if (serial!==searchSerial||!box.isConnected) return;
    const picking=box.closest('#picker');
    const source=dialog.querySelector('form')?.dataset.source;
    const cards=result.items.filter(r=>picking?.dataset.key!=='object'||r.id!==source)
        .map(r=>`<button data-action="${picking?'chooseNode':'visit'}" data-id="${esc(r.id)}">${dot(r)}<span>${esc(r.title)}</span>
        ${markers(r,palette)}<small title="${esc(fieldNames(r))}">${esc(picking?r.id:field(r))}</small></button>`).join('');
    box.querySelector('[data-action="loadMore"]')?.remove();
    if (!more) box.innerHTML='';
    box.insertAdjacentHTML('beforeend',(cards||no(L("No matches",'没有找到匹配的内容')))+(result.next?L("<button data-action=\"loadMore\">Load more</button>",'<button data-action="loadMore">加载更多</button>'):''));
    box.dataset.next=result.next;
}
async function find(q=tabs[active].q,secondaryField) {
    closeSide();
    modal(secondaryField?L('Secondary field','副领域')+' · '+secondaryField:L("Search library",'搜索知识'),`<div class="query">${icon('search')}<input id="keyword" placeholder="${L("Title, field, tag, ID or text","标题、领域、标签、ID 或正文")}" value="${esc(q)}" autofocus autocomplete="off">
        ${secondaryField?'':btn('star',L("Save search",'保存搜索'),'saveSearch')}</div><div class="results" id="results"></div>`,'find');
    if (secondaryField) $('#results').dataset.secondary=secondaryField;
    $('#keyword').select();
    await search();
}
// Keep the form, pending edits and caret intact while looking outside the snapshot.
async function pick(key) {
    const pop=document.createElement('dialog');
    pop.id='picker';
    pop.dataset.key=key;
    pop.setAttribute('aria-label',L("Choose from library",'从全库选择节点'));
    pop.innerHTML=`<div class="query">${icon('search')}<input id="keyword" autofocus maxlength="256" placeholder="${L("Search by name or ID","在全库中搜索标题或 ID")}">
        ${btn('close',L("Cancel",'取消选择'),'cancelPick')}</div><div class="results" id="results"></div>`;
    pop.onclose=()=>pop.remove();
    document.body.append(pop);
    pop.showModal();
    await search();
}
let draft,pictures;
const pill=(label,action,props='')=>`<button type="button" class="pill" data-action="${action}" ${props}>${esc(label)}${icon('down',13)}</button>`;
const named=(name,label)=>pill(label,'pick','data-key="'+name+'"');
const relationOptions=()=>vocabulary.predicates.map(t=>t.value);
function chooseNode(button) {
    const pop=$('#picker'),key=pop.dataset.key,id=button.dataset.id;
    knownTitles.set(id,button.querySelector('span').textContent);
    pop.close();
    if (key==='wiki') return insert('[['+id+']]');
    if (key==='append') {
        if (draft.links.length>=64) return notify(L('Up to 64 links per node at creation','新建时最多添加 64 条关联'));
        draft.links.push({object:id,predicate:defaultRelation(),basis:''});
        dirty=true;
        paintLinks();
        return;
    }
    const el=dialog.querySelector('[data-key="'+key+'"]');
    el.outerHTML=named(key,title(id));
    dialog.querySelector('input[name="'+key+'"]').value=id;
    if (key==='object') dirty=true;
}
function defaultRelation() {return vocabulary.predicates.find(t=>['使用','Uses'].includes(t.value))?.value||'Uses';}
function infoChips() {
    const title=key=>({field:L('Field','领域'),kind:L('Type','类型'),tags:L('Tags','标签')})[key];
    const item=key=>pill(draft[key],'chooseMeta','aria-label="'+title(key)+'" data-key="'+key+'"');
    $('#infoChips').innerHTML=`<span>${title('field')}</span>${item('field')}${extraFields(draft)}<span>${title('kind')}</span>${item('kind')}
        <i></i>${draft.tags.map(t=>`<button type="button" class="pill" data-action="removeTag" data-q="${esc(t)}">${esc(t)}${icon('close',12)}</button>`).join('')}
        ${btn('tag',title('tags'),'chooseMeta','data-key="tags" class="pill"',draft.tags.length?'':title('tags'))}`;
}
function chooseMeta(button) {
    const key=button.dataset.key;
    if (key==='kind') return choices(button,{label:L('Select or create type','选择或新建类型'),items:vocabulary.kind.map(t=>t.value),
        value:draft.kind,custom:120,change(value){draft.kind=value;dirty=true;infoChips();}});
    if (key!=='tags') return chooseField(button,draft,fieldOptions(),()=>{dirty=true;infoChips();});
    choices(button,{label:L('Choose tags','选择固定标签'),
        items:[...new Set([...vocabulary.tags.map(t=>t.value),...draft.tags])],
        value:draft.tags,custom:64,multiple:true,maxItems:40,
        change(value){draft.tags=value;dirty=true;infoChips();}});
}
function paintLinks() {
    const name=$('#editor').elements.title.value.trim()||L('This node','当前节点');
    $('#draftLinks').innerHTML=draft.links.map(({object,predicate,basis},i)=>`<div class="draft-edge" data-index="${i}">
        <span class="from">${esc(name)}</span>${icon('arrow',15)}<strong>${esc(title(object))}</strong>
        ${pill(predicate,'choosePredicate','data-index="'+i+'"')}
        <button type="button" class="evidence ${basis?'':'missing'}" data-action="evidence" data-index="${i}" title="${esc(basis)}">
            ${icon(basis?'edit':'add',13)}<span>${esc(basis||L('Evidence','依据'))}</span></button>
        ${btn('close',L('Remove link','移除关系'),'removeLink','data-index="'+i+'"')}</div>`).join('');
    $('#draftLinks').hidden=!draft.links.length;
}
function editEvidence(index) {
    const button=$('[data-action="evidence"][data-index="'+index+'"]');
    if (!button) return;
    const box=document.createElement('input');
    box.className='active-evidence';
    box.setAttribute('aria-label',L('Evidence','依据'));
    box.maxLength=8000;
    box.placeholder=L('Why are these connected?','这条关系的依据');
    box.value=draft.links[index].basis;
    box.oninput=()=>{draft.links[index].basis=box.value;dirty=true;};
    box.onkeydown=e=>{
        if (e.key==='Escape'||e.key==='Enter') {e.preventDefault();e.stopPropagation();box.blur();}
    };
    box.onblur=()=>{
        const basis=draft.links[index].basis.trim();
        draft.links[index].basis=basis;
        button.querySelector('svg').outerHTML=icon(basis?'edit':'add',13);
        button.querySelector('span').textContent=basis||L('Evidence','依据');
        button.title=basis;
        button.classList.toggle('missing',!basis);
        box.replaceWith(button);
    };
    button.replaceWith(box);
    box.focus();
}
async function editor(row,anchor,imported,initialField) {
    const serial=modalRevision;
    await loadReader();
    if(serial!==modalRevision)return;
    const newNode=!row,body=row?.markdown??imported?.markdown??'';
    draft={field:row?field(row):initialField||field(names.get(anchor)),secondaryFields:secondary(row).slice(),kind:row?kind(row):'Note',
        tags:row?.facets.tags?.slice()||[],links:anchor?[{object:anchor,predicate:defaultRelation(),basis:''}]:[]};
    modal(newNode?L("New node",'新建节点'):L("Edit node",'编辑节点'),`<form id="editor">
        <details class="metadata" ${newNode?'open':''}><summary data-caption="${L('Properties','节点属性')}">${icon('down',15)}<span>${esc(row?.title??L("Node properties",'节点属性'))}</span>${icon('filter',15)}</summary>
        <div class="edit-heading"><input name="title" aria-label="${L('Title','标题')}" required maxlength="200" ${newNode?'autofocus':''} value="${esc(row?.title??imported?.title)}" placeholder="${L('Untitled node','输入标题')}">
        ${newNode?btn('add',L('Add link','添加关联'),'pick','class="pill" data-key="append"',L('Add link','添加关联')):''}</div>
        <div id="infoChips"></div>${newNode?'<div id="draftLinks"></div>':''}
        </details><div class="editorbar"><b>Markdown</b>${btn('link',L("Insert internal link",'插入内部链接'),'wiki')}
            ${btn('picture',L("Insert image",'插入配图'),'picture')}
            <button type="button" data-action="math" aria-label="${L("Insert formula","插入公式")}" title="${L("Insert formula","插入公式")}">∑</button>${btn('book',L("Toggle preview",'切换预览'),'preview')}</div>
        <div class="split"><textarea aria-label="${L('Markdown','Markdown 正文')}" name="markdown" spellcheck="false" placeholder="${L("Write Markdown or LaTeX…","输入 Markdown 或 LaTeX…")}" required>${esc(body)}</textarea>
            <article id="preview"></article></div>
        <div class="foot"><span>${newNode?'':row.id===currentId&&!edges.length?'v'+row.version:L("Editing title or text reopens link review",'修改标题或正文后，关联将保留并待复核')}</span>
        ${btn('check',L("Save",'保存'),'saveNode','class="primary"',L("Save",'保存'))}</div></form>`,'editor'+(config.preview?'':' source-only'));
    const el=$('#editor');
    pictures=attachPictures(el,{guard,insert,initial:imported?.images});
    $('#preview').innerHTML=markdown(body,names,pictures.items);
    attachLatex(el.elements.markdown,config,L);
    infoChips();
    if (newNode) paintLinks();
    el.addEventListener('invalid',e=>{if (e.target.closest('.metadata')) el.querySelector('.metadata').open=true;},true);
    el.elements.title.oninput=()=>{
        $('.metadata summary span').textContent=el.elements.title.value||L("Node properties",'节点属性');
        el.querySelectorAll('.from').forEach(n=>n.textContent=el.elements.title.value||L('This node','当前节点'));
    };
    dirty=!!imported;
    el.dataset.id=row?.id??imported?.id??'n-'+uuid();
    el.dataset.version=row?.version??'';
    el.dataset.request=uuid();
    let preview;
    el.oninput=e=>{
        dirty=true;
        if (e.target.name!=='markdown') return;
        clearTimeout(preview);
        preview=setTimeout(()=>{
            if (el.isConnected) previewFigures($('#preview'),markdown(el.elements.markdown.value,names,pictures.items));
        },130);
    };
}
function choosePredicate(button) {
    const i=button.dataset.index;
    const value=i===undefined?$('input[name=predicate]').value:draft.links[i].predicate;
    choices(button,{label:L('Select or create relation','选择或新建关系'),items:relationOptions(),value,custom:64,
        change(next){
            dirty=true;
            if (i===undefined) {
                $('input[name=predicate]').value=next;
                button.outerHTML=pill(next,'choosePredicate');
            } else {draft.links[i].predicate=next;paintLinks();}
        }});
}
function linkDialog(other,source=currentId) {
    if (!source) return;
    const predicate=defaultRelation();
    modal(L("Add link",'新建关系'),`<form class="form" data-source="${esc(source)}">
      <div class="link-summary"><strong>${esc(title(source))}</strong>${icon('arrow',16)}
        <input type="hidden" name="object" value="${esc(other||'')}">${named('object',other?title(other):L('Choose node','选择节点'))}</div>
      <div class="choice-row"><span>${L('Relation','关系')}</span><input type="hidden" name="predicate" value="${esc(predicate)}">${pill(predicate,'choosePredicate')}</div>
      <textarea name="basis" required rows="2" maxlength="8000" aria-label="${L('Evidence','依据')}" placeholder="${L('Evidence for this link','填写这条联系的依据')}" autofocus></textarea>
      ${conditions(L("Conditions",'适用条件'),[])}
      <details class="advanced"><summary>${icon('down',15)}${L('Weight & confidence','权重与置信度')}</summary><div class="pair">
      ${input(L("Weight",'权重'),'weight',1,'type="number" step="any" min="0" required')}
      ${input(L("Confidence",'置信度'),'confidence',1,'type="number" step=".01" min="0" max="1" required')}</div></details>
      ${footer('saveLink',L("Create link",'建立关系'))}</form>`);
    $('dialog form').oninput=()=>dirty=true;
}
function term(t={value:true}) {
    const interval=t.value===undefined;
    return `<details class="term" ${t.scope?'':'open'}><summary>${icon('down',14)}<span>${t.scope?describeTerm(t):L('New condition','新条件')}</span></summary>
        <div><input aria-label="${L("Scope","适用范围")}" placeholder="${L("Scope, e.g. medium","范围，如介质")}" value="${esc(t.scope)}">
          <input aria-label="${L("Condition","条件名称")}" placeholder="${L("Name, e.g. uniform","条件，如均匀")}" value="${esc(t.name)}">
          <select aria-label="${L("Value","条件取值")}" class="operator">${opt('yes',L("True",'成立'),t.value?'yes':'')}${opt('no',L("False",'不成立'),t.value===false?'no':'')}${opt('range',L("Interval",'区间'),interval?'range':'')}</select>
          ${btn('close',L("Remove condition",'移除此条件'),'removeTerm')}</div>
        <div class="bounds" ${interval?'':'hidden'}>
          <select aria-label="${L("Lower endpoint","下界开闭")}">${opt('closed','[',null)}${opt('open','(',t.openMin?'open':'')}</select>
          <input aria-label="${L("Lower bound","下界")}" placeholder="${L("Lower bound","下界")}" type="number" step="any" value="${esc(t.min)}">
          <input aria-label="${L("Upper bound","上界")}" placeholder="${L("Upper bound","上界")}" type="number" step="any" value="${esc(t.max)}">
          <select aria-label="${L("Upper endpoint","上界开闭")}">${opt('closed',']',null)}${opt('open',')',t.openMax?'open':'')}</select>
          <input aria-label="${L("Unit","单位")}" placeholder="${L("Unit","单位")}" value="${esc(t.unit)}"></div>
    </details>`;
}
function conditions(label,value) {
    return `<div class="conditions"><div class="line">${label}${btn('add',L("Add condition",'添加条件'),'addTerm')}</div>
        <div id="terms">${value.map(term).join('')}</div></div>`;
}
function parseTerms() {
    return [...document.querySelectorAll('.term')].map(row=>{
        const [scope,name,op,lo,min,max,hi,unit]=[...row.querySelectorAll('input,select')].map(el=>el.value.trim());
        if (!scope||!name) throw Error(L("Enter a scope and condition name",'请填写范围和条件名称'));
        if (op!=='range') return {scope,name,value:op==='yes'};
        if (!unit||(!min&&!max)) throw Error(L("Enter a unit and at least one bound",'请填写单位和至少一端边界'));
        if (min&&max&&(+min>+max||(+min===+max&&(lo==='open'||hi==='open')))) throw Error(L("Empty interval",'区间为空'));
        return {scope,name,unit,...(min?{min:+min,openMin:lo==='open'}:{}),...(max?{max:+max,openMax:hi==='open'}:{})};
    });
}
function describeTerm(t) {
    return esc(t.scope+' · '+t.name+' '+(t.value===undefined?
        (t.min===undefined?'(−∞':(t.openMin?'(':'[')+t.min)+', '+(t.max===undefined?'∞)':t.max+(t.openMax?')':']'))+' '+t.unit:
        t.value?L("True",'成立'):L("False",'不成立')));
}
async function save(action) {
    if (saveBusy||!$('dialog form').reportValidity()) return;
    saveBusy=true;
    try {
        const data=form();
        let id=currentId;
        if (action==='saveLink') {
            id=$('dialog form').dataset.source;
            if (!data.object) return await pick('object');
            await api('link',{...data,id:'e-'+uuid(),subject:id,requestId:uuid(),conditions:parseTerms(),
                weight:Number(data.weight),confidence:Number(data.confidence)});
            section='relations';
        } else {
            const state=$('#editor').dataset;
            id=state.id;
            const {field,secondaryFields,kind,tags,links}=draft;
            const missing=links.findIndex(e=>!e.basis.trim());
            if (missing>=0) {
                $('.metadata').open=true;
                editEvidence(missing);
                throw Error(L('Add evidence for each link','每条关联都需要依据'));
            }
            const newTags=tags.filter(value=>!vocabulary.tags.some(t=>t.value===value));
            const args={...data,id,field,secondaryFields,kind,tags,...(newTags.length?{newTags}:{}),...(links.length?{links}:{}),requestId:state.request};
            if (state.version) args.version=Number(state.version);
            const figures=await pictures.collect(data.markdown);
            if(figures.length)args.figures=figures;
            await api(state.version?'revise':'create',args);
            section='article';
            quiet('opened',[...new Set([...saved('opened',[]),field])]);
        }
        dismiss(true);
        await refresh(id,true);
        notify(L("Saved",'已保存'));
    } finally { saveBusy=false; }
}
function facts(e) {
    return `<div class="assertion"><div class="line">${link(e.subject,e.subjectTitle)} ${lineKey(e.predicate)} ${esc(e.predicate)} → ${link(e.object,e.objectTitle)}</div>
        <p>${esc(e.basis)}</p>
        ${e.conditions.length?`<p>${e.conditions.map(describeTerm).join('<br>')}　${esc(verdict[e.verdict]??'')}</p>`:''}
        <details><summary>${originName[e.origin]} · ${e.review==='verified'?L("Reviewed",'已审核'):e.inherited?L("Review needed",'继承待审'):L("Review queue",'待审核')} ${icon('down',14)}</summary>
        <dl><dt>${L("Weight","权重")}</dt><dd>${e.weight}</dd><dt>${L("Confidence","置信度")}</dt><dd>${e.confidence}</dd>
        <dt>${L("Author","创建者")}</dt><dd>${esc(e.actor)}</dd><dt>ID</dt><dd>${esc(e.id)} · v${e.version}</dd></dl></details></div>`;
}
async function edgeDialog(edge) {
    if (edge.flow) {
        const f=edge.flow;
        const visible=edge.shown!=null&&edge.shown!==f.count;
        const trend=edge.trend;
        modal(L("Group connection",'跨单元联系'),`<div class="body">
            <p>${tag('L'+f.sourceRound,'teal')} ${esc(edge.a.title)} → ${tag('L'+f.destinationRound,'teal')} ${esc(edge.b.title)}</p>
            ${visible?`<small>${L('On canvas','当前可见')} ${edge.shown} / ${f.count}</small>`:''}
            <dl><dt>${L("Links","联系数")}</dt><dd>${f.count}</dd><dt>${L("Share","份额")}</dt><dd>${(100*f.share).toFixed(1)}%</dd>
            <dt>${L("Lift","相对基准")}</dt><dd>${f.lift.toFixed(2)}${L("×"," 倍")}</dd><dt>${L("Contributors","贡献节点")}</dt><dd>${f.contributors}</dd>
            <dt>${L('After removing any one target','移除任一目标后至少保留')}</dt><dd>${f.survivors} ${L('contributors','个贡献节点')}</dd>
            ${trend?`<dt>${L('Prerequisite trend within this link','本条联系内的前置趋势')}</dt>
                <dd>${trend.net>0?'→':'←'} ${L('net','净差')} ${Math.abs(trend.net)}</dd>
                <dt>${L('Removing any one member','移除任一成员后')}</dt><dd>${trend.margin>0?
                    L('Holds · min. lead ','方向保持 · 最小净差 ')+trend.margin:trend.margin===0?
                    L('May tie','可能持平'):L('May reverse','可能反转')}</dd>`:''}</dl>
            <h3>${L("Source links","原始联系")}</h3>${f.contacts.map(c=>`<p>${link(c.subject)} → ${link(c.object)}　${esc(c.types.join('、'))} ${c.evidence.map(id=>btn('info',L('Inspect link','查看关系依据'),'edge','data-id="'+esc(id)+'"')).join('')}</p>`).join('')}</div>`);
        return;
    }
    const onPath=route?.edgeIds.includes(edge.id);
    const e=(!onPath&&edges.find(e=>e.id===edge.id))||await api('assertion',{id:edge.id,given:onPath?route.request.given:prefs.given});
    if (e.inherited) {
        reviewItem={...e,type:'assertion'};
        return modal(L("Retained link",'继承关系'),`<div class="body">${facts(e)}</div>${footer('acceptEdge',L("Approve",'通过'),btn('close',L("Reject",'驳回'),'rejectEdge','',L("Reject",'驳回')))}`);
    }
    modal(L("Assertion",'显式断言'),`<div class="body">${facts(e)}<div class="foot">${btn('close',L("Revoke this link",'撤销这条断言'),'revoke','data-id="'+esc(e.id)+'" data-version="'+e.version+'"',L("Revoke link",'撤销断言'))}</div></div>`);
}
function lensInfo() {
    const {lens,analysis}=graph;
    const description={
        whole:L('Merge nodes with mutually strong contact patterns. Each directed pair counts once.','按相互紧密的接触模式聚合，每对有向端点计一次。'),
        roles:L('Separate outgoing and incoming roles. A node can belong to different groups in each direction.','发出与接收分开聚合，同一节点在两个方向可以分属不同群组。'),
        strength:L('Closest direct links by confidence × weight / (1 + weight). Only the strongest link per pair counts.','直接联系按置信度 × 权重 / (1 + 权重) 计分。同一对节点仅计最强一条。'),
        foundations:L('Which nodes draw on the same inputs? Common methods and prerequisites bring them closer.','哪些节点依赖相同的基础？共同使用的方法和前提使它们更接近。'),
        applications:L('Which inputs occur together in downstream work? A shared application brings them closer.','哪些基础在下游共同出现？被同一应用使用使它们更接近。')
    };
    const profile=lens==='foundations'||lens==='applications';
    const label=lenses().find(([k])=>k===lens)[1];
    modal(label,`<div class="body">
        ${diagram(lens)}<p>${description[lens]}</p>
        ${profile?`<p>${L('A → B means A uses B for Uses, Requires, Instance of and Reduces to. Derives, Defines and Implies run the other way.','Uses、Requires、Instance of、Reduces to 及对应中文关系中，A → B 表示 A 依赖 B。Derives、Defines、Implies 方向相反。')}</p>
        <p>${L('Overlap = 1 − Hellinger distance². Broadly shared inputs count less. Each example shows one supporting pair of links.','相近度 = 1 − 海林格距离²。普遍共享的依据权重较低，每个示例列出一对支持它的关系。')}</p>`:''}
        ${analysis?`<p>${L('Dotted rings mark nearby groups. Group scores divide their shared affinity by the geometric mean of their total affinity.','虚线环标出相近单元。组间分数为两组间的亲密度之和，除以两组各自总亲密度的几何平均。')}</p><p>${L('Only reviewed links with satisfied conditions contribute. Contradictions do not add affinity. Groups never create assertions.','仅使用已审核且条件满足的联系。矛盾关系不增加亲密度，聚合不会写入断言。')}</p>
        ${tag(analysis.pairs+L(' pairs',' 对联系'))} ${analysis.recommended?tag(L('Suggested L','建议层 L')+analysis.recommended,'teal'):''}
        ${analysis.limited?`<p>${L('Limited candidate search. Broad anchors skipped','已限制候选范围。跳过的宽泛依据数')} ${analysis.skippedAnchors} · ${L('Trimmed entries','裁剪的候选条目')} ${analysis.trimmed}</p>`:''}`:''}
    </div>`);
}
function affinityRow(row,peer=false) {
    const {via,id,left,right,score,evidence}=row;
    const detail=via?`${prefs.lens==='foundations'?L('Input','共同基础'):L('Use','共同应用')} ${link(via)}`:L('Direct link','直接联系');
    const sources=evidence.map((key,i)=>{
        const e=graph.edges.find(e=>e.id===key);
        const label=e?title(e.subject)+' → '+e.predicate+' → '+title(e.object):L('Source link','原始联系')+' '+(i+1);
        return btn('file',label,'edge','data-id="'+esc(key)+'"',String(i+1));
    }).join('');
    return `<div class="affinity-row"><div>${peer?link(id):link(left)+' · '+link(right)}<b>${score.toFixed(3)}</b>
        ${peer?btn('route',L('Show path on map','在图谱中显示路径'),'trace','data-id="'+esc(id)+'"'):''}</div>
        <div><small>${detail}</small>${sources}</div></div>`;
}
function relatedGroups(g) {
    if (!g.near?.length) return '';
    const view=graph.companion||graph;
    const label=representatives(view,names);
    return `<h3>${L('Nearby groups','相近单元')}</h3>${g.near.map(row=>{
        const other=view.groups.find(group=>group.id===row.group);
        return `<details class="nearby"><summary>${icon('right',14)}${esc(label(other).title)}
            <small>${row.count} ${row.count===1?L('pair','对'):L('pairs','对')}</small><b>${row.score.toFixed(3)}</b></summary>
            ${affinityRow(row.example)}${btn('layers',L('Open group','查看单元'),'group','class="group-link" data-id="'+esc(row.group)+'"',L('Open group','查看单元'))}</details>`;
    }).join('')}`;
}
function groupDialog(g) {
    const [lens,level]=g.id.split('/');
    const title=lenses().find(([key])=>key===lens)?.[1];
    modal(L("Group",'观察单元'),`<div class="body"><div class="line">${tag(title+' · L'+level,'teal')} ${g.members.length} ${L("members","个成员")}</div>
    ${graph.analysis?'':`<p class="muted">${L('Largest difference in outgoing distributions','成员与整体的最大出向分布差异')} ${(g.error*100).toFixed(1)}%</p>`}
    ${g.example?`<h3>${L('Strongest pair','最紧密的一对')}</h3>${affinityRow(g.example)}`:''}
    ${relatedGroups(g)}
    ${g.example||g.near?`<h3>${L('Members','成员')}</h3>`:''}
    ${g.members.map(id=>`<div class="line relation">${dot(names.get(id))}${link(id)}<small>${g.senders.includes(id)?L("Outgoing ",'发出 '):''}${g.receivers.includes(id)?L("Incoming",'接收'):''}</small>
        ${btn('focus',L("Show nodes",'回到节点层'),'drill','data-id="'+esc(id)+'"')}</div>`).join('')}</div>`);
}
function filterRow(label,key,items,selected) {
    return `<label class="choice-row"><span>${label}</span><select name="${key}" aria-label="${label}">${items.map(([k,v])=>opt(k,v,selected)).join('')}</select></label>`;
}
function filterDialog(openRoute=false) {
    const {mode,origin,category,kind,tag,met,predicateFilter,given,destinationRound,lens}=prefs;
    const any=['',L('Any','全部')];
    const terms=(k)=>[any,...vocabulary[k].map(t=>[t.value,t.value])];
    const endpoint=(key,id)=>`<input type="hidden" name="${key}" value="${esc(id||'')}">${named(key,id?title(id):key==='start'?L('Start node','起点'):L('End node','终点'))}`;
    const req=route?.request;
    modal(L("View & filters",'视角与筛选'),`<form class="form filters">
      <details class="advanced path-options" ${openRoute||route?'open':''}><summary>${icon('route',16)}${L('Path','路径')}${icon('down',15)}</summary>
        <div class="path-endpoints">${endpoint('start',req?.id||currentId)}${icon('arrow')}${endpoint('target',req?.target)}</div>
        <div class="path-options-row">
        ${filterRow(L('Direction','方向'),'direction',[['both',L('Both','双向')],['forward',L('Forward','顺向')],['reverse',L('Reverse','逆向')]],req?.direction||config.direction)}
        ${filterRow(L('Steps','步数'),'depth',Array.from({length:24},(_,i)=>[i+1,i+1]),req?.depth||config.pathDepth)}
        ${btn('route',L('Show path','显示路径'),'findPath','class="accent"',L('Show','显示'))}</div></details>
      <details class="advanced" ${openRoute?'':'open'}><summary>${icon('graph',16)}${L('View','视图')}${icon('down',15)}</summary>
        ${prefs.surface==='universe'?'':filterRow(L('Layout','布局'),'mode',[['network',L('Branches','分支')],['field',L('Field','按领域')],['layers',L('Layers','方向分层')]],mode)}
        ${filterRow(L('Organization','组织方式'),'lens',lenses(),lens)}
        <div class="choice-row"><span>${L('Scale','尺度')}</span><div>${['round','destinationRound'].map((key,i)=>`<select aria-label="${i?L('To scale','目标层'):L('From scale','出发层')}" name="${key}">${graph.rounds.map(k=>opt(k,'L'+k,i?destinationRound:prefs.round)).join('')}</select>`).join(icon('arrow',15))}</div></div>
      </details>
      <details class="advanced" ${openRoute?'':'open'}><summary>${icon('filter',16)}${L('Filters','筛选')}${icon('down',15)}</summary>
        ${filterRow(L('Field','领域'),'category',terms('field'),category)}
        ${filterRow(L('Type','类型'),'kind',terms('kind'),kind)}
        ${filterRow(L('Tag','标签'),'tag',terms('tags'),tag)}
        ${filterRow(L('Source','来源'),'origin',[any,...Object.entries(originName)],origin)}
        ${filterRow(L('Relation','关系'),'predicate',[any,...[...new Set([...graph.predicates,...vocabulary.predicates.map(p=>p.value)])].map(p=>[p,p])],(req?req.predicateFilter:predicateFilter)?.[0])}
        <label class="check"><input type="checkbox" name="met" ${met?'checked':''}>${L('Only links with satisfied conditions','仅显示条件成立的连线')}</label>
      </details>
      ${conditions(L("Context",'当前上下文'),req?.given??given)}
      ${footer('apply',L("Apply",'应用'),btn('rotate',L("Restore automatic layout",'恢复自动布局'),'layout')+btn('filter',L("Clear filters",'清空筛选'),'clear','',L("Reset filters",'重置筛选')))}</form>`);
}
async function apply(clear) {
    const a=clear?{}:form(),before={...prefs};
    Object.assign(prefs,{hidden:[],manual:clear?undefined:prefs.manual,omit:clear?[]:prefs.omit,
        category:a.category||'',kind:a.kind||'',tag:a.tag||'',origin:a.origin||'',met:!!a.met,mode:a.mode||(prefs.surface==='universe'?before.mode:config.mode),
        predicateFilter:a.predicate?[a.predicate]:undefined,given:clear?[]:parseTerms(),round:Number(a.round||0),
        destinationRound:Number(a.destinationRound||0),lens:a.lens||'whole'});
    try {
        const autoScale=prefs.lens!==before.lens&&prefs.round===before.round&&prefs.destinationRound===before.destinationRound;
        await select(currentId,{show:false,reset:true,autoScale});
        if (!autoScale&&(prefs.round!==Number(a.round||0)||prefs.destinationRound!==Number(a.destinationRound||0)))
            notify(L("Scale unavailable. Showing nodes.",'筛选后原尺度不可用，已返回节点层'));
        dismiss();
    } catch(e) { Object.assign(prefs,before);throw e; }
}
function clearRoute() {
    ++routeSerial;
    const prior=route?.camera;
    route=null;
    paintMap(false);
    if (prior) map.restore(prior);
}
async function showPath() {
    const {start:id,target,depth,direction,predicate}=form();
    if (!id||!target) return pick(!id?'start':'target');
    return tracePath({id,target,direction,depth:Number(depth),given:parseTerms(),predicateFilter:predicate?[predicate]:undefined});
}
async function tracePath(request) {
    if (!request.id||!request.target||request.id===request.target) throw Error(L('Choose two different nodes','请选择两个不同的节点'));
    const serial=++routeSerial;
    const result=await api('path',request);
    if (serial!==routeSerial) return;
    if (result.status!=='found') {
        if (route) clearRoute();
        return notify(result.status==='truncated'?L('Search limit reached','已达访问预算'):L('No eligible path within this limit','限定步数内未找到路径'));
    }
    if (dialog.open) dismiss();
    for (const n of result.nodes) knownTitles.set(n.id,n.title);
    const camera=route?.camera||(map.ready()?map.checkpoint().camera:null);
    route={...result,request,camera,ids:[request.id,...result.path.map(h=>h.to)],edgeIds:result.path.flatMap(h=>h.fact.supports.map(e=>e.id))};
    workspace.classList.remove('wide','reading');
    if (note) paintHeaderMode();
    paintMap(true);
}
let queue,confirmation;
function queuePage(offset) {
    confirmation=null;
    modal(L('Review queue','待审核'),queue.list(offset),'queue');
    queue.bind(dialog.querySelector('.queue-list'));
}
async function inbox(offset=0,preferTags=false) {
    closeSide();
    const serial=modalRevision,rows=await api('reviewQueue');
    if(serial!==modalRevision)return;
    pending={total:rows.length};
    paintSide();
    queue=reviewQueue(rows,originName,preferTags);
    queuePage(offset);
}
function confirmSelection(accept,single) {
    const plan=queue.plan(accept,single);
    if(!plan.items.length)return;
    if(single&&!plan.extra&&!plan.destructive&&!plan.tags)return submitSelection(plan);
    confirmation=plan;
    const label=plan.tags?(accept?L('Approve tags','通过标签'):L('Reject tags','驳回标签')):
        plan.destructive?L('Confirm approval','确认通过'):accept?L('Approve','通过'):L('Reject','驳回');
    modal(label+' · '+plan.items.length,plan.body+`<div class="foot">
        <button data-action="inboxPage" data-index="${queue.offset}">${L('Back','返回')}</button>
        <button data-action="confirmBatch" class="primary ${accept&&!plan.destructive?'':'queue-reject'}">${label}</button></div>`);
}
async function submitSelection({accept,items,tags=false}) {
    if(saveBusy)return;
    const offset=queue.offset;
    saveBusy=true;
    dialog.inert=true;
    try {
        await api(tags?'reviewTags':'reviewMany',{items,accept,requestId:uuid()});
        const removed=accept?items.filter(r=>r.type==='removeNode'):[];
        await refresh(removed.length?forgetTrashed(removed):currentId);
        await inbox(offset,tags);
    } catch(e) {
        if(['Review conflict','Revision conflict','Pending endpoints','Removal version changed','Removal target unavailable'].includes(e.message))await inbox(offset,tags);
        throw e;
    } finally {dialog.inert=false;saveBusy=false;}
}
function draftHtml(r) {
    return `<h2>${esc(r.title)}</h2><p>${esc(fieldNames(r))} / ${esc(kind(r))}　${tags(r)}</p><article>${markdown(r.markdown,names)}</article>`;
}
function affectedRows(rows) {
    return rows.items.map(e=>`<details><summary>${lineKey(e.predicate)}<span>${esc(e.subjectTitle)} → ${esc(e.objectTitle)}</span>
        <small>${esc(e.predicate)}${e.status==='pending'?L(' · Pending',' · 待审'):''}</small>${icon('down',14)}</summary>
        <p>${esc(e.basis)}</p>${e.conditions.map(describeTerm).join('<br>')}</details>`).join('')+
        (rows.next?btn('down',L('More links','更多关系'),'moreAffected','data-index="'+rows.next+'"',L('More','更多')):'');
}
async function review(index) {
    const r=queue.items[index],serial=modalRevision;
    if(['node','edit','removeNode'].includes(r.type))await loadReader();
    if(serial!==modalRevision||!dialog.open)return;
    let content,comparison,affected;
    if (r.type==='tag'){
        content=`<div class="tag-review"><h2>${icon('tag',18)} ${esc(r.value)}</h2>
            <small>${L('Proposed for','申请使用此标签的节点')} · ${r.targets.length}</small>
            ${r.targets.map(n=>`<p>${esc(n.title)} <small>${esc(n.id)} · v${n.version}</small></p>`).join('')}</div>`;
    } else if (r.type==='removeNode'||r.type==='removeLink') {
        const node=r.type==='removeNode';
        const target=await api(node?'read':'assertion',{id:r.id,...(node?{limit:4000000}:{})});
        if(target.version!==r.version)throw Error('Review conflict');
        if(node)affected=await api('affected',{id:r.id});
        content=`<h3 class="danger">${node?L('Move to Trash','移入垃圾桶'):L('Revoke link','撤销关系')}</h3>
            <small>${esc(r.id)} · v${r.version}</small><p>${esc(r.reason)}</p>
            ${node?draftHtml(target):facts(target)}`;
    } else if (r.type==='edit') {
        [comparison,affected]=await Promise.all([api('proposal',{batch:r.batch}),api('affected',{id:r.id}),import('/diff.mjs')]);
        content=`<div class="review-summary"><strong>${esc(comparison.prior.title)}</strong> <small>v${comparison.prior.version} → ${L('Proposed','候选版本')}</small></div>
            <div id="comparison"></div>`;
    } else if (r.type==='node') {
        const [draft,placement,links]=await Promise.all([api('read',{id:r.id,limit:4000000}),api('locate',{id:r.id,limit:4}),api('affected',{id:r.id})]);
        affected=links;
        const requests=queue?.proposals.get(r.id);
        const separate=requests?`<p class="tag-review"><small>${L('Separate tag review','标签单独审核')} · ${requests.map(esc).join(' · ')}</small></p>`:'';
        content=draftHtml(draft)+separate+L("<h3>Placement</h3>",'<h3>位置候选</h3>')+placement.candidates.top.map(c=>link(c.id)).join(' · ');
    } else {
        const detail=await api('pendingLink',{id:r.id,version:r.version,batch:r.batch});
        content=facts({...r,...detail});
    }
    if (serial!==modalRevision||!dialog.open) return;
    reviewItem=r;
    if (affected?.total) content+=`<details class="affected" open><summary>${icon('link',16)}
        ${r.type==='edit'||r.type==='removeNode'?L('Affected links','受影响关系'):L('Proposed links','提议关系')} · ${affected.total} ${icon('down',14)}</summary>
        <div>${affectedRows(affected)}</div></details>`;
    if (comparison&&affected.total) content+=`<small>${L("Approving this revision will return its links to review.","接受修订后，已有关系将转为待审核。")}</small>`;
    modal(L("Review · ",'审核 · ')+originName[r.origin],`<div class="body">${content}</div>${footer('accept',L("Approve",'通过'),
        btn('back',L('Back to queue','返回审核队列'),'inboxPage','class="back-queue" data-index="'+queue.offset+'"',L('Queue','队列'))+
        btn('close',L("Reject",'驳回'),'reject','',L("Reject",'驳回')))}`,comparison?'diff':'');
    if (comparison) compare($('#comparison'),comparison,draftHtml);
}
async function decide(accept,fromMap=false) {
    if(!fromMap)return confirmSelection(accept,reviewItem);
    const {type,id,batch,version}=reviewItem;
    if (saveBusy) return;
    saveBusy=true;
    try {
        await api('review',{type,id,batch,version,accept,requestId:uuid()});
        await refresh();
        dismiss(true);
    } finally { saveBusy=false; }
}
async function versions() {
    const data=await api('history',{id:currentId});
    modal(L("Version history",'历史版本'),`<div class="results">${data.map(r=>`<button data-action="version" data-id="${esc(r.revisionId)}">
        ${icon('history')}<span>${esc(r.title)}</span><small>${originName[r.origin]}　${esc(r.utcDateCreated.slice(0,19))}</small></button>`).join('')}</div>`);
}
let historical;
async function openVersion(revisionId) {
    const [row]=await Promise.all([api('history',{id:currentId,revisionId}),loadReader()]);
    historical=row;
    modal(L("Version history",'历史版本'),`<div class="body">${draftHtml(row)}</div>${note.statements.length?'':footer('restore',L("Edit from this version",'以此版编辑'))}`);
}
function favorites() {
    closeSide();
    const rows=stars.map(id=>`<button data-action="visit" data-id="${esc(id)}">${icon('star')}${esc(title(id))}</button>`);
    const queries=saved('queries',[]).map(q=>`<button data-action="query" data-q="${esc(q)}">${icon('search')}${esc(q)}</button>`);
    const views=saved('views',[]).map((v,i)=>`<div class="line">
        <button data-action="openView" data-index="${i}">${icon('layers')}<span>${esc(v.label)}</span>
        <small>L${v.prefs.round} → L${v.prefs.destinationRound}</small></button>
        ${btn('close',L("Remove saved view",'移除收藏视角'),'forgetView','data-index="'+i+'"')}</div>`);
    modal(L("Favorites",'我的收藏'),`<div class="results">${views.concat(rows,queries).join('')||no(L("Save nodes, searches or graph views",'可收藏节点、搜索或观察视角'))}</div>
        ${map.ready()&&!route?`<div class="foot">${btn('layers',L("Save current view",'收藏当前视角'),'saveView','',L("Save current view",'收藏当前视角'))}</div>`:''}`);
}
function saveView() {
    const label=prompt(L('View name','视角名称'),(note?.title||L('Map','图谱'))+' · L'+graph.round)?.trim();
    if (!label) return;
    const {manual,camera}=map.checkpoint();
    const views=saved('views',[]);
    views.push({label:label.slice(0,100),prefs:{...prefs,manual},camera});
    quiet('views',views);
    favorites();
}
async function openView(index) {
    const row=saved('views',[])[index];
    if (!row) return favorites();
    const before={...prefs};
    Object.assign(prefs,{allNodes:false,predicateFilter:undefined},row.prefs);
    const {selected,round,destinationRound}=row.prefs;
    try {
        workspace.classList.remove('reading','wide');
        section='article';
        await select(selected,{show:false});
        if (round===graph.round&&destinationRound===graph.destinationRound) map.restore(row.camera);
        else notify(L("Scale changed. Showing nodes.",'原尺度已变化，已返回节点层'));
        dismiss();
    } catch(e) { Object.assign(prefs,before); throw e; }
}
function insert(text) {
    const box=$('#editor textarea');
    box.setRangeText(text,box.selectionStart,box.selectionEnd,'end');
    box.focus();
    box.dispatchEvent(new Event('input',{bubbles:true}));
}
function counts() {
    const freq=new Map();
    for (const e of graph.edges) freq.set(e.predicate,(freq.get(e.predicate)||0)+1);
    return [...freq].sort((a,b)=>b[1]-a[1]);
}
function legend() {
    const macro=!route&&prefs.surface!=='strata'&&(graph.round||graph.destinationRound);
    const key=(label,dash='',tone='currentColor')=>`<span><svg class="sample" viewBox="0 0 36 16" aria-hidden="true" style="color:${tone}">
        <path d="M1 8H35" fill="none" stroke="currentColor" stroke-width="2" stroke-dasharray="${dash||'none'}"/></svg>${label}</span>`;
    const stacked=!route&&prefs.surface==='strata';
    const guides=[key(L('Pending review','待复核'),'9 4'),key(L('Unmet condition','条件未成立'),'3 4')];
    if ($('#network .current')) guides.push(`<span><svg class="sample" viewBox="0 0 36 16" aria-hidden="true">
        <path d="M1 8H35" stroke="currentColor" opacity=".22" stroke-width="10"/><path d="M12 4L16 8L12 12M19 4L23 8L19 12" stroke="currentColor" stroke-width="2" fill="none"/></svg>${L('Field trend · prerequisite to use','领域趋势 · 前置到应用')}</span>`);
    if (graph.analysis&&(macro||stacked)) guides.push(`<span><svg class="sample" viewBox="0 0 36 16" aria-hidden="true">
        <circle cx="18" cy="8" r="6" stroke="currentColor" stroke-width="1.8" stroke-dasharray="3 2" fill="none"/></svg>${L('Nearby group','相近单元')}</span>`);
    if (stacked) guides.push(key(L('Membership','成员归属'),'1 4'));
    if (macro||stacked) guides.push(key(L('Mixed links','混合联系'),'','#948acd'),key(L('Distributed · mixed','分散支持 · 混合'),'','#48b7a8'));
    const symbol=type=>{
        const picture=Object.hasOwn(config.shapes,type)&&config.shapes[type];
        return isPicture(picture)?`<img src="${picture}" width="22" height="22" alt="">`:
            `<svg viewBox="-12 -12 24 24">${glyph(shapeOf(type,config.shapes),7,'mark')}</svg>`;
    };
    modal(L("Link legend",'连线图例'),`<div class="body legend">
        <div class="key-grid">${counts().map(([p,n])=>`<button data-action="toggleType" data-q="${esc(p)}" aria-pressed="${!prefs.hidden.includes(p)}" ${macro?'disabled':''}>
            ${lineKey(p)}<span>${esc(p)}</span><small>${n}</small>${macro?'':icon('check',15)}</button>`).join('')||no(L("No links",'没有连线'))}</div>
        <div class="line-guide">${guides.join('')}</div>
        <div class="shape-key">${[...new Set(graph.nodes.map(kind))].map(k=>`<span>${symbol(k)}${esc(k)}</span>`).join('')}</div>
    </div>`);
}
function statistics() {
    const confirmed=graph.edges.filter(e=>!e.inherited&&e.verdict==='met');
    const touched=new Set(confirmed.flatMap(e=>[e.subject,e.object]));
    const stats=[[L("Library nodes",'全库节点'),graph.total],[L("Loaded nodes",'当前快照'),graph.nodes.length],[L("Loaded links",'当前关系'),graph.edges.length],
        [L("Reviewed with conditions met",'条件成立且已审核'),confirmed.length],[L("Isolated nodes",'当前孤立节点'),graph.nodes.length-touched.size],[L("Aggregation levels",'聚合轮次'),graph.rounds.length-1]];
    if (graph.groups.length) stats.push([L("Group",'观察单元'),graph.groups.length],[L("Flows",'单元间流'),graph.flows.length]);
    modal(L("Graph statistics",'图谱统计'),`<div class="body"><dl>${stats.map(([k,v])=>`<dt>${k}</dt><dd>${v}</dd>`).join('')}</dl>
        ${counts().map(([p,n])=>`<div class="line">${lineKey(p)} ${esc(p)} <small>${n}</small></div>`).join('')}</div>`,'stats');
}
const graphLimit=96*1024*1024;
async function exportGraph() {
    const data=await api('exportGraph');
    const file=new Blob([JSON.stringify(data)],{type:'application/json'});
    if (file.size>graphLimit) throw Error(L('Graph package exceeds 96 MiB','整图包超过 96 MiB'));
    download('CAgE-Map.cage.json',file);
    dismiss();
}
const fieldOptions=()=>[...new Set([...orderedFields(),'Unfiled'])];
async function changeMap(action,args) {
    if (saveBusy) return;
    saveBusy=true;
    const select=$('#mapSelect');
    select.disabled=true;
    workspace.inert=true;
    notify(L('Opening map…','正在打开图谱…'),60000);
    try {
        await api(action,args);
        dirty=false;
        history.replaceState(null,'','/');
        location.reload();
    } finally {
        saveBusy=false;
        workspace.inert=false;
        select.disabled=false;
    }
}
function forgetTrashed(rows){
    const ids=new Set(rows.map(r=>r.id));
    for(const t of tabs){
        if(ids.has(t.ids[t.at])||t.state?.route)delete t.state;
        t.ids=t.ids.map(id=>ids.has(id)?null:id);
    }
    for(const id of ids)knownTitles.delete(id);
    quiet('stars',stars.filter(id=>!ids.has(id)));
    return ids.has(currentId)?null:currentId;
}
async function commit(action,args,opened) {
    if (saveBusy) return;
    saveBusy=true;
    try {
        await api(action,args);
        dismiss(true);
        if (opened) quiet('opened',[...new Set([...saved('opened',[]),opened])]);
        await refresh(action==='trash'?forgetTrashed(args.nodes):currentId);
        notify(action==='trash'?L('Moved to Trash','已移入垃圾桶'):L('Saved','已保存'));
    } finally {saveBusy=false;}
}
const transfer=transfers({api,guard,modal,dialog,footer,input,editor,changeMap,base:()=>catalog.base,current:()=>catalog.active,
    fields:fieldOptions,merge:data=>commit('importGraph',{data,requestId:uuid()})});
const tree=outline({sidebar,api,guard,modal,dialog,footer,input,editor,commit,visit,quiet,paintSide,
    fields:fieldOptions,order:orderedFields,locate(id){
        closeSide();
        workspace.classList.remove('wide','reading');
        workspace.classList.add('hiddenReader');
        prefs.round=prefs.destinationRound=0;
        return select(id,{reset:true,show:false});
    }});
async function exportFile(markdownOnly) {
    if (markdownOnly) {
        const row=note.markdown===undefined?await api('read',{id:note.id,limit:4000000}):note;
        download(row.id+'.md',new Blob([await portableMarkdown(row.markdown)],{type:'text/markdown;charset=utf-8'}));
        dismiss();
        return;
    }
    const captured=map.visible();
    const drawnGraph=displayGraph();
    const stacked=prefs.surface==='strata'&&!route;
    const view=stacked&&drawnGraph.companion||drawnGraph;
    const macro=!stacked&&(drawnGraph.round||drawnGraph.destinationRound);
    const drawn=new Set(captured);
    const links=map.flows();
    const units=new Set(links.flatMap(f=>[f.from,f.to]));
    const groups=view.groups.filter(g=>drawn.has(g.id)||units.has(g.id));
    const ids=macro?new Set(groups.flatMap(g=>g.members)):drawn;
    const snapshot={library,surface:prefs.surface,total:graph.total,local:graph.local,round:view.round,destinationRound:view.destinationRound,
        ...(stacked?{baseRound:0,automatic:!!drawnGraph.companion}:{}),
        lens:graph.lens,given:prefs.given,...(route?{path:{...route.request,ids:route.ids,edgeIds:route.edgeIds}}:{}),nodes:drawnGraph.nodes.filter(n=>ids.has(n.id)),
        edges:drawnGraph.edges.filter(e=>ids.has(e.subject)&&ids.has(e.object)&&(route?.edgeIds.includes(e.id)||!prefs.hidden.includes(e.predicate))&&
            (!(macro||prefs.met)||e.verdict==='met')&&(!macro||!e.inherited)),
        groups,flows:links};
    if (stacked) {
        // Counts describe the observation window. Do not export hidden membership or evidence.
        const shown=new Map(snapshot.edges.map(e=>[e.id,e.predicate]));
        snapshot.groups=groups.map(({members,senders,receivers,exception,...g})=>({...g,
            members:members.filter(id=>ids.has(id)),senders:senders.filter(id=>ids.has(id)),
            receivers:receivers.filter(id=>ids.has(id)),exception:ids.has(exception)?exception:undefined,
            totalMembers:members.length}));
        snapshot.flows=links.map(f=>({...f,contacts:f.contacts.flatMap(c=>{
            const evidence=c.evidence.filter(id=>shown.has(id));
            return evidence.length?[{...c,evidence,types:[...new Set(evidence.map(id=>shown.get(id)))]}]:[];
        })}));
    }
    if (graph.analysis) {
        const shown=new Set(snapshot.edges.map(e=>e.id));
        const exported=new Set(snapshot.groups.map(g=>g.id));
        const visible=row=>row?.evidence.every(id=>shown.has(id));
        snapshot.groups=snapshot.groups.map(({example,near,...group})=>({...group,
            example:visible(example)?example:undefined,
            near:near?.filter(row=>exported.has(row.group)&&visible(row.example))}));
    }
    download('CAgE-Map.json',new Blob([JSON.stringify(snapshot,null,2)],{type:'application/json'}));
    dismiss();
}
async function handle(button,event) {
    const {action,id,anchor,index,version,q}=button.dataset;
    const t=tabs[active];
    switch (action) {
        case 'side':
            if (innerWidth<=980) workspace.classList.toggle('drawer');
            else { workspace.classList.toggle('compact'); paintSide(); }
            return;
        case 'theme':
            updatePrefs({theme:isDark()?'light':'dark'});paintSide();return;
        case 'settings':return openSettings();
        case 'stats':return statistics();
        case 'import':return transfer.menu();
        case 'createInField':closeSide();return editor(null,null,null,q);
        case 'secondaryNodes':return find('',q);
        case 'newField':return tree.newField();
        case 'trashList':return tree.trashList();
        case 'loadBranch':return loadBranch(button);
        case 'copyMap':await navigator.clipboard.writeText(catalog.active);notify(L('Map ID copied','已复制图谱 ID'));return;
        case 'graphFile':return exportGraph();
        case 'export':return modal(L("Export",'导出'),`<div class="results">
            ${btn('library',L('Full graph package','整图包'),'graphFile','class="whole-export"',L('Full graph · CAgE JSON','整图 · CAgE JSON'))}
            <small class="package-note">${L('All approved content and terms. Excludes history and pending items.','包含全库已审核内容和词表，排除历史和待审项。')}</small>${note?btn('file',L("Current note",'当前正文'),'mdFile','',L("Current note · Markdown",'当前正文 · Markdown')):''}
            ${btn('graph',L("Current graph",'当前图谱'),'jsonFile','',L("Visible graph · JSON",'可见图谱 · JSON'))}
            ${$('#network .board')?btn('export',L("Vector image",'矢量图'),'svgFile','',L("Vector image · SVG",'矢量图 · SVG'))+btn('export',L("Canvas image",'画布截图'),'pngFile','',L("Canvas image · PNG",'画布截图 · PNG')):''}</div>`);
        case 'svgFile':case 'pngFile':await exportCanvas(action==='pngFile');dismiss();return;
        case 'mdFile':case 'jsonFile':return exportFile(action==='mdFile');
        case 'tree':return tree.collapse();
        case 'unhide':prefs.omit=[];paintMap(false);return;
        case 'legend': return legend();
        case 'toggleType':
            prefs.hidden=prefs.hidden.includes(q)?prefs.hidden.filter(p=>p!==q):[...prefs.hidden,q];
            button.setAttribute('aria-pressed',!prefs.hidden.includes(q));
            paintMap(false);
            return;
        case 'scores':
            document.querySelectorAll('.score-tabs button').forEach((el,i)=>el.setAttribute('aria-pressed',i===+index));
            document.querySelectorAll('.ranking').forEach((el,i)=>el.hidden=i!==+index);
            return;
        case 'extendView': {
            const prior=graph.nodes.length;
            prefs.radius=Math.min(12,prefs.radius+3);
            prefs.depth=0;
            await select(currentId,{reset:true,show:false});
            notify(graph.nodes.length>prior?L("Loaded ",'已加载 ')+(graph.nodes.length-prior)+L(" nodes",' 个节点'):L("View limit reached. Center on another node to explore.",'已到此处的加载边界，可切换中心继续'));
            return;
        }
        case 'moreEdges': {
            const seen=revision;
            const page=await api('connections',{id:currentId,...options(),offset:connections.next});
            if (!button.isConnected||revision!==seen) return;
            if (JSON.stringify(page.retained)!==JSON.stringify(connections.retained)) return refresh();
            edges.push(...page.items);
            connections.next=page.next;
            $('.relations').insertAdjacentHTML('beforeend',page.items.map(e=>relationship(e,currentId)).join(''));
            if (!page.next) button.remove();
            return;
        }
        case 'approveAll':return approveAll();
        case 'acceptEdge':case 'rejectEdge':return decide(action==='acceptEdge',true);
        case 'showMap':
            closeSide();workspace.classList.remove('wide','reading');
            if (note) paintHeaderMode();
            return;
        case 'search': return find();
        case 'pick':return pick(button.dataset.key);
        case 'chooseNode':return chooseNode(button);
        case 'cancelPick':return $('#picker').close();
        case 'newTab':return newPage();
        case 'saveSearch': {
            const term=$('#keyword').value.trim(),queries=saved('queries',[]);
            if (!term) return notify(L("Enter a search term",'先输入搜索内容'));
            const seen=queries.includes(term);
            quiet('queries',seen?queries.filter(x=>x!==term):[...queries,term]);
            return notify(seen?L("Removed from favorites",'已取消收藏'):L("Search saved",'已保存搜索'));
        }
        case 'query': return find(q);
        case 'loadMore': return search(true);
        case 'refresh': return refresh();
        case 'favorites': return favorites();
        case 'saveView': return saveView();
        case 'openView': return openView(+index);
        case 'forgetView':quiet('views',saved('views',[]).filter((_,i)=>i!==+index));return favorites();
        case 'inbox': return inbox();
        case 'queueTab':queue.switchList();return queuePage(queue.offset);
        case 'inboxPage':return queuePage(+index);
        case 'approveBatch':case 'rejectBatch':return confirmSelection(action==='approveBatch');
        case 'confirmBatch':return submitSelection(confirmation);
        case 'review': return review(+index);
        case 'moreAffected': {
            const rows=await api('affected',{id:reviewItem.id,offset:+index});
            button.outerHTML=affectedRows(rows);return;
        }
        case 'accept': case 'reject': return decide(action==='accept');
        case 'revoke':
            if (confirm(L("Revoke this link and remove it from the active graph?",'撤销此断言并移出正式图谱？'))) {
                await api('review',{type:'assertion',id,version:+version,revoke:true,accept:false,requestId:uuid()});
                dismiss();await refresh();
            }
            return;
        case 'star':
            stars=stars.includes(currentId)?stars.filter(x=>x!==currentId):[...stars,currentId];
            quiet('stars',stars);
            button.classList.toggle('starred',stars.includes(currentId));
            button.title=stars.includes(currentId)?L("Unfavorite",'取消收藏'):L("Favorite",'收藏');
            button.setAttribute('aria-label',button.title);
            return;
        case 'prev': case 'next':
            if (!t||t.at+(action==='prev'?-1:1)<0||t.at+(action==='prev'?-1:1)>=t.ids.length) return;
            t.at+=action==='prev'?-1:1;
            section='article';
            return select(t.ids[t.at],{remember:false,reset:true});
        case 'closeTab': {
            const remove=+index;
            tabs.splice(remove,1);
            if (remove!==active) {
                if (remove<active) active--;
                paintTabs();
                return;
            }
            if (!tabs.length) tabs.push(emptyTab());
            return activateTab(Math.min(active,tabs.length-1),true);
        }
        case 'tab': if (+index!==active) return activateTab(+index);return;
        case 'visit': {
            const locate=!!button.closest('#results');
            if (locate&&!$('#results').dataset.secondary) tabs[active].q=$('#keyword').value;
            return visit(id,event.ctrlKey||event.metaKey,anchor,locate);
        }
        case 'section':
            section=button.dataset.section;
            return paintReader();
        case 'signals':
            t.signals=!t.signals;
            button.setAttribute('aria-pressed',t.signals);
            return syncSignals();
        case 'signalPrev':case 'signalNext':case 'signalWeak':case 'signalDetails':return signals.act(action);
        case 'mapTools':
            t.controls=!t.controls;
            $('#mapTools').hidden=!t.controls;
            button.setAttribute('aria-expanded',!!t.controls);
            return;
        case 'selectArea':case 'pickTool':
            if(prefs.pan){
                prefs.pan=false;
                map.pan(false);
                $('[data-action=pan]').setAttribute('aria-pressed','false');
            }
            map.selectTool(button.dataset.tool);
            return;
        case 'undoMove':return map.undoMove();
        case 'endSelection':return map.selectTool('');
        case 'pan':
            prefs.pan=!prefs.pan;
            map.pan(prefs.pan);
            button.setAttribute('aria-pressed',prefs.pan);
            return;
        case 'focus': prefs.focus=currentId;paintMap(true);return;
        case 'fit': map.fit();return;
        case 'in':map.zoom(1.22);return;
        case 'out':map.zoom(1/1.22);return;
        case 'layout':map.reset();dismiss();return;
        case 'filter':filterDialog();return;
        case 'addTerm':
            for (const el of dialog.querySelectorAll('.term')) el.open=false;
            $('#terms').insertAdjacentHTML('beforeend',term());
            $('#terms .term:last-child input').focus();
            return;
        case 'removeTerm':button.closest('.term').remove();return;
        case 'apply':case 'clear':return apply(action==='clear');
        case 'wide':
            workspace.classList.toggle('wide');
            paintHeaderMode();
            return;
        case 'hideReader':
            workspace.classList.remove('wide','reading');
            if (!mobile()) workspace.classList.add('hiddenReader');
            return;
        case 'edge':return edgeDialog({id});
        case 'lensInfo':return lensInfo();
        case 'group':return groupDialog((graph.companion||graph).groups.find(g=>g.id===id));
        case 'drill':prefs.round=prefs.destinationRound=0;dismiss();section='article';return select(id,{reset:true});
        case 'path':return filterDialog(true);
        case 'trace':return tracePath({id:currentId,target:id,depth:config.pathDepth,direction:config.direction,...options()});
        case 'clearRoute':return clearRoute();
        case 'findPath':return showPath();
        case 'link':return linkDialog();
        case 'saveLink':case 'saveNode':return save(action);
        case 'more':
            return modal(L("Node actions",'节点操作'),`<div class="results">${btn('add',L("New linked node",'沿此节点新建'),'extend','',L("New linked node",'沿此节点新建'))}
             ${mobile()||workspace.classList.contains('wide')?btn('link',L("Add link",'新建关系'),'link','',L("Add link",'新建关系')):''}${btn('route',L("Find path",'查找路径'),'path','',L("Find path",'查找路径'))}
             ${btn('copy',L("Copy internal link",'复制内部链接'),'copy','',L("Copy internal link",'复制内部链接'))}${btn('history',L("Version history",'历史版本'),'versions','',L("Version history",'历史版本'))}</div>`);
        case 'copy':await navigator.clipboard.writeText('[['+currentId+']]');dismiss();notify(L("Copied",'已复制'));return;
        case 'versions':return versions();
        case 'version':return openVersion(id);
        case 'restore':return editor(historical);
        case 'create':case 'extend':closeSide();return editor(null,action==='extend'?currentId:null);
        case 'edit':return editor(note);
        case 'preview':dialog.classList.toggle(!mobile()&&!config.preview?'source-only':'previewing');return;
        case 'picture':return pictures.choose();
        case 'viewFigure':return viewFigure(button);
        case 'wiki':return pick('wiki');
        case 'chooseMeta':return chooseMeta(button);
        case 'removeTag':dirty=true;draft.tags=draft.tags.filter(t=>t!==q);infoChips();return;
        case 'removeLink':dirty=true;draft.links.splice(+index,1);paintLinks();return;
        case 'choosePredicate':return choosePredicate(button);
        case 'evidence':return editEvidence(+index);
        case 'dismiss':dismiss();return;
        default:return;
    }
}
function paintHeaderMode() {
    const wide=workspace.classList.contains('wide');
    const el=$('[data-action="wide"]');
    if (el) el.outerHTML=btn(wide?'shrink':'expand',wide?L("Back to map",'返回图谱'):L("Expand reader",'展开阅读'),'wide');
}
function resizer(handle,panel,property,key,left) {
    const set=px=>{
        const max=left?Math.min(innerWidth-680,innerWidth*.39):$('#panes').clientWidth-360;
        const width=Math.round(Math.max(left?212:310,Math.min(px,max)));
        workspace.style.setProperty(property,width+'px');
        handle.setAttribute('aria-valuenow',width);
    };
    const save=()=>quiet(key,panel.offsetWidth);
    handle.onpointerdown=e=>{
        if (e.button!==0) return;
        e.preventDefault();
        handle.setPointerCapture(e.pointerId);
        workspace.classList.add('resizing');
    };
    handle.onpointermove=e=>{
        if (handle.hasPointerCapture(e.pointerId)) set(left?e.clientX:innerWidth-e.clientX);
    };
    handle.onlostpointercapture=()=>{workspace.classList.remove('resizing');save();};
    handle.ondblclick=()=>{workspace.style.removeProperty(property);quiet(key,null);};
    handle.onkeydown=e=>{
        if (!['ArrowRight','ArrowLeft'].includes(e.key)) return;
        e.preventDefault();
        set(panel.offsetWidth+((e.key==='ArrowRight')===left?24:-24));save();
    };
    const stored=saved(key,null);
    if (stored) workspace.style.setProperty(property,stored+'px');
}
document.addEventListener('click',e=>{
    const external=e.target.closest('a[target="_blank"]');
    if (window.cageDesktop&&external) {
        e.preventDefault();
        if (confirm(L('Copy this external address to open in your browser?','复制外部地址，以便在浏览器中打开？')+'\n\n'+external.href)) {
            guard(async()=>{await navigator.clipboard.writeText(external.href);notify(L('Link copied','已复制链接'));});
        }
        return;
    }
    const el=e.target.closest('[data-action]');
    if (!el||el.disabled) return;
    e.preventDefault();
    guard(()=>handle(el,e));
});
document.addEventListener('submit',e=>e.preventDefault());
document.addEventListener('toggle',e=>{
    if (e.target.matches('.term:not([open])')) {
        const [scope,name,op]=e.target.querySelectorAll('input,select');
        e.target.querySelector('summary span').textContent=[scope.value,name.value,op.selectedOptions[0].text].filter(Boolean).join(' · ');
    }
    if (e.target.isConnected&&e.target.matches('.tree details')) {
        const branch=e.target.lastElementChild;
        if (!e.target.open) branch.replaceChildren();
        else if (!branch.childElementCount) branch.innerHTML=branchRows(e.target.firstElementChild.dataset.field);
        quiet('opened',[...document.querySelectorAll('.tree details[open] summary')].map(s=>s.dataset.field));
    }
},true);
let debounce;
document.addEventListener('input',e=>{
    if (e.target.id==='keyword') { searchSerial++;$('#results').replaceChildren();clearTimeout(debounce);debounce=setTimeout(()=>guard(()=>search()),140); }
    if (e.target.id==='scale') $('.scale output').textContent=e.target.value==='0'?L("Nodes",'节点'):'L'+e.target.value;
});
document.addEventListener('change',e=>{
    if (e.target.id==='mapSelect') {
        const id=e.target.value;
        e.target.value=catalog.active;
        if (id==='new') transfer.newMap();
        else if (id!==catalog.active) guard(()=>changeMap('switchMap',{id}));
        return;
    }
    if (e.target.matches('.operator')) e.target.closest('.term').querySelector('.bounds').hidden=e.target.value!=='range';
    if (e.target.id==='signalMethod'||e.target.id==='signalScale') {
        tabs[active][e.target.id]=e.target.value;
        syncSignals();
    }
    if (e.target.id==='surface') {
        prefs.surface=e.target.value;
        guard(()=>select(currentId,{show:false,reset:true}));
    }
    if (e.target.id==='lens') {
        const before=prefs.lens;
        prefs.lens=e.target.value;
        guard(async()=>{
            try {
                await select(currentId,{show:false,autoScale:true,reset:prefs.surface!=='strata'});
                if (!graph.analysis?.pairs&&graph.analysis) notify(L('No supported pairs in this view','当前视图中没有符合条件的联系'));
            } catch (error) {prefs.lens=before;paintMap(false);throw error;}
        });
    }
    if (e.target.id==='scale') {
        prefs.hidden=[];
        prefs.round=prefs.destinationRound=Number(e.target.value);
        guard(()=>select(currentId,{show:false,reset:true}));
    }
    if (e.target.id==='depth') guard(()=>changeRange(e.target));
});
async function changeRange(control) {
    const before={...prefs},allNodes=control.value==='all';
    Object.assign(prefs,{allNodes,depth:allNodes?0:Number(control.value),focus:currentId});
    if (allNodes===before.allNodes) return paintMap(true);
    control.disabled=true;
    control.setAttribute('aria-busy','true');
    try {
        await select(currentId,{show:false,reset:true});
    } catch(error) {
        if(control.isConnected){prefs=before;paintMap(false);}
        throw error;
    }
}
document.addEventListener('keydown',e=>{
    const mod=e.ctrlKey||e.metaKey;
    if (workspace.inert||e.target.closest('.figure-view')) return;
    if (!$('#settings').hidden) {
        if (e.key==='Escape') backToMap();
        return;
    }
    if (dialog.open) {
        if (mod&&e.key.toLowerCase()==='s'&&$('#editor')) {e.preventDefault();if (!$('#picker')) guard(()=>save('saveNode'));}
        if (e.key==='Enter'&&e.target.id==='keyword') $('#results button')?.click();
        if (e.key==='ArrowDown'&&e.target.id==='keyword') $('#results button')?.focus();
        return;
    }
    if(e.defaultPrevented)return;
    if(!mod&&!e.altKey&&!e.shiftKey&&!e.isComposing&&!e.target.closest('input,textarea,select,[contenteditable]')&&
        (e.target===document.body||e.target.closest('#canvas'))&&['b','l'].includes(e.key.toLowerCase())){
        e.preventDefault();
        $('#selectionTools [data-tool="'+(e.key.toLowerCase()==='b'?'box':'lasso')+'"]')?.click();
        return;
    }
    if (mod&&e.key.toLowerCase()==='k') { e.preventDefault();guard(()=>find()); }
    if (e.key==='Escape') {
        closeSide();
        if (route) clearRoute();
        else if (tabs[active].signals&&!route) $('[data-action=signals]')?.click();
        else if (tabs[active].controls) $('[data-action=mapTools]')?.click();
    }
    if (e.altKey&&['ArrowRight','ArrowLeft'].includes(e.key)) {
        e.preventDefault();$(e.key==='ArrowRight'?'[data-action="next"]':'[data-action="prev"]')?.click();
    }
});
dialog.oncancel=e=>{e.preventDefault();dismiss();};
dialog.addEventListener('click',e=>{
    if (e.target===dialog) {
        const r=dialog.getBoundingClientRect();
        if (e.clientX<r.left||e.clientX>r.right||e.clientY<r.top||e.clientY>r.bottom) dismiss();
    }
});
if (window.cageDesktop) {
    window.cageCanClose=()=>!saveBusy&&(!dirty||confirm(L('Discard unsaved changes and quit?','丢弃未保存的修改并退出？')));
    window.addEventListener('cage-export',e=>notify(e.detail?L('Saved to the library’s Exports folder','已保存到当前库的 Exports 目录'):L('Export failed','导出失败')));
}
window.onbeforeunload=e=>{if(dirty) { e.preventDefault();e.returnValue=true; }};
let hovering;
document.addEventListener('pointerover',e=>{
    const a=e.target.closest('article a[data-id]');
    if (a===hovering) return;
    hovering=a;
    const peek=$('#peek');
    peek.hidden=true;
    if (!a||dialog.open||!config.hover) return;
    setTimeout(async()=>{
        if (a!==hovering) return;
        try {
            const r=await api('read',{id:a.dataset.id,limit:150});
            if (a!==hovering) return;
            peek.innerHTML='<b>'+esc(r.title)+'</b><p>'+esc(r.markdown.split('\n')[0])+'</p>';
            const rect=a.getBoundingClientRect();
            peek.style.left=Math.min(innerWidth-300,rect.left)+'px';
            peek.style.top=Math.max(10,Math.min(innerHeight-160,rect.bottom+7))+'px';
            peek.hidden=false;
        } catch {}
    },300);
});
let oldConfig;
const settingsRoot=$('#settings');
async function manageMap(action,args){
    if(saveBusy)return;
    saveBusy=true;
    settingsRoot.inert=true;
    notify(action==='moveMap'?L('Moving and verifying map…','正在迁移并校验图谱…'):L('Updating library…','正在更新图库…'),90000);
    try{
        const data=await api(action,args);
        if(data.active!==catalog.active){
            history.replaceState(null,'','/settings/maps');
            location.reload();
            return;
        }
        catalog={active:data.active,base:data.base,maps:data.maps.map(({id,name})=>({id,name}))};
        if(data.retained)notify(L('Some files remain at ','部分文件仍保留于 ')+data.retained,12000);
        else notify(action==='moveMap'?L('Map location saved','图谱位置已保存'):L('Library updated','图库已更新'));
        return data;
    }finally{
        settingsRoot.inert=false;
        saveBusy=false;
    }
}
const settings=settingsPage({api,guard,manage:manageMap,back:backToMap,changed(facet,previous,value){
    if (!previous||!value) return;
    const key={field:'category',kind:'kind',tags:'tag'}[facet];
    const rename=p=>{ if (p?.[key]===previous) p[key]=value; };
    rename(prefs);
    for (const t of tabs) rename(t.state?.prefs);
    const views=saved('views',[]);
    views.forEach(v=>rename(v.prefs));quiet('views',views);
    if (facet==='field') for (const key of ['fieldColors','fieldOrder','opened']) {
        const list=saved(key,[]);
        if (list.includes(previous)) quiet(key,list.map(v=>v===previous?value:v));
    }
}});
async function openSettings() {
    closeSide();
    oldConfig={...config};
    history.pushState({fromMap:true},'','/settings/appearance');
    await showSettings();
}
async function showSettings() {
    workspace.hidden=true;
    try {await settings();}
    catch(e) {workspace.hidden=false;throw e;}
}
function backToMap() {
    if(saveBusy)return;
    if (history.state?.fromMap) return history.back();
    history.replaceState(null,'','/');
    return guard(returnToMap);
}
async function returnToMap() {
    settingsRoot.hidden=true;
    settingsRoot.replaceChildren();
    workspace.hidden=false;
    if (oldConfig?.surface!==config.surface) prefs.surface=config.surface;
    if (oldConfig?.mode!==config.mode) prefs.mode=config.mode;
    if (oldConfig?.depth!==config.depth) {prefs.depth=config.depth;prefs.allNodes=false;}
    localize();
    const previous=route?.request;
    await refresh();
    if (previous) await tracePath(previous);
}
window.addEventListener('popstate',()=>guard(location.pathname.startsWith('/settings')?showSettings:returnToMap));
async function start() {
    let id;
    if (location.hash.startsWith('#access=')) {
        const key=location.hash.slice(8);
        history.replaceState(null,'','/');
        const res=await fetch('/session',{method:'POST',headers:{'content-type':'application/json',authorization:'Bearer '+key}});
        if (!res.ok) throw Error('Access denied');
    } else if (location.hash.startsWith('#n/')) id=decodeURIComponent(location.hash.slice(3));
    const directSettings=location.pathname.startsWith('/settings')?location.pathname:null;
    catalog=await api('maps');
    bindFigures(catalog.active);
    await refresh(id);
    if (directSettings) {
        history.replaceState(null,'',directSettings);
        oldConfig={...config};
        await showSettings();
    }
    resizer($('#sideDivider'),sidebar,'--side-width','sideWidth',true);
    resizer($('#divider'),inspect,'--reader-width','width',false);
    setInterval(async()=>{
        if (document.hidden||dialog.open||workspace.hidden||!document.hasFocus()) return;
        try {
            const next=await api('pendingCount');
            if (next.total!==pending.total) { pending=next;paintSide(); }
        } catch {}
    },15000);
}
start().catch(e=>{
    workspace.innerHTML=`<div class="locked"><img src="/brand.ico" alt=""><h2>CAgE Map</h2><p>${esc(messages[e.message]||e.message)}</p></div>`;
});
