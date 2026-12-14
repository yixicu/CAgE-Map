import {createReadStream,existsSync,lstatSync,mkdirSync,readFileSync,realpathSync,renameSync,unlinkSync,writeFileSync} from 'node:fs';
import {copyFile,constants,lstat,mkdir,readdir,rmdir,unlink} from 'node:fs/promises';
import {createHash,randomUUID} from 'node:crypto';
import {dirname,isAbsolute,join,relative,resolve,sep} from 'node:path';
import {dir,library,root} from './runtime.mjs';

export const base=join(dir,'Maps');
const index=join(dir,'maps.json');
const marker='.cage-map';
const mapId=/^m-[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;
// The original default map shares its root with the library manifest and session files.
const legacyFiles=/^(?:document\.db(?:-wal|-shm|-journal)?|config\.ini|backup|attachments|files|images|log|tmp|blobs|revisions|anonymized-db|ocr-cache|resources)$/;
export const legacy=m=>m.id==='default'&&!m.key;
export function location(m) {
    if(legacy(m))return dir;
    const leaf=m.key??m.id;
    if(!mapId.test(leaf))throw Error('Invalid map folder');
    return join(m.parent??base,leaf);
}
function inside(parent,path){
    const r=relative(parent,path);
    return !isAbsolute(r)&&r!=='..'&&!r.startsWith('..'+sep);
}
function folder(path) {
    for(let p=path;;p=dirname(p)) {
        const stat=lstatSync(p);
        if(stat.isSymbolicLink()||!stat.isDirectory())throw Error('Choose a folder without links');
        if(p===dirname(p))break;
    }
}
export function parentFor(value) {
    if(value==null||value==='')return undefined;
    if(typeof value!=='string'||!isAbsolute(value)||value.includes('\0')||
       (process.platform==='win32'&&(!/^[A-Za-z]:[\\/]/.test(value)||value.slice(2).includes(':'))))
        throw Error('Choose an existing local folder');
    const path=resolve(value);
    if(!relative(path,base))return undefined;
    if(!existsSync(path))throw Error('Choose an existing local folder');
    folder(path);
    const real=realpathSync.native(path);
    if(!relative(root,real)||[dir,join(root,'Libraries'),join(root,'App'),join(root,'Runtime'),join(root,'Main program'),join(root,'Dependencies')].some(p=>inside(p,real)))
        throw Error('Choose a folder outside the application and library');
    for(let p=real;;p=dirname(p)){
        if(existsSync(join(p,marker))||existsSync(join(p,'document.db')))throw Error('Choose a folder outside another map');
        if(p===dirname(p))break;
    }
    return real;
}
export function available(m) {
    try {
        const path=location(m);
        folder(path);
        const owner=join(path,marker);
        if(m.parent||m.key||(!legacy(m)&&existsSync(owner))) {
            if(!lstatSync(owner).isFile()||readFileSync(owner,'utf8')!==m.id)return false;
        }
        const db=lstatSync(join(path,'document.db'));
        return db.isFile()&&db.nlink===1;
    } catch {return false;}
}
export function loadCatalog() {
    const initial={id:'default',name:library==='review'||library.startsWith('test-sample-')?'Example':'Personal'};
    if(!existsSync(index))return {maps:[initial],active:initial.id,trash:[],first:true};
    const data=JSON.parse(readFileSync(index,'utf8'));
    if(data.format===undefined){data.maps.unshift(initial);data.trash=[];}
    else if(data.format!==2)throw Error('Unknown map catalog');
    const ids=new Set(),folders=new Set();
    for(const m of [...data.maps,...data.trash]){
        if((m.id!=='default'&&!mapId.test(m.id))||ids.has(m.id)||typeof m.name!=='string'||
            (m.parent!==undefined&&(!isAbsolute(m.parent)||legacy(m))))throw Error('Invalid map catalog');
        if(m.key!==undefined&&m.id!=='default')throw Error('Unexpected map folder key');
        const path=location(m).toLowerCase();
        if(folders.has(path))throw Error('Duplicate map folder');
        folders.add(path);
        ids.add(m.id);
    }
    return {active:data.active,maps:data.maps,trash:data.trash};
}
export function saveCatalog({active,maps,trash}) {
    const tmp=index+'.'+randomUUID()+'.tmp';
    try{
        writeFileSync(tmp,JSON.stringify({format:2,active,maps,trash}),{flag:'wx',mode:0o600,flush:true});
        renameSync(tmp,index);
    }finally{if(existsSync(tmp))unlinkSync(tmp);}
}
export async function createFolder(m) {
    if(!m.parent)mkdirSync(base,{recursive:true});
    const place=location(m);
    folder(dirname(place));
    try{await mkdir(place);}catch(e){
        if(e.code==='EEXIST')throw Error('Destination already exists');
        throw Error('Cannot create a map folder here');
    }
    try{writeFileSync(join(place,marker),m.id,{flag:'wx'});}
    catch(e){await rmdir(place).catch(()=>{});throw e;}
}
async function hash(path){
    const digest=createHash('sha256');
    for await(const chunk of createReadStream(path))digest.update(chunk);
    return digest.digest('hex');
}
// Enumerate before copying. Never traverse a junction or remove new, unexamined files.
export async function inventory(m){
    const place=location(m);
    folder(place);
    const files=[],dirs=[];
    async function scan(rel){
        for(const name of await readdir(join(place,rel))){
            if(!rel&&legacy(m)&&!legacyFiles.test(name))continue;
            const key=join(rel,name);
            const info=await lstat(join(place,key));
            if(info.isSymbolicLink())throw Error('Linked files cannot be migrated or erased');
            if(info.isDirectory()){dirs.push(key);await scan(key);}
            else if(info.isFile()&&info.nlink===1)files.push([key,info.size,info.mtimeMs,info.ino]);
            else throw Error('Unsupported file in map');
        }
    }
    await scan('');
    return {files,dirs};
}
async function ensureUnchanged(m,plan){
    if(JSON.stringify(await inventory(m))!==JSON.stringify(plan))throw Error('Map files changed during operation');
}
export async function copyMap(m,next,plan){
    const from=location(m),to=location(next);
    for(const key of plan.dirs)await mkdir(join(to,key));
    for(const [key] of plan.files){
        if(key===marker)continue;
        const src=join(from,key),dest=join(to,key);
        await copyFile(src,dest,constants.COPYFILE_EXCL);
        if(await hash(src)!==await hash(dest))throw Error('File verification failed');
    }
    if(!available(next))throw Error('Map copy incomplete');
    const {DatabaseSync}=await import('node:sqlite');
    const db=new DatabaseSync(join(to,'document.db'),{readOnly:true,allowExtension:false});
    try{
        db.exec('PRAGMA trusted_schema=OFF;PRAGMA query_only=ON;PRAGMA temp_store=MEMORY');
        if(db.prepare('PRAGMA quick_check(1)').get().quick_check!=='ok'||
           !db.prepare("SELECT 1 FROM sqlite_schema WHERE name='kg_nodes' AND type='table'").get())throw Error('Map integrity check failed');
    } finally {db.close();}
    // A concurrent edit must not be hidden by a successful copy.
    await ensureUnchanged(m,plan);
}
export async function cleanFiles(m,plan){
    const place=location(m);
    await ensureUnchanged(m,plan);
    // Leave the database and the ownership marker to the end.
    const rank=key=>key===marker?2:key==='document.db'?1:0;
    for(const [key] of plan.files.sort(([a],[b])=>rank(a)-rank(b)))await unlink(join(place,key));
    for(const key of plan.dirs.reverse())await rmdir(join(place,key));
    if(!legacy(m))await rmdir(place);
}
