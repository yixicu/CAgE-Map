import assert from 'node:assert/strict';
import test from 'node:test';
import { summarizeInterior, predictInterior } from '../Main program/Web/experiments/region-interior.mjs';

test('visible boundary is separate from known interior and preserves edge direction',()=>{
 const r=summarizeInterior([0,0,1,1],[[0,1],[0,2],[3,0]]);
 assert.deepEqual(r.boundary[0],{size:2,roles:[.5,0,0,.5]});
 assert.deepEqual(r.boundary[1],{size:2,roles:[0,.5,.5,0]});
 assert.deepEqual(r.interior[0],{logLoad:Math.log1p(.5),roles:[0,.5,.5,0]});
 assert.deepEqual(r.interior[1],{logLoad:0,roles:[1,0,0,0]});
});

test('prediction ignores erased target outcomes and keeps distance ties symmetric',()=>{
 const r=summarizeInterior([0,0,1,1,2,2],[[2,3],[4,5]]);
 const fit=target=>predictInterior(r.boundary[0],[1,2].map(i=>({
    boundary:r.boundary[i],interior:target[i]
 })),{k:1});
 const a=fit(r.interior);
 const b=fit([{logLoad:1000,roles:[0,0,0,1]},...r.interior.slice(1)]);
 assert.deepEqual(a,b);
 assert.equal(a.boundary.logLoad,Math.log1p(.5));
 assert.equal(a.usedBoundary,false);
 assert.equal(predictInterior(r.boundary[0],[]).status,'insufficient');
 const changed=summarizeInterior([0,0,1,1,2,2],[[0,1],[2,3],[4,5]]);
 assert.deepEqual(changed.boundary,r.boundary);
 assert.notDeepEqual(changed.interior[0],r.interior[0]);
 assert.deepEqual(fit(changed.interior),a);
});

test('matching boundary roles can change predictions relative to size only',()=>{
 const q={size:3,roles:[0,1,0,0]};
 const a={boundary:q,interior:{logLoad:1,roles:[1,0,0,0]}};
 const b={boundary:{size:3,roles:[0,0,1,0]},interior:{logLoad:3,roles:[0,0,1,0]}};
 const r=predictInterior(q,[a,b],{k:1});
 assert.equal(r.size.logLoad,2);
 assert.equal(r.boundary.logLoad,1);
});
