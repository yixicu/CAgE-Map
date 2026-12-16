import {createRequire} from 'node:module';
import {resolve,dirname,join,basename,relative} from 'node:path';
import {mkdirSync,readFileSync,writeFileSync,mkdtempSync,readdirSync,copyFileSync,existsSync} from 'node:fs';
import {createHash} from 'node:crypto';

const here=import.meta.dirname,root=resolve(here,'../..'),program=join(root,'Main program'),tr=join(program,'Trilium');
const work=join(root,'Dependencies/Distribution');
const src=join(program,'Web'),nodeModules=join(tr,'node_modules');
const {modules}=await import('../Web/runtime.mjs');
const {build}=createRequire(join(tr,'package.json'))('esbuild');
const stage=mkdtempSync(join(work,'stage-')),app=join(stage,'App'),engine=join(app,'Engine');
const read=name=>readFileSync(name,'utf8');
function copy(from,to) {
    const target=join(app,to);
    mkdirSync(dirname(target),{recursive:true});
    copyFileSync(from,target);
}
copy(join(work,'Update.exe'),'Update.exe');
copy(join(root,'Dependencies/Desktop/CAgE Map.exe'),'../CAgE Map.exe');
copy(join(root,'M42-knowledge-graph.ico'),'M42-knowledge-graph.ico');
copy(join(work,'version.txt'),'version.txt');
copy(join(here,'runtime.mjs'),'Web/runtime.mjs');
for(const name of ['server.mjs','kg.mjs','catalog.mjs','map-worker.mjs','maps.mjs','map-storage.mjs'])
    copy(join(src,name),'Web/'+name);
for(const name of ['index.html','map.css','milkyway.webp'])copy(join(src,'client',name),'Web/client/'+name);
// Keep Universe in its own on-demand bundle, as well as the review
// diff library, Markdown and KaTeX separate until their first use.
await build({entryPoints:[join(src,'client/app.mjs')],bundle:true,platform:'browser',
    target:'es2022',format:'esm',minify:true,external:['/diff.mjs','./universe.mjs'],
    outfile:join(app,'Web/client/app.mjs'),legalComments:'eof'});
await build({entryPoints:[join(src,'client/universe.mjs')],bundle:true,platform:'browser',
    target:'es2022',format:'esm',minify:true,external:['./score.mjs'],outfile:join(app,'Web/client/universe.mjs'),legalComments:'eof'});
await build({entryPoints:[join(src,'client/score.mjs')],bundle:true,platform:'browser',
    target:'es2022',format:'esm',minify:true,outfile:join(app,'Web/client/score.mjs'),legalComments:'eof'});
const katex='katex/dist/';
for(const name of [katex+'katex.min.js',katex+'katex.min.css','markdown-it/dist/markdown-it.min.js',
        ...readdirSync(join(modules,katex,'fonts')).filter(n=>n.endsWith('.woff2')).map(n=>katex+'fonts/'+n)])
    copy(join(modules,name),'Web/vendor/'+name);
copy(join(nodeModules,'diff/dist/diff.min.js'),'Web/vendor/diff.min.js');
copy(join(nodeModules,'better-sqlite3/prebuilds/win32-x64.node'),'Engine/win32-x64.node');
copy(join(tr,'packages/trilium-core/src/assets/schema.sql'),'Engine/assets/schema.sql');
for(const name of ['config-sample.ini','db/image-deleted.png','translations/en/server.json','translations/cn/server.json'])
    copy(join(tr,'apps/server/src/assets',name),'Engine/assets/'+name);
const output=await build({
    absWorkingDir:program,entryPoints:['Web/library.mjs'],bundle:true,platform:'node',target:'node24',
    outdir:engine,format:'esm',splitting:true,outExtension:{'.js':'.mjs'},chunkNames:'parts/[hash]',
    metafile:true,logLevel:'silent',minify:true,legalComments:'eof',loader:{'.css':'text'},external:['vite','electron'],
    banner:{js:"import {createRequire as __from} from 'node:module';const require=__from(import.meta.url),__filename=import.meta.filename,__dirname=import.meta.dirname;"},
    plugins:[{name:'map-only',setup(b){
        // Only exclude lazy providers for features outside the map. Never replace a static import.
        b.onResolve({filter:/^(?:officeparser$|docx(?:\/|$)|express-openid-connect$|highlight.js\/lib\/languages\/|highlightjs-|@triliumnext\/(?:codemirror|commons\/src\/lib\/spreadsheet)|\.\/providers\/|\.\.\/\.\.\/services\/llm\/|\.\.\/\.\.\/share\/index|\.\/import\/zip|\.\/share_theme|\.\.\/routes\/session_parser)/},
            args=>args.kind==='dynamic-import'?{path:'optional',namespace:'omitted'}:null);
        b.onLoad({filter:/.*/,namespace:'omitted'},()=>({contents:"throw Error('This optional Trilium feature is not included in CAgE Map.')"}));
        b.onLoad({filter:/[\\/]Web[\\/]sample\.mjs$/},()=>({contents:"export function example(){throw Error('No sample data installed')}"}));
    }}]
}).catch(e=>{console.error(e.errors?.slice(0,5)||e);process.exit(1);});
writeFileSync(join(work,'bundle.json'),JSON.stringify(output.metafile));
const packages=new Set([join(modules,'katex'),join(modules,'markdown-it'),join(nodeModules,'diff'),join(nodeModules,'better-sqlite3')]);
for(const result of Object.values(output.metafile.outputs)) for(const key of Object.keys(result.inputs)) {
    if(!result.inputs[key].bytesInOutput) continue;
    const parts=resolve(program,key).split(/[\\/]node_modules[\\/]/);
    if(parts.length<2) continue;
    const names=parts.at(-1).split(/[\\/]/);
    const count=names[0].startsWith('@')?2:1;
    packages.add(join(parts.slice(0,-1).join('/node_modules/'),'node_modules',...names.slice(0,count)));
}
const notices=[`Milky Way panorama, Deep Star Maps 2020 (SVS 4851), Ernie Wright
NASA/Goddard Space Flight Center Scientific Visualization Studio.
Gaia DR2: ESA/Gaia/DPAC. https://svs.gsfc.nasa.gov/4851/
Source: milkyway_2020_4k.exr, celestial coordinates. Adapted for low-light display in CAgE Map.`];
for(const dir of [...packages].sort()) {
    if(!existsSync(join(dir,'package.json'))) continue;
    const p=JSON.parse(read(join(dir,'package.json')));
    const names=readdirSync(dir).filter(n=>/^(licen[cs]e|copyright|notice)([.-](txt|md|rst|apache|mit))*$/i.test(n));
    notices.push(p.name+' '+p.version+'   '+JSON.stringify(p.license??'')+'\n'+names.map(n=>read(join(dir,n))).join('\n'));
}
// Include locally available notices for the crates selected for the Windows build.
const registry=join(root,'Dependencies/Desktop/cargo/registry/src');
const locked=new Set([...read(join(program,'Desktop/Cargo.lock')).matchAll(/^name = "(.+)"\r?\nversion = "(.+)"\r?$/gm)].map(m=>m[1]+'-'+m[2]));
for(const source of readdirSync(registry)) for(const name of readdirSync(join(registry,source)).sort()) {
    if(!locked.has(name))continue;
    const dir=join(registry,source,name);
    const meta=read(join(dir,'Cargo.toml'));
    const license=meta.match(/^license = "(.+)"/m)?.[1]??'';
    const repo=meta.match(/^repository = "(.+)"/m)?.[1]??'';
    const files=readdirSync(dir,{withFileTypes:true}).filter(f=>f.isFile()&&/^(licen[cs]e|copying|copyright|notice)(\.|-|$)/i.test(f.name));
    notices.push(name+'   '+license+'   '+repo+'\n'+files.map(f=>read(join(dir,f.name))).join('\n'));
}
writeFileSync(join(app,'THIRD-PARTY.txt'),notices.join('\n\n----------\n\n'));
copy(join(tr,'LICENSE'),'Trilium-AGPL.txt');
copy(join(dirname(process.execPath),'LICENSE'),'Node-LICENSE.txt');
for(const f of [join(stage,'CAgE Map.exe'),join(app,'Update.exe')]) {
    const bytes=readFileSync(f);
    for(const enc of ['utf8','utf16le']) if(bytes.includes(Buffer.from(root,enc)))
        throw Error('Local project path in '+basename(f));
}
const digest=path=>createHash('sha256').update(readFileSync(path)).digest('hex');
const files=readdirSync(app,{recursive:true,withFileTypes:true}).filter(e=>e.isFile()).map(e=>join(e.parentPath,e.name)).sort();
writeFileSync(join(app,'contents.sha256'),files.map(f=>digest(f)+'  '+relative(app,f)).join('\n'));
writeFileSync(join(work,'stage.txt'),stage);
console.log(basename(stage),files.length+' program files',packages.size+' bundled packages',
   Math.round(Object.values(output.metafile.outputs).reduce((s,f)=>s+f.bytes,0)/1048576*10)/10+' MiB JS');
