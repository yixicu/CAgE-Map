import {join,resolve} from 'node:path';
import {readFileSync,existsSync,mkdirSync} from 'node:fs';
import {spawn,execFileSync} from 'node:child_process';
import {once} from 'node:events';
import {setTimeout as sleep} from 'node:timers/promises';
import assert from 'node:assert/strict';

const work=resolve(import.meta.dirname,'../Dependencies/Distribution');
const stage=process.argv[2]?resolve(process.argv[2]):readFileSync(join(work,'stage.txt'),'utf8');
if (!stage.startsWith(work+'\\stage-')&&!stage.startsWith(import.meta.dirname+'\\package-')) throw Error('Use a test installation');
const entry=join(stage,'App/Web/kg.mjs');
const node=existsSync(join(stage,'App/node.exe'))?join(stage,'App/node.exe'):process.execPath;
const dir=join(stage,'Libraries/personal');
const start=performance.now();
// Run the staged server on a private ephemeral port even when the user's desktop is open.
// Scope the override to this child process. CLI and MCP discover its real address via its own library.
const isolatedPort=`import { Server } from 'node:http';
const listen=Server.prototype.listen;
Server.prototype.listen=function(port,host,...rest){
    return listen.call(this,port===42733&&host==='127.0.0.1'?0:port,host,...rest);
};`;
const service=spawn(node,['--optimize-for-size','--max-semi-space-size=4','--import','data:text/javascript,'+encodeURIComponent(isolatedPort),entry,'serve'],{windowsHide:true,cwd:stage,env:{...process.env,CAGE_DESKTOP:'1',NODE_PATH:'',NODE_OPTIONS:''}});
let url,text='',log='';
const closed=once(service,'exit');
service.stdout.on('data',buf=>{text+=buf;url=text.match(/CAGE_READY (.+)\n/)?.[1];});
service.stderr.on('data',buf=>{log=(log+buf).slice(-4600)});
try {
    for(let i=0;i<700&&!url&&service.exitCode===null;i++)await sleep(50);
    if(!url)throw Error('Startup failed '+service.exitCode+' '+log.slice(-2000));
    console.log('Ready',Math.round(performance.now()-start)+' ms');
    const {origin,hash,port}=new URL(url);
    assert.notEqual(port,'42733');
    const session=await fetch(origin+'/session',{method:'POST',headers:{authorization:'Bearer '+hash.slice(8),origin,'content-type':'application/json'}});
    assert(session.ok);
    const headers={origin,cookie:session.headers.get('set-cookie').split(';')[0],'content-type':'application/json'};
    let mapId='default';
    async function api(name,args={}) {
        const data=await (await fetch(origin+'/api',{method:'POST',headers,body:JSON.stringify({mapId,name,args})})).json();
        if (data.error)throw Error(name+' '+data.error);
        return data.result;
    }
    for(const file of ['/','/app.mjs','/katex.min.js','/markdown.js','/diff.mjs','/brand.ico','/settings/updates']) assert((await fetch(origin+file)).ok,file);
    const version=readFileSync(join(stage,'App/version.txt'),'utf8').trim();
    const bundled=!/^0\.4\.[0-7]$/.test(version);
    if(bundled){
        const script=await fetch(origin+'/app.mjs');
        const etag=script.headers.get('etag');
        assert(etag&&etag.includes(version));
        const client=await script.text();
        for(const key of ['sky-field','data-grip','field-headings','/diff.mjs','/katex.min.js'])
            assert(client.includes(key),'Missing in the production bundle: '+key);
        assert.equal((await fetch(origin+'/app.mjs',{headers:{'if-none-match':etag}})).status,304);
        assert.equal((await fetch(origin+'/app.mjs',{headers:{'if-none-match':'"old"'}})).status,200);
        assert.equal(session.headers.get('cache-control'),'no-store');
        if(!version.startsWith('0.4.')){
            assert(client.includes('universe.mjs')&&!client.includes('A Shore of Distant Suns'));
            const sky=await fetch(origin+'/milkyway.webp');
            assert(sky.ok&&sky.headers.get('content-type').startsWith('image/webp'));
            assert((await sky.arrayBuffer()).byteLength>100000);
            const universe=await (await fetch(origin+'/universe.mjs')).text();
            assert(universe.includes('score.mjs')&&!universe.includes('Frost on the Observatory'));
            const music=await (await fetch(origin+'/score.mjs')).text();
            for(const title of ['A Shore of Distant Suns','Frost on the Observatory','Letters from the Turning Earth','When the Sky Turns Jade'])assert(music.includes(title));
            console.log('Installed Universe, offline sky and four separately loaded scores checked');
        }
    }else if(!/^0\.4\.[0-3]$/.test(version)){
        const latex=await fetch(origin+'/latex.mjs');
        assert(latex.ok && (await latex.text()).includes('export function attachLatex('),'LaTeX module unavailable');
    }
    const removals=!/^0\.4\.[0-4]$/.test(version);
    if(removals&&!bundled)for(const path of ['/branches.mjs','/selection.mjs'])assert((await fetch(origin+path)).ok,path);
    const tagReview=!/^0\.4\.[0-6]$/.test(version);
    if(tagReview&&!bundled)for(const path of ['/currents.mjs','/field-view.mjs'])assert((await fetch(origin+path)).ok,path);
    const maps=await api('maps');
    mapId=maps.active;
    if(process.argv.includes('--relocate')||process.argv.includes('--verify-storage')){
        assert.equal(maps.maps.length,2);
        assert.equal((await api('pending')).total,1,'Pending draft missing before MCP retry');
    }
    if(maps.maps.length===1){
        assert.equal((await api('graph')).total,0);
        for(const id of ['base','child'])await api('create',{id,requestId:id,title:id,markdown:'Note '+id,kind:'Definition',field:'Math',secondaryFields:['Physics','Geometry']});
        await api('link',{id:'edge',subject:'child',object:'base',predicate:'Uses',basis:'Test',requestId:'link'});
        const data=await api('exportGraph');
        const time=performance.now();
        mapId=(await api('newMap',{name:'Round trip',data})).active;
        console.log('New map',Math.round(performance.now()-time)+' ms');
    }
    assert.equal((await api('graph')).edges.length,1);
    assert.equal((await api('read',{id:'child'})).markdown,'Note child');
    assert.equal((await api('search',{field:'Physics',fieldScope:'secondary'})).items.length,2);
    let before,queue;
    if(bundled){
        before=await api('graph',{ifView:null,id:'base'});
        assert(before.view);
        const focus=await api('graph',{ifView:before.view,id:'child'});
        assert.equal(focus.unchanged,before.view);
        assert(!focus.nodes&&!focus.edges);
        queue=await api('pendingCount');
    }
    const cli=spawn(node,[entry,'--map',mapId,'read','base'],{windowsHide:true});
    let output='';cli.stdout.on('data',chunk=>output+=chunk);await once(cli,'exit');
    assert.equal(JSON.parse(output).title,'base');
    const mcp=spawn(node,[entry,'--map',mapId,'mcp'],{windowsHide:true});
    const messages=[['initialize',{protocolVersion:'2025-11-25'}],['tools/list'],['tools/call',{name:'workspace'}],
        ['tools/call',{name:'create',arguments:{id:'proposed',requestId:'draft',title:'Proposed',markdown:'Pending',field:'Math',secondaryFields:['Space']}}]];
    const batchReview=!/^0\.4\.[0-2]$/.test(version);
    const childId='check-'+crypto.randomUUID();
    if(tagReview)messages.push(['tools/call',{name:'createMany',arguments:{requestId:childId,nodes:[{
        id:childId,title:'Linked draft',markdown:'Companion',newTags:['Example tag'],
        links:[{object:'proposed',predicate:'Uses',basis:'Review together'}]
    }]}}]);
    else if(batchReview)messages.push(['tools/call',{name:'create',arguments:{
        id:childId,requestId:childId,title:'Linked draft',markdown:'Companion',
        anchor:'proposed',relation:'Uses',basis:'Review together'
    }}]);
    if(removals){
        const node=await api('read',{id:'child'}),link=(await api('neighbors',{id:'child'})).items[0];
        for(const [targetType,entry] of [['node',node],['link',link]])messages.push(['tools/call',{name:'remove',arguments:{
            requestId:'remove-'+targetType+'-'+childId,targetType,id:entry.id,version:entry.version,reason:'Review the fixture'
        }}]);
    }
    let lines='';
    mcp.stdout.on('data',v=>lines+=v);
    mcp.stdin.end(messages.map(([method,params],id)=>JSON.stringify({jsonrpc:'2.0',id,method,params})).join('\n')+'\n');
    const [exit]=await once(mcp,'exit');
    assert.equal(exit,0);
    const [hello,mapping,bound,created,childResult,...changes]=lines.trim().split('\n').map(line=>JSON.parse(line).result);
    assert.equal(hello.serverInfo.version,version);
    assert.equal(mapping.tools.some(t=>t.name==='createMany'),tagReview);
    // Old installations can share the same version. Check the staged catalog's
    // capability separately and retain the exact historical tool counts.
    const catalogPath=join(stage,'App/Web/catalog.mjs');
    const catalog=existsSync(catalogPath)?readFileSync(catalogPath,'utf8'):'';
    const hasAnalogies=catalog.includes("tool('roleAnalogies',"),hasFlow=catalog.includes("tool('knowledgeFlow',");
    assert.equal(mapping.tools.filter(t=>t.name==='roleAnalogies').length,Number(hasAnalogies));
    assert.equal(mapping.tools.filter(t=>t.name==='knowledgeFlow').length,Number(hasFlow));
    assert.equal(mapping.tools.filter(t=>t.name!=='roleAnalogies'&&t.name!=='knowledgeFlow').length,tagReview?17:removals?16:15);
    assert.equal(mapping.tools.length,(tagReview?17:removals?16:15)+Number(hasAnalogies)+Number(hasFlow));
    assert.equal(JSON.parse(bound.content[0].text).matched,true);
    assert.equal(JSON.parse(created.content[0].text).status,'pending');
    if(bundled){
        const after=await api('graph',{ifView:before.view,id:'child'});
        assert(after.view&&after.view!==before.view);
        assert.equal(after.nodes.length,2);
        assert.equal(after.edges.length,1);
        assert((await api('pendingCount')).total>queue.total);
        console.log('Graph reuse, change detection and pending isolation passed');
    }
    if(batchReview){
        assert.equal(JSON.parse(childResult.content[0].text).status,'pending');
        if(tagReview){
            const tag=(await api('reviewQueue')).find(r=>r.type==='tag');
            assert.equal(tag.value,'Example tag');
            assert.deepEqual(tag.targets.map(t=>t.id),[childId]);
            await api('reviewTags',{requestId:'reject-tag-'+childId,accept:false,items:[tag]});
            assert(!(await api('vocabulary')).tags.some(t=>t.value===tag.value));
            console.log('Installed createMany and independent tag decisions passed');
        }
        const rows=await api('reviewQueue');
        assert.equal(rows.length,removals?5:3);
        if(removals){
            assert.deepEqual(changes.map(r=>JSON.parse(r.content[0].text).status),['pending','pending']);
            assert.deepEqual(rows.filter(r=>r.type.startsWith('remove')).map(r=>r.type).sort(),['removeLink','removeNode']);
        }
        assert(rows.some(r=>r.type==='assertion'&&r.subject===childId&&r.object==='proposed'));
        assert.equal((await api('graph')).edges.length,1);
        await api('reviewMany',{requestId:'reject-'+childId,items:rows.filter(r=>r.id!=='proposed'),accept:false});
        assert.deepEqual((await api('reviewQueue')).map(r=>r.id),['proposed']);
        console.log('Installed MCP linked two pending nodes. Human batch review preserved the unselected draft.');
    }
    assert.equal((await api('pending')).total,1);
    const db=await fetch(origin+'/database',{method:'POST',headers:{...headers,'x-map-id':mapId,'content-type':'application/octet-stream'},
        body:readFileSync(join(dir,'document.db'))});
    const upload=await db.json();
    assert.equal(upload.result?.nodes.length,2,upload.error);
    console.log('Staged executable, closed SQLite map, CLI,',mapping.tools.length,'MCP tools, pending writes and assets verified');
    if(process.argv.includes('--relocate')||process.argv.includes('--verify-storage')){
        for(const file of bundled?['/settings/maps']:['/settings/maps','/storage.mjs','/artwork.mjs'])assert((await fetch(origin+file)).ok,file);
        const parent=join(stage,'Map data');
        const check=async()=>{
            const state=await api('mapStorage');
            assert.equal(state.active,mapId);
            assert.equal(state.maps.find(m=>m.id===mapId).path,join(parent,mapId));
            assert.equal((await api('pending')).total,1);
            assert.equal((await api('graph')).edges.length,1);
            assert.equal((await api('read',{id:'child'})).markdown,'Note child');
        };
        if(process.argv.includes('--relocate')){
            mkdirSync(parent);
            await api('moveMap',{id:mapId,parent});
            assert(!existsSync(join(dir,'Maps',mapId)));
            await check();
            console.log('Installed map relocated with original IDs and pending agent proposal');
        }else{
            await check();
            await api('moveMap',{id:mapId});
            assert(!existsSync(join(parent,mapId)));
            assert(existsSync(join(dir,'Maps',mapId,'document.db')));
            console.log('Restart from custom storage and move back to default passed');
        }
    }
    if(process.argv.includes('--cycle')){
        const privateMiB=()=>Number(execFileSync('pwsh.exe',['-NoProfile','-NonInteractive','-Command',
            '[math]::Round((Get-Process -Id '+service.pid+').PrivateMemorySize64/1MB,1)'],{windowsHide:true,encoding:'utf8'}));
        const sample=await api('exportGraph');
        const ids=['default',mapId];
        const memory=[privateMiB()],times=[];
        for(let i=0;i<6;i++){
            mapId=(await api('newMap',{name:'Independent '+i,data:sample})).active;
            ids.push(mapId);
            assert.equal((await api('graph')).edges.length,1);
            memory.push(privateMiB());
        }
        for(let i=0;i<16;i++) {
            const t=performance.now();
            mapId=(await api('switchMap',{id:ids[i%ids.length]})).active;
            assert.equal((await api('graph')).nodes.length,2);
            times.push(Math.round(performance.now()-t));
            if(i%4===3)memory.push(privateMiB());
        }
        times.sort((a,b)=>a-b);
        console.log('8 maps, 16 switches with graph read, min/median/max ms',times[0],(times[7]+times[8])/2,times.at(-1));
        console.log('Server private MiB after maps 2..8 and switches 4,8,12,16',JSON.stringify(memory));
    }
} finally {
    service.stdin.end();
    const timer=setTimeout(()=>service.kill(),5000);
    await closed;clearTimeout(timer);
    if(url)assert(!existsSync(join(dir,'agent.json')));
}
