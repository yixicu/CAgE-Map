import assert from 'node:assert/strict';
import {performance} from 'node:perf_hooks';
import {parseCards, readCards} from './benchmark-pdeatlas-regional.mjs';
import {projectDependencies,maskDependencyArc} from '../Main program/Web/experiments/typed-dependency-view.mjs';

const {edges}=parseCards(readCards(process.argv[2]));
// Both are authored uses. Source labels and counts are not claims of "Derives".
const facts=edges.flatMap(({from,to,flags},i)=>[1,2].filter(lane=>flags&lane)
    .map(lane=>({subject:to,predicate:'Uses',object:from,supports:[{id:i+':'+lane,lane}]})));
const start=performance.now();
const {arcs}=projectDependencies(facts);
const pairs=xs=>xs.map(({from,to})=>from+':'+to).sort();
assert.deepEqual(pairs(arcs),pairs(edges));
const initialProjectionMs=performance.now()-start;
let duplicated=0,leaksByRemovingOne=0,leaksByRemovingWholeArc=0;
for(const {from,to,evidence} of arcs) {
    if(evidence.length<2) continue;
    duplicated++;
    const leaks=xs=>projectDependencies(xs).arcs.some(a=>a.from===from&&a.to===to);
    leaksByRemovingOne+=Number(leaks(facts.filter(f=>f!==evidence[0])));
    leaksByRemovingWholeArc+=Number(leaks(maskDependencyArc(facts,from,to)));
}
assert.equal(leaksByRemovingWholeArc,0);
console.log(JSON.stringify({source:'PDEAtlas',facts:facts.length,uniqueArcs:arcs.length,duplicated,
    leaksByRemovingOne,leaksByRemovingWholeArc,initialProjectionMs},null,2));
