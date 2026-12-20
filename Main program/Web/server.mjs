import { createServer } from 'node:http';
import { randomBytes } from 'node:crypto';
import { mkdirSync,existsSync,unlinkSync,writeFileSync,readFileSync } from 'node:fs';
import { join,extname } from 'node:path';
import { openMaps } from './maps.mjs';
import { root,dir,modules,library,port,installed } from './runtime.mjs';

// Bind before opening SQLite, so there can only be one production owner.
const server=createServer(handle);
await new Promise((ok,fail)=>server.once('error',fail).listen(port,'127.0.0.1',ok));
const host='127.0.0.1:'+server.address().port;
const url='http://'+host;
const token=()=>randomBytes(32).toString('hex');
const agent=token(), browser=token(), cookie='map'+server.address().port+'='+browser;
const tr=join(root,installed?'App/Engine':'Main program/Trilium');
const app=installed?tr:join(tr,'apps/server');
mkdirSync(dir,{recursive:true});
const desktop=process.env.CAGE_DESKTOP==='1';
if (desktop) {
    // The desktop window holds the only writer for this pipe. EOF also covers an unexpected exit.
    process.stdin.on('end',()=>{
        server.close(()=>process.exit(0));
        server.closeIdleConnections();
        setTimeout(()=>process.exit(0),2500).unref();
    });
    process.stdin.resume();
    process.on('exit',()=>{
        const file=join(dir,'agent.json');
        try {if (JSON.parse(readFileSync(file,'utf8')).pid===process.pid) unlinkSync(file);} catch {}
    });
}
for (const key of Object.keys(process.env)) if (/^(TRILIUM_|BETTERSQLITE3_)/i.test(key)) delete process.env[key];
Object.assign(process.env,{TRILIUM_ENV:'dev',NODE_ENV:'development',TRILIUM_HOST:'127.0.0.1',
    TRILIUM_RESOURCE_DIR:installed?tr:join(app,'src'),TRILIUM_DATA_DIR:dir,NODE_DISABLE_COMPILE_CACHE:'1',
    TEMP:dir,TMP:dir,APPDATA:dir,LOCALAPPDATA:dir,HOME:dir,USERPROFILE:dir});
if (installed) {
    process.env.BETTERSQLITE3_NATIVE_PATH=join(tr,'win32-x64.node');
    process.env.NODE_ENV=process.env.TRILIUM_ENV='production';
}
process.chdir(app);
const assetsVersion=installed?readFileSync(join(root,'App/version.txt'),'utf8').trim():null;
let dispatch;
dispatch=await openMaps(tr);
for (const [name,key] of desktop?[['agent',agent]]:[['agent',agent],['browser',browser]]) {
    writeFileSync(join(dir,name+'.json'),JSON.stringify({url,key,pid:process.pid}),{mode:0o600});
}
if (desktop) process.stdout.write('CAGE_READY '+url+'/#access='+browser+'\n');
else console.log('CAgE Map · '+library+' · '+url);

function asset(path) {
    if (path==='/diff.mjs') return installed?join(modules,'diff.min.js'):join(tr,'node_modules/diff/dist/diff.min.js');
    if (path==='/brand.ico') return join(installed?join(root,'App'):root,'M42-knowledge-graph.ico');
    if (path==='/markdown.js') return join(modules,'markdown-it/dist/markdown-it.min.js');
    if (/^\/(?:katex\.min\.(?:css|js)|fonts\/KaTeX_[\w-]+\.woff2?)$/.test(path)) return join(modules,'katex/dist',path.slice(1));
    if (path==='/'||/^\/settings(?:\/(?:appearance|graph|editor|vocabulary|maps|guide|updates))?$/.test(path)) return join(import.meta.dirname,'client/index.html');
    if (/^\/(?:app\.mjs|guide\.mjs|pictures\.mjs|surfaces\.mjs|universe\.mjs|stellar\.mjs|optics\.mjs|galaxy\.mjs|milkyway\.webp|soundtrack\.mjs|score\.mjs|nocturne\.mjs|tides\.mjs|aurora\.mjs|flight\.mjs|outline\.mjs|transfer\.mjs|storage\.mjs|artwork\.mjs|review\.mjs|settings\.mjs|choices\.mjs|preferences\.mjs|export\.mjs|graph\.mjs|space\.mjs|disc\.mjs|cloud\.mjs|signals\.mjs|selection\.mjs|motion\.mjs|field-view\.mjs|currents\.mjs|branches\.mjs|layout\.mjs|relief\.mjs|context\.mjs|latex\.mjs|render\.mjs|icons\.mjs|map\.css)$/.test(path))
        return join(import.meta.dirname,'client',path.slice(1));
}
async function handle(req,res) {
    function reply(code,value) {
        res.writeHead(code,{'Content-Type':'application/json; charset=utf-8'});
        res.end(JSON.stringify(value));
    }
    res.setHeader('Cache-Control','no-store');
    res.setHeader('Referrer-Policy','no-referrer');
    res.setHeader('X-Content-Type-Options','nosniff');
    res.setHeader('Cross-Origin-Resource-Policy','same-origin');
    res.setHeader('Content-Security-Policy',"default-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; font-src 'self'; connect-src 'self'; img-src 'self' blob: data:");
    if (req.headers.host!==host || (req.headers.origin && req.headers.origin!==url)) return reply(403,{error:'Origin denied'});
    if (!dispatch) return reply(503,{error:'Starting'});
    const path=req.url;
    if (req.method==='GET') {
        if (path==='/health') return reply(200,{library,ready:true});
        const match=/^\/figure\/([a-zA-Z0-9_-]{1,96})\/([a-f0-9]{64})$/.exec(path);
        if(match){
            if(!req.headers.cookie?.split(/; */).includes(cookie))return reply(403,{error:'Access denied'});
            try{
                const figure=await dispatch(true,'figure',{digest:match[2]},match[1]);
                if(figure&&['image/png','image/webp'].includes(figure.mime)){
                    res.writeHead(200,{'Content-Type':figure.mime,'Content-Length':figure.content.byteLength});
                    return res.end(figure.content);
                }
            }catch{/* A map switch invalidates old URLs. */}
            return reply(404,{error:'Illustration unavailable'});
        }
        const file=asset(path);
        if (!file || !existsSync(file)) return reply(404,{error:'Not found'});
        const type={'.mjs':'text/javascript','.js':'text/javascript','.css':'text/css','.ico':'image/x-icon','.webp':'image/webp',
            '.html':'text/html','.woff':'font/woff','.woff2':'font/woff2'}[extname(file)];
        // A running installation has immutable assets. Revalidate on reload
        // so the same local origin cannot reuse modules after an upgrade.
        if(assetsVersion){
            res.setHeader('Cache-Control','private, no-cache');
            const tag='"'+assetsVersion+':'+path.replace(/[^a-zA-Z0-9.]/g,'-')+'"';
            res.setHeader('ETag',tag);
            if(req.headers['if-none-match']===tag){res.writeHead(304);return res.end();}
        }
        res.writeHead(200,{'Content-Type':type});
        return res.end(readFileSync(file));
    }
    const dbUpload=path==='/database';
    if (req.method!=='POST' || req.headers['content-type']!==(dbUpload?'application/octet-stream':'application/json')) return reply(400,{error:'Invalid request'});
    const auth=req.headers.authorization;
    const same=req.headers.origin===url;
    if (path==='/session' && same && auth==='Bearer '+browser) {
        res.setHeader('Set-Cookie',cookie+'; HttpOnly; SameSite=Strict; Path=/');
        return reply(200,{ok:true});
    }
    const web=(path==='/api'||path==='/transfer'||dbUpload) && same && req.headers.cookie?.split(/; */).includes(cookie);
    if (!web && !(path==='/tools' && !req.headers.origin && auth==='Bearer '+agent)) return reply(403,{error:'Access denied'});
    try {
        const chunks=[];
        const limit=dbUpload?96*1024*1024:web&&path==='/transfer'?98*1024*1024:16000000;
        let size=0;
        for await (const chunk of req) {
            size+=chunk.length;
            if (size>limit) return reply(413,{error:'Request too large'});
            chunks.push(chunk);
        }
        const {name,args,mapId}=dbUpload?{name:'databasePackage',args:Buffer.concat(chunks),mapId:req.headers['x-map-id']}:
            JSON.parse(Buffer.concat(chunks).toString());
        if (name==='figure')return reply(400,{error:'Invalid request'});
        if (path==='/transfer'&&!['importGraph','inspectGraph','newMap','create','revise'].includes(name)) return reply(400,{error:'Invalid request'});
        const result=await dispatch(web,name,args,mapId);
        if (result?.json!==undefined) {
            res.writeHead(200,{'Content-Type':'application/json; charset=utf-8'});
            return res.end(`{"result":${result.json},"library":${JSON.stringify(library)}}`);
        }
        reply(200,{result,library});
    } catch (e) {
        const message=e instanceof Error?e.message:'Invalid request';
        const safe=/^[\p{L}\d. ,:'_-]{1,140}$/u.test(message) && !/SQL|SELECT|INSERT/i.test(message);
        reply(400,{error:safe?message:'Invalid request',field:e.field,expected:e.expected});
    }
}
