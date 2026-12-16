// Offline benchmark on authored PDEAtlas cards (not Lean proof-term extraction).
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

const chapters=['Foundations','Sobolev','Elliptic','Parabolic','Hyperbolic','Fluid','Variational','Symbolic'];
const key=(a,b)=>a+':'+b;
const bump=(m,k,value=1)=>m.set(k,(m.get(k)??0)+value);
const get=(m,k)=>m.get(k)??0;

export function parseCards(files) {
  const nodes=[], aliases=new Map(), dependencies=new Map();
  for(const [file,src] of files) {
    const chapter=file.match(/^Blueprint\/Chapters\/([\w]+)/)?.[1];
    if(!chapter) throw new Error('invalid chapter path: '+file);
    let current=null;
    const add=(refs)=>{
      for(const from of refs.split(',').map(x=>x.trim()).filter(Boolean)) {
        if(!dependencies.has(from)) dependencies.set(from,new Map());
        const targets=dependencies.get(from);
        targets.set(current.id,(targets.get(current.id)??0)|current.flag);
      }
    };
    for(const line of src.split(/\r?\n/)) {
      const header=line.match(/^\s*(:{3,})(definition|theorem|proof)\s+"([^"]+)"(.*)$/);
      if(header) {
        const [,fence,type,id,attrs]=header;
        current={id,flag:type==='proof'?2:1,fence};
        if(type!=='proof') {
          if(aliases.has(id)) throw new Error('duplicate declaration: '+id);
          aliases.set(id,nodes.length);
          nodes.push({chapter,fine:attrs.match(/\(parent\s*:=\s*"([^"]+)"\)/)?.[1]??'(ungrouped)',type});
        }
        for(const m of attrs.matchAll(/\(uses\s*:=\s*"([^"]*)"\)/g)) add(m[1]);
      } else if(current && line.trim()===current.fence) current=null;
      else if(current) for(const m of line.matchAll(/\{uses\s+"([^"]+)"\}/g)) add(m[1]);
    }
  }
  const edges=[];let unresolved=0;
  for(const [a,targets] of dependencies) for(const [b,flags] of targets) {
    if(!aliases.has(a)||!aliases.has(b)) {unresolved++;continue;}
    edges.push({from:aliases.get(a),to:aliases.get(b),flags});
  }
  return {nodes,edges,unresolved};
}

export function scoreVisible(groups,fine,edges) {
  const regions=[...new Set(groups)], out=new Map(), incoming=new Map(), coarse=new Map();
  const adj=groups.map(()=>[]), results=new Map(), fixed=new Map();
  for(const [a,b] of edges) {
    adj[a].push(b);
    const x=groups[a],y=groups[b];
    if(x===y) continue;
    bump(out,x);bump(incoming,y);bump(coarse,key(x,y));
  }
  for(const a of regions) for(const b of regions) if(a!==b&&!coarse.has(key(a,b))) {
    let aggregate=0;
    for(const m of regions) if(m!==a&&m!==b) aggregate+=get(coarse,key(a,m))*get(coarse,key(m,b));
    results.set(key(a,b),{uniform:1,degree:get(out,a)*get(incoming,b),aggregate,exact:0,localized:0,three:0,combined:0});
  }
  for(let u=0;u<groups.length;u++) for(const v of adj[u]) {
    const a=groups[u],m=groups[v];
    if(a===m) continue;
    for(const w of adj[v]) {
      const b=groups[w];
      if(b!==a&&b!==m) {
        const k=key(a,b), r=results.get(k);
        if(!r) continue;
        r.exact++;
        if(!fixed.has(k)) fixed.set(k,new Map());
        const bins=fixed.get(k), bin=JSON.stringify([fine[u],fine[w]]);
        bump(bins,bin);
        r.localized=Math.max(r.localized,get(bins,bin));
      }
      for(const z of adj[w]) {
        const c=groups[z];
        if(c===a||c===m||c===b||b===a) continue;
        const r=results.get(key(a,c));
        if(r) r.three++;
      }
    }
  }
  for(const r of results.values()) r.combined=r.exact+r.three;
  return results;
}

function runMasks(groups,fine,edges) {
  const masks=new Set(edges.map(([u,v])=>key(groups[u],groups[v]))
    .filter(k=>{const [a,b]=k.split(':');return a!==b;}));
  const metrics={};let minErased=Infinity,maxErased=0;
  for(const hidden of masks) {
    const visible=edges.filter(([u,v])=>key(groups[u],groups[v])!==hidden);
    minErased=Math.min(minErased,edges.length-visible.length);
    maxErased=Math.max(maxErased,edges.length-visible.length);
    const scores=scoreVisible(groups,fine,visible), truth=scores.get(hidden);
    for(const [metric,v] of Object.entries(truth)) {
      let ahead=0,tied=0;
      for(const row of scores.values()) {
        ahead+=Number(row[metric]>v);
        tied+=Number(row[metric]===v);
      }
      const hit=Math.min(1,Math.max(0,10-ahead)/tied);
      const m=metrics[metric]??={allRecall:0,supportedRecall:0,supportedMasks:0};
      m.allRecall+=hit/masks.size;
      if(v>0) {m.supportedRecall+=hit/masks.size;m.supportedMasks++;}
    }
  }
  return {regions:new Set(groups).size,masks:masks.size,minErased,maxErased,metrics};
}

export function readCards(root) {
  const names=chapters.map(chapter=>'Blueprint/Chapters/'+chapter+'.lean');
  const found=new Map();
  const get=name=> {
    if(!found.has(name)) found.set(name,readFileSync(join(root,name),'utf8'));
    return found.get(name);
  };
  for(const name of names)
    for(const m of get(name).matchAll(/^\{include\s+\d+\s+(Blueprint\.[\w.]+)\}/gm)) get(m[1].replaceAll('.','/')+'.lean');
  return found;
}
if(process.argv[1] && import.meta.url===pathToFileURL(process.argv[1]).href) {
  const files=readCards(process.argv[2]), {nodes,edges,unresolved}=parseCards(files);
  const f=nodes.map(n=>n.fine), c=nodes.map(n=>n.chapter);
  const pairs=edges.map(e=>[e.from,e.to]);
  console.log(JSON.stringify({files:files.size,nodes:nodes.length,edges:edges.length,unresolved,
    authoredParents:runMasks(f,f,pairs),matchedChapterMasks:runMasks(c,f,pairs)},null,2));
}
