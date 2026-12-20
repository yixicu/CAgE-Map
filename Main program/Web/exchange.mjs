import { isDeepStrictEqual } from 'node:util';
import { randomUUID,createHash } from 'node:crypto';
import {figureIds} from '../Trilium/apps/server/src/services/knowledge_store.ts';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { writeFileSync,unlinkSync } from 'node:fs';
import { context } from '../Trilium/packages/trilium-core/src/services/knowledge/conditions.ts';
import { inputs } from '../Trilium/packages/trilium-core/src/services/knowledge/inference.ts';
import { validate } from './catalog.mjs';

const format='CAgE.Map/1';
function requireValue(ok,reason='Invalid graph package') {
    if (!ok) throw Error(reason);
}
function token(s,n=120) {
    requireValue(typeof s==='string'&&s.length>0&&s.length<=n&&s===s.trim()&&!/[\u0000-\u001f]/.test(s));
}
function unique(set,key) {
    requireValue(!set.has(key),'Duplicate graph ID');
    set.add(key);
}
// Only self-contained raster illustrations are portable. No external URLs or paths.
function dimensions(bytes,mime){
    if(mime==='image/png'&&bytes.length>32&&bytes.subarray(0,8).toString('hex')==='89504e470d0a1a0a'&&
        bytes.toString('ascii',12,16)==='IHDR')return [bytes.readUInt32BE(16),bytes.readUInt32BE(20)];
    if(mime==='image/webp'&&bytes.length>=30&&bytes.toString('ascii',0,4)==='RIFF'&&
        bytes.toString('ascii',8,12)==='WEBP'&&bytes.readUInt32LE(4)+8===bytes.length){
        switch(bytes.toString('ascii',12,16)){
            case 'VP8 ':return [bytes.readUInt16LE(26)&16383,bytes.readUInt16LE(28)&16383];
            case 'VP8L':return [(bytes.readUInt16LE(21)&16383)+1,((bytes.readUInt32LE(21)>>>14)&16383)+1];
            case 'VP8X':if(!(bytes[20]&2))return [bytes.readUIntLE(24,3)+1,bytes.readUIntLE(27,3)+1];
        }
    }
    return [0,0];
}
function referenced(nodes){
    const ids=new Set();
    for(const node of nodes)for(const id of figureIds(node.markdown))ids.add(id);
    return ids;
}
export function unpackFigures(nodes,figures=[],complete=false){
    requireValue(Array.isArray(figures),'Invalid illustrations');
    const wanted=referenced(nodes),result=[];
    let size=0;
    for(const {digest,mime,data} of figures){
        requireValue(wanted.delete(digest)&&typeof data==='string'&&data.length<=4194304,'Unexpected illustration');
        const bytes=Buffer.from(data,'base64');
        size+=bytes.length;
        const [w,h]=dimensions(bytes,mime);
        requireValue(w>0&&h>0&&w<=4096&&h<=4096&&w*h<=12000000&&bytes.toString('base64')===data&&
            createHash('sha256').update(bytes).digest('hex')===digest,'Invalid illustration');
        requireValue(size<=(complete?70:24)*1024*1024,'Illustrations too large');
        result.push([digest,mime,bytes]);
    }
    if(complete)requireValue(!wanted.size,'Missing illustration');
    return result;
}
export function snapshot(all,currentNodes,withFigures=true) {
    const nodes=all(`SELECT n.id,n.title,CAST(b.content AS TEXT) markdown FROM (`+currentNodes+`) n
        JOIN blobs b ON n.blobId=b.blobId WHERE n.status='verified' ORDER BY n.id`);
    const byId=new Map(nodes.map(n=>[n.id,Object.assign(n,{facets:{},statements:[]})]));
    for (const {node,facet,value} of all('SELECT node,facet,value FROM kg_facets ORDER BY node,facet,value')) {
        const n=byId.get(node);
        if (n) {
            if (!Object.hasOwn(n.facets,facet)) Object.defineProperty(n.facets,facet,{value:[],enumerable:true});
            n.facets[facet].push(value);
        }
    }
    const versions=new Set();
    for (const {node,facets,patterns,model,...s} of all(`SELECT s.*,b.model FROM kg_statements s
        LEFT JOIN kg_balances b ON b.versionId=s.versionId ORDER BY s.versionId`)) {
        if (!byId.has(node)) continue;
        versions.add(s.versionId);
        byId.get(node).statements.push({...s,facets:JSON.parse(facets),patterns:JSON.parse(patterns),
            ...(model?{balance:JSON.parse(model)}:{})});
    }
    const assertions=all(`SELECT id,subject,predicate,object,basis,conditions,confidence,weight
        FROM kg_assertions WHERE status='verified' ORDER BY id`)
        .filter(e=>byId.has(e.subject)&&byId.has(e.object)).map(e=>({...e,conditions:JSON.parse(e.conditions)}));
    const supports=[];
    const ins=new Map();
    for (const {support,versionId} of all('SELECT support,versionId FROM kg_inputs ORDER BY support,slot')) {
        if (!ins.has(support)) ins.set(support,[]);
        ins.get(support).push(versionId);
    }
    for (const {conditions,arity,ruleVersion,...s} of all(`SELECT id,kind,conditions,basis,arity,conclusion,ruleVersion
            FROM kg_supports WHERE status='verified' ORDER BY id`)) {
        const premises=ins.get(s.id)??[];
        if (!versions.has(s.conclusion)||premises.length!==arity||!premises.every(k=>versions.has(k))) continue;
        supports.push({...s,conditions:JSON.parse(conditions),...(s.kind==='step'?{premises,ruleVersion}:{})});
    }
    const data={format,nodes,assertions,supports,terms:all('SELECT facet,value FROM kg_terms ORDER BY facet,value')};
    const ids=withFigures&&referenced(nodes);
    if(ids?.size){
        const params=[JSON.stringify([...ids].sort())];
        const match=" FROM kg_figures WHERE digest IN (SELECT value FROM json_each(?))";
        const [{bytes,count}]=all("SELECT sum(length(content)) bytes,count(*) count"+match,params);
        requireValue(count===ids.size,'Missing illustration');
        requireValue(bytes<=70*1024*1024,'Illustrations too large for graph package');
        data.figures=all("SELECT digest,mime,content"+match+" ORDER BY digest",params)
            .map(({digest,mime,content})=>({digest,mime,data:Buffer.from(content).toString('base64')}));
    }
    return data;
}

// Read only the portable graph projection. Never boot Trilium against an imported file.
export function databasePackage(bytes,currentNodes) {
    requireValue(bytes instanceof Uint8Array&&Buffer.from(bytes.subarray(0,16)).toString()==='SQLite format 3\0','Expected a CAgE Map database');
    const file=join(process.env.TRILIUM_DATA_DIR,'incoming-'+randomUUID()+'.db');
    const {DatabaseSync}=createRequire(import.meta.url)('node:sqlite');
    writeFileSync(file,bytes,{flag:'wx'});
    let db;
    try {
        db=new DatabaseSync(file,{readOnly:true,allowExtension:false});
        db.exec('PRAGMA trusted_schema=OFF; PRAGMA query_only=ON; PRAGMA temp_store=MEMORY');
        const tables=new Set(db.prepare("SELECT name FROM sqlite_schema WHERE type='table' AND sql LIKE 'CREATE TABLE%'").all().map(t=>t.name));
        for (const table of ['notes','blobs','revisions','kg_nodes','kg_facets','kg_statements','kg_balances','kg_assertions','kg_inputs','kg_supports','kg_terms'])
            requireValue(tables.has(table));
        const data=snapshot((sql,args=[])=>db.prepare(sql).all(...args),currentNodes);
        planImport(data,()=>[],currentNodes);
        return data;
    } catch {throw Error('Expected a closed CAgE Map database or a graph package');}
    finally {
        db?.close();
        for (const suffix of ['','-wal','-shm','-journal']) {
            try {unlinkSync(file+suffix);} catch(e) {if (e.code!=='ENOENT') throw e;}
        }
    }
}

// Files describe a closed graph. No path, principal, decision or raw database command comes from the file.
export function planImport(data,all,currentNodes) {
    requireValue(data?.format===format&&['nodes','assertions','supports','terms'].every(k=>Array.isArray(data[k])),'Expected CAgE graph package');
    const ids=new Set(),versions=new Set(),statements=new Set(),labels=new Set();
    for (const {facet,value} of data.terms) {
        requireValue(['field','kind','tags'].includes(facet));
        token(value,facet==='tags'?64:120);
        unique(labels,facet+'\n'+value);
    }
    for (const {id,title,markdown,facets,statements:claims} of data.nodes) {
        unique(ids,id);
        requireValue(Array.isArray(claims)&&facets&&typeof facets==='object'&&!Array.isArray(facets));
        requireValue(facets.field===undefined||Array.isArray(facets.field)&&facets.field.length===1,'Expected one primary field');
        validate('create',{id,requestId:'transfer',title,markdown,tags:facets.tags??[],field:facets.field?.[0]??'Unfiled',
            secondaryFields:facets.secondaryFields??[]});
        requireValue(markdown.trim()&&title.trim()&&!markdown.includes('\0')&&!title.includes('\0'));
        for (const [facet,values] of Object.entries(facets)) {
            token(facet);
            requireValue(Array.isArray(values)&&new Set(values).size===values.length);
            for (const value of values) {
                token(value,facet==='tags'?64:120);
                if (['field','secondaryFields','kind','tags'].includes(facet)) requireValue(labels.has((facet==='secondaryFields'?'field':facet)+'\n'+value),'Missing graph term');
            }
        }
        for (const s of claims) {
            token(s.id);token(s.versionId);
            unique(statements,s.id);unique(versions,s.versionId);
            requireValue(typeof s.anchor==='string'&&!!s.anchor.trim()&&markdown.includes(s.anchor)
                &&markdown.indexOf(s.anchor)===markdown.lastIndexOf(s.anchor),'Invalid statement anchor');
        }
    }
    const evaluate=context([]);
    for (const e of data.assertions) {
        validate('link',{...e,requestId:'transfer'});
        requireValue(ids.has(e.subject)&&ids.has(e.object),'Missing graph endpoint');
        requireValue(Array.isArray(e.conditions)&&evaluate(e.conditions)!=='conflict'&&Number.isFinite(e.confidence)
            &&Number.isFinite(e.weight)&&e.basis.trim()&&e.predicate.trim(),'Invalid graph link');
    }
    for (const s of data.supports) {
        token(s.id);
        requireValue(versions.has(s.conclusion)&&inputs(s).every(v=>versions.has(v))&&typeof s.basis==='string'
            &&s.basis.trim()&&Array.isArray(s.conditions)&&evaluate(s.conditions)!=='conflict','Invalid graph support');
    }
    const fresh={},conflicts=[];
    const figures=unpackFigures(data.nodes,data.figures,true);
    const known=new Set(all('SELECT facet,value FROM kg_terms').map(t=>t.facet+'\n'+t.value));
    fresh.terms=data.terms.filter(t=>!known.has(t.facet+'\n'+t.value));
    let local;
    for (const key of ['nodes','assertions','supports']) {
        const existing=new Set(all('SELECT id FROM kg_'+key+' WHERE id IN (SELECT value FROM json_each(?))',
            [JSON.stringify(data[key].map(n=>n.id))]).map(n=>n.id));
        let compare;
        if (existing.size) {
            local??=snapshot(all,currentNodes,false);
            compare=new Map(local[key].map(n=>[n.id,n]));
        }
        const seen=new Set();
        fresh[key]=data[key].filter(n=>{
            unique(seen,n.id);
            if (!existing.has(n.id)) return true;
            if (!isDeepStrictEqual(n,compare.get(n.id))) conflicts.push(n.id);
            return false;
        });
    }
    const reserved=new Set(all('SELECT id,versionId FROM kg_statements').flatMap(s=>['i:'+s.id,'v:'+s.versionId]));
    for (const n of fresh.nodes) for (const s of n.statements) {
        if (reserved.has('i:'+s.id)||reserved.has('v:'+s.versionId)) conflicts.push(s.id);
    }
    const counts=Object.fromEntries(Object.entries(fresh).map(([key,list])=>[key,list.length]));
    return {fresh,figures,counts,conflicts:conflicts.slice(0,8),conflictCount:conflicts.length};
}
