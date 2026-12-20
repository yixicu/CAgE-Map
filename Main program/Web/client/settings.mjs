import {icon,btn,esc,colors} from './icons.mjs';
import {L,config,defaults,updatePrefs} from './preferences.mjs';
import {network} from './graph.mjs';
import {cloud} from './cloud.mjs';
import {shapes,shapeOf,glyph} from './space.mjs';
import {storagePanel} from './storage.mjs';
import {palettePicker,isPicture,readPicture} from './artwork.mjs';
import {download} from './export.mjs';
import {guide} from './guide.mjs';

const root=document.querySelector('#settings');
const demo=document.createElement('div');
demo.className='settings-graph';
demo.inert=true;
let preview,sampleTypes=[],selectedType='';
function drawExample() {
    if (!demo.isConnected) return;
    preview??=network(demo,{});
    const titles=['Wave','Period','Fourier','Phase','Modes','Field','Energy','State','Spin'];
    const types=[selectedType,...sampleTypes.filter(t=>t!==selectedType)];
    const nodes=titles.map((title,i)=>({id:String(i),title,facets:{field:[String(i%3)],kind:[types[i%types.length]||['Definition','Theorem','Model'][i%3]]}}));
    const edges=['01','02','03','04','05','12','32','46','56','67','68','78'].map(([a,b],i)=>({
        subject:a,object:b,id:String(i),order:i%3?1:-1,predicate:['Uses','Defines','Implies'][i%3],verdict:'met'
    }));
    const companion={round:1,destinationRound:1,
        groups:['012','345','678'].map((members,i)=>({id:'g'+i,members:[...members]})),
        flows:[['g0','g1',[2,3,4]],['g1','g2',[7,8]]].map(([from,to,indices])=>({
            from,to,sourceRound:1,destinationRound:1,count:indices.length,
            contacts:indices.map(i=>({evidence:[edges[i].id],types:[edges[i].predicate]}))
        }))};
    preview.show({nodes,edges,round:0,destinationRound:0,lens:'whole',companion},
        {key:'sample-layout',focus:'0',selected:'0',surface:config.surface==='universe'?'plane':config.surface,depth:0,hidden:[],omit:[],mode:config.mode},
        new Map(nodes.map(n=>[n.id,n])),n=>colors[+n.id%3]);
}
const pages=()=>[
    ['appearance','sun',L('Appearance','外观')],['graph','graph',L('Graph','图谱')],
    ['maps','library',L('Maps','图谱管理')],
    ['editor','book',L('Reading & editing','阅读与编辑')],['vocabulary','tag',L('Vocabulary','词表')],
    ['guide','info',L('Visual guide','图解指南')],
    ...(window.cageRelease?[['updates','rotate',L('Updates','更新')]]:[])
];
function row(label,control) {
    return `<div class="setting-row"><span>${label}</span>${control}</div>`;
}
function section(label,items) {
    return `<section class="setting-group"><h2>${label}</h2>${items.join('')}</section>`;
}
function choice(key,label,options) {
    return row(label,`<div class="choices" role="group" aria-label="${label}">${options.map(([value,name])=>
        `<button data-pref="${key}" data-value="${value}" aria-pressed="${config[key]===value}">${name}</button>`).join('')}</div>`);
}
function toggle(key,label) {
    return row(label,`<button data-pref="${key}" class="toggle" role="switch" aria-checked="${config[key]}" aria-label="${label}"></button>`);
}
function slider(key,label,min,max,step=1,suffix='%') {
    return row(label,`<label class="slider"><input type="range" data-pref="${key}" aria-label="${label}" min="${min}" max="${max}" step="${step}" value="${config[key]}">
        <output data-unit="${suffix}">${config[key]}${suffix}</output></label>`);
}
function updates() {
    return section('CAgE Map',[
        row(L('Installed version','已安装版本'),esc(window.cageRelease)),
        row(L('Release channel','更新来源'),'yixicu/CAgE-Map · Stable'),
        row(L('GitHub Releases','正式发布'),btn('rotate',L('Check for updates','检查更新'),'checkUpdate','class="primary"',L('Check for updates','检查更新')))
    ]);
}
function appearance() {
    return section(L('Interface','界面'),[
        choice('language',L('Language','语言'),[['en','English'],['zh','简体中文']]),
        choice('theme',L('Theme','主题'),[['light',L('Light','浅色')],['dark',L('Dark','深色')],['system',L('System','跟随系统')]]),
        palettePicker(L,config.accent)
    ])+section(L('Canvas','画布'),[
        choice('canvasTheme',L('Canvas theme','画布主题'),[['light',L('Light','浅色')],['dark',L('Dark','深色')],['auto',L('Match UI','跟随界面')]]),
        toggle('grid',L('Dotted grid','点阵网格')),toggle('regions',L('Field shading','领域底色')),
        toggle('minimap',L('Mini map','导航小图'))
    ])+section(L('Preferences','偏好配置'),[
        row(L('Display & controls','外观与操作'),`<div class="pref-files">${btn('import',L('Load settings','载入设置'),'loadPrefs','',L('Import','导入'))}${btn('export',L('Save settings','导出设置'),'savePrefs','',L('Export','导出'))}</div>`)
    ]);
}
function shapeSettings() {
    const labels=[L('Circle','圆形'),L('Square','方形'),L('Diamond','菱形'),L('Hexagon','六边形'),L('Triangle','三角形'),L('Octagon','八边形'),L('Pentagon','五边形')];
    const selected=selectedType;
    const mark=Object.hasOwn(config.shapes,selected)?config.shapes[selected]:null;
    const custom=isPicture(mark);
    const type=esc(selected);
    const picker=`<select id="shapeType" aria-label="${L('Node type','节点类型')}">${sampleTypes.map(t=>
        `<option value="${esc(t)}" ${t===selected?'selected':''}>${esc(t)}</option>`).join('')}</select>`;
    const marks=`<div class="choices glyphs" role="group" aria-label="${type}">${shapes.map((shape,i)=>
        `<button data-type="${type}" data-mark="${shape}" title="${labels[i]}" aria-label="${labels[i]}" aria-pressed="${!custom&&shapeOf(selected,config.shapes)===shape}"><svg viewBox="-12 -12 24 24">${glyph(shape,8,'mark')}</svg></button>`).join('')}</div>`;
    const buttons=`<div class="picture-tools">${custom?`<img src="${mark}" alt="${type}">`:''}
        ${btn('import',L('Import icon','导入图标'),'importPicture','',custom?L('Replace','替换'):L('Import icon','导入图标'))}
        ${custom?btn('close',L('Remove icon','移除图标'),'clearPicture'):''}</div>`;
    return section(L('Shapes by type','类型形状'),[
        row(L('Node type','节点类型'),picker),row(L('Shape','形状'),marks),row(L('Custom icon','自定义图标'),buttons)
    ]);
}
function graph() {
    return section(L('Projection','投影'),[
        choice('surface',L('Default surface','默认曲面'),[['plane',L('Plane','平面')],['sphere',L('Sphere','球面')],['strata',L('Strata','多层')],['universe',L('Universe','沉浸宇宙')]]),
        slider('elevation',L('Plane relief','平面起伏'),0,180,5),
        toggle('starfield',L('Plane · close-up stars','平面 · 近景星空')),
        choice('renderer',L('Universe renderer','沉浸宇宙渲染'),[['auto',L('Auto · GPU preferred','自动 · 优先 GPU')],['eco',L('Low power','节能')],['cpu',L('Compatibility · Canvas','兼容 · Canvas')]]),
        slider('galaxy',L('Universe · Milky Way','沉浸宇宙 · 银河亮度'),0,150,5),
        toggle('musicAuto',L('Universe · shuffle on entry','沉浸宇宙 · 进入时随机播放')),
        slider('musicVolume',L('Universe · music volume','沉浸宇宙 · 音乐音量'),0,100),
        slider('altitude',L('Layer separation','层间距离'),40,240,5)
    ])+section(L('Layout','布局'),[
        choice('mode',L('Default layout','默认布局'),[['network',L('Branches','分支')],['field',L('Field','按领域')],['layers',L('Layers','分层')]]),
        choice('depth',L('Neighborhood','邻域'),[[1,L('1 hop','一跳')],[2,L('2 hops','二跳')],[3,L('3 hops','三跳')],[0,L('Nearby','附近')]]),
        choice('axis',L('Flow and layer direction','流向与分层方向'),[['horizontal',L('Horizontal','水平')],['vertical',L('Vertical','垂直')]]),
        slider('spacing',L('Node spacing','节点间距'),60,400,5),
        slider('repulsion',L('Node repulsion','节点排斥力'),0,800,5),
        slider('attraction',L('Link attraction','连线引力'),0,250,5),
        slider('edgeOpacity',L('Link opacity','背景连线不透明度'),6,65),
        slider('arrows',L('Arrow density','箭头密度'),0,200,10)
    ])+section(L('Nodes & labels','节点与名称'),[
        choice('labelFace',L('Label font','节点字体'),[['humanist','Humanist'],['sans','Sans'],['serif','Serif']]),
        slider('labelSize',L('Label size','字号'),11,18,1,' px'),slider('nodeSize',L('Node size','节点大小'),70,145,5),
        toggle('importance',L('Size by connectivity','按连接程度调整大小'))
    ])+shapeSettings()+section(L('Path search','路径搜索'),[
        choice('direction',L('Direction','方向'),[['both',L('Both','双向')],['forward',L('Forward','顺向')],['reverse',L('Reverse','逆向')]]),
        slider('pathDepth',L('Maximum steps','最大步数'),1,24,1,'')
    ]);
}
function editor() {
    return section(L('Reader','阅读'),[
        choice('readerFace',L('Typeface','字体'),[['serif','Serif'],['sans','Sans'],['humanist','Humanist']]),
        slider('readerSize',L('Text size','字号'),13,23,1,' px'),slider('lineHeight',L('Line height','行距'),135,220,5),
        toggle('hover',L('Preview links on hover','悬停预览内链'))
    ])+section(L('Markdown','编辑器'),[
        slider('editorSize',L('Editor text size','编辑字号'),12,22,1,' px'),
        toggle('preview',L('Live preview on desktop','宽屏实时预览')),
        toggle('latexHints',L('LaTeX suggestions','LaTeX 输入候选')),
        toggle('latexBrackets',L('Close math brackets on Enter','回车补齐公式括号'))
    ])+`<article class="reader-sample">${L('A Fourier transform expresses a signal in terms of its frequencies.','傅里叶变换将信号分解到不同的频率分量上。')}</article>`;
}

export function settingsPage({api,guard,manage,back,changed}) {
    let page,terms,facet='field',search='',edit=null,seed=0;
    function vocabulary() {
        const categories=[['field',L('Fields','领域')],['kind',L('Types','类型')],['tags',L('Tags','标签')],['predicates',L('Links','关系')]];
        return `<div class="term-tabs">${categories.map(([k,label])=>`<button data-facet="${k}" aria-pressed="${k===facet}">${label}<small>${terms[k].length}</small></button>`).join('')}</div>
            <div class="term-tools">${icon('search',16)}<input id="termSearch" maxlength="120" placeholder="${L('Filter names','筛选词条')}" value="${esc(search)}">
            ${facet==='predicates'?'':btn('add',L('New term','新建词条'),'termAdd','class="primary"',L('New','新建'))}</div>
            <div class="term-list"></div>`;
    }
    function paintList() {
        const el=root.querySelector('.term-list');
        const form=`<form class="term-edit"><input aria-label="${L('Name','名称')}" maxlength="${facet==='tags'?64:120}" value="${esc(edit??'')}" required>
            ${btn('check',L('Save','保存'),'termSave','class="accent"')}${btn('close',L('Cancel','取消'),'termCancel')}</form>`;
        const rows=terms[facet].filter(t=>t.value.toLowerCase().includes(search.trim().toLowerCase()));
        cloud(root.querySelector('.cloud'),rows,seed);
        root.querySelector('.constellation').inert=edit!==null;
        el.innerHTML=`<div class="v-row heading"><span>${L('Name','名称')}</span><span>${facet==='predicates'?L('Links','关系数'):L('Nodes','节点数')}</span></div>`+
            (edit===''?form:'')+rows.map(({value,count,preset})=>{
                if (edit===value) return form;
                const fixed=preset||facet==='predicates'||facet==='field'&&value==='Unfiled'||facet==='kind'&&value==='Note';
                return `<div class="v-row" data-name="${esc(value)}"><span>${esc(value)}</span><b>${count}</b>
                 <div>${fixed?icon('info',15):btn('edit',L('Rename','改名'),'termEdit')+
                    (count?'':btn('close',L('Remove unused term','删除未使用词条'),'termRemove'))}</div></div>`;
            }).join('')+(rows.length||edit===''?'':`<p class="empty">${L('No terms yet','暂无词条')}</p>`);
        const input=el.querySelector('input');
        if (input) {input.focus();input.select();}
    }
    async function update(previous,value) {
        if (previous===value) {edit=null;paintList();return;}
        terms=await api('term',{facet,previous,value,requestId:crypto.randomUUID()});
        if (facet==='kind'&&previous&&Object.hasOwn(config.shapes,previous)) {
            const shapes={...config.shapes};
            if (value) Object.defineProperty(shapes,value,{value:shapes[previous],enumerable:true});
            delete shapes[previous];
            updatePrefs({shapes});
        }
        changed(facet,previous,value);
        edit=null; search='';paint();
    }
    function paint() {
        sampleTypes=terms.kind.map(t=>t.value);
        if(!sampleTypes.includes(selectedType))selectedType=sampleTypes[0]??'Note';
        const all=pages(),label=all.find(([id])=>page===id)[2];
        document.title=label+' · CAgE Map';
        root.innerHTML=`<aside><div class="brand"><img src="/brand.ico" alt="">CAgE <b>Map</b></div>
            <button class="back" data-action="settingsBack">${icon('left')}${L('Back to map','返回图谱')}</button>
            <nav>${all.map(([id,i,text])=>`<a href="/settings/${id}" data-page="${id}" ${page===id?'aria-current="page"':''}>${icon(i)}${text}</a>`).join('')}</nav></aside>
            <main><div class="settings-body"><header><div><small>${L('Settings','设置')}</small><h1>${label}</h1></div>
            ${['vocabulary','updates','maps','guide'].includes(page)?'':btn('rotate',L('Reset section','恢复本页默认值'),'resetPrefs','',L('Reset','重置'))}</header>
            <div class="settings-grid ${page==='vocabulary'?'lexicon':''}"><div>${({appearance,guide,graph,editor,vocabulary,updates,maps:()=>'<div id="mapStorage"></div>'})[page]()}</div>
            ${page==='vocabulary'?`<div class="constellation">
                <div class="cloud-title"><span>${L('Usage by term','词条使用量')}</span>${btn('shuffle',L('Rearrange','重新排列'),'shuffle')}</div>
                <div class="cloud"></div></div>`:''}
            ${['graph','appearance'].includes(page)?`<figure><div id="demo"></div><figcaption>${L('Live preview','实时预览')}</figcaption></figure>`:''}</div></div></main>`;
        if (page==='vocabulary') paintList();
        if (page==='maps')storagePanel(root.querySelector('#mapStorage'),{api,manage,guard});
        if (root.querySelector('#demo')) { root.querySelector('#demo').append(demo);drawExample(); }
    }
    function pairTerm(e) {
        const active=e.target.closest('[data-cloud],[data-name]');
        if (!active) return;
        const key=active.dataset.cloud||active.dataset.name;
        const candidates=root.querySelectorAll(active.dataset.cloud?'[data-name]':'[data-cloud]');
        const mate=[...candidates].find(el=>(el.dataset.name||el.dataset.cloud)===key);
        mate?.classList.toggle('paired',e.type==='pointerover'||e.type==='focusin');
    }
    for (const type of ['pointerover','pointerout','focusin','focusout']) root.addEventListener(type,pairTerm);
    function redrawShapes(focus){
        const top=root.querySelector('main').scrollTop;
        root.querySelector('#shapeType').closest('section').outerHTML=shapeSettings();
        root.querySelector('main').scrollTop=top;
        root.querySelector(focus)?.focus({preventScroll:true});
        drawExample();
    }
    function setShape(type,mark) {
        const next={...config.shapes,[type]:mark};
        if(!mark||mark===shapeOf(type))delete next[type];
        updatePrefs({shapes:next});
        redrawShapes(isPicture(mark)||!mark?'[data-action=importPicture]':'[data-mark="'+mark+'"]');
    }
    root.addEventListener('change',e=>{
        if(e.target.id!=='shapeType')return;
        selectedType=e.target.value;
        redrawShapes('#shapeType');
    });
    root.addEventListener('input',e=>{
        const el=e.target;
        if (el.id==='termSearch') {edit=null;search=el.value;paintList();return;}
        if (!el.dataset.pref) return;
        updatePrefs({[el.dataset.pref]:Number(el.value)});
        el.nextElementSibling.value=el.value+el.nextElementSibling.dataset.unit;
        drawExample();
    });
    root.addEventListener('submit',e=>{e.preventDefault();root.querySelector('[data-action=termSave]')?.click();});
    root.addEventListener('keydown',e=>{
        if (e.key==='Escape'&&edit!==null) {e.stopPropagation();edit=null;paintList();}
    });
    root.addEventListener('click',e=>{
        const el=e.target.closest('button,a');
        if (!el) return;
        e.preventDefault();e.stopPropagation();
        const {page:next,pref,value,action,facet:category}=el.dataset;
        const name=el.closest('.v-row')?.dataset.name;
        if (action==='settingsBack') return back();
        if (action==='checkUpdate'&&window.cageRelease) return window.ipc.postMessage('check-update');
        if(el.dataset.mark)return guard(()=>setShape(el.dataset.type,el.dataset.mark));
        if(action==='clearPicture')return guard(()=>setShape(selectedType,null));
        if(action==='importPicture'){
            const file=document.createElement('input'),type=selectedType;
            file.type='file';file.accept='.png,.webp,.jpg,.jpeg,.ico,.svg';
            file.onchange=()=>guard(async()=>{
                if(!file.files.length)return;
                const picture=await readPicture(file.files[0],L);
                if(el.isConnected&&selectedType===type)setShape(type,picture);
            });
            return file.click();
        }
        if (action==='shuffle') {seed++;paintList();return;}
        if (el.dataset.cloud) {
            if (edit!==null) return;
            const row=[...root.querySelectorAll('.v-row')].find(r=>r.dataset.name===el.dataset.cloud);
            root.querySelector('.v-row.highlight')?.classList.remove('highlight');
            row.classList.add('highlight');row.scrollIntoView({block:'nearest'});
            row.querySelector('button')?.focus({preventScroll:true});
            return;
        }
        if (action==='savePrefs') return download('CAgE-Map.settings.json',new Blob([JSON.stringify({format:'CAgE.preferences/1',config},null,2)],{type:'application/json'}));
        if (action==='loadPrefs') {
            const input=document.createElement('input');
            input.type='file';input.accept='.json';
            input.onchange=()=>guard(async()=>{
                const file=input.files[0];
                if (!file) return;
                const invalid=()=>{throw Error(L('Invalid settings file','无效的设置文件'));};
                if (file.size>2500000) invalid();
                let settings;
                try {settings=JSON.parse(await file.text());} catch {invalid();}
                if (settings?.format!=='CAgE.preferences/1'||!settings.config) invalid();
                const controls=document.createElement('div');
                controls.innerHTML=appearance()+graph()+editor();
                const change={};
                for (const [k,v] of Object.entries(defaults)) {
                    const next=settings.config[k]??v;
                    if (k==='shapes'&&(typeof next!=='object'||!next||Array.isArray(next)||
                        Object.entries(next).some(([type,m])=>!type||type.length>120||(!shapes.includes(m)&&!isPicture(m))))) invalid();
                    const fields=[...controls.querySelectorAll('[data-pref="'+k+'"]')];
                    if (typeof next!==typeof v||
                        (typeof v==='string'&&!fields.some(f=>f.dataset.value===next))||
                        (typeof v==='number'&&(!Number.isInteger(next)||next<+fields[0].min||next>+fields[0].max))) invalid();
                    change[k]=next;
                }
                if (confirm(L('Apply these settings to this workspace?','将导入的设置应用到当前工作区？'))) {updatePrefs(change);paint();}
            });
            return input.click();
        }
        if (next) {
            page=next;edit=null;search='';
            history.replaceState(history.state,'','/settings/'+page);
        } else if (category) {facet=category;edit=null;search='';}
        else if (action==='termEdit'||action==='termAdd') {edit=name??'';paintList();return;}
        else if (action==='termCancel') {edit=null;paintList();return;}
        else if (action==='termSave') {
            const input=root.querySelector('.term-edit input');
            if (input.value.trim()) return guard(()=>update(edit,input.value.trim()));
            input.focus();return;
        } else if (action==='termRemove') return guard(()=>update(name,''));
        else if (pref) {
            updatePrefs({[pref]:value===undefined?!config[pref]:typeof defaults[pref]==='number'?Number(value):value});
        } else if (action==='resetPrefs') {
            const keys=[...root.querySelectorAll('[data-pref]')].map(el=>el.dataset.pref);
            if (page==='graph') keys.push('shapes');
            updatePrefs(Object.fromEntries(keys.map(k=>[k,defaults[k]])));
        } else return;
        const top=root.querySelector('main').scrollTop;
        paint();
        if (pref||action==='resetPrefs') root.querySelector('main').scrollTop=top;
    });
    return async()=>{
        page=location.pathname.split('/')[2]||'appearance';
        if (!pages().some(([key])=>key===page)) page='appearance';
        edit=null;search='';
        terms=await api('vocabulary');
        if (!location.pathname.startsWith('/settings')) return;
        root.hidden=false;
        paint();
    };
}
