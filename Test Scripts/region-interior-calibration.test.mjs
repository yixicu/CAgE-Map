import assert from 'node:assert/strict';
import test from 'node:test';
import { calibrateInterior, toSimplex } from '../Main program/Web/experiments/region-interior-calibration.mjs';
const ex=(size,logLoad,roles)=>({boundary:{size,roles:[0,1,0,0]},interior:{logLoad,roles}});

test('source calibration corrects an offset without seeing the queried interior',()=>{
 const external=[ex(2,1,[0,1,0,0]),ex(8,3,[0,1,0,0])];
 const cal=[ex(2,2,[0,.7,.3,0])];
 const p=calibrateInterior(external,cal,{k:1});
 const result=p({size:8,roles:[0,1,0,0]});
 assert.equal(result.raw.logLoad,3);
 assert.equal(result.corrected.logLoad,4);
 assert.deepEqual(result.corrected.roles,[0,.7,.3,0]);
 assert.equal(result.local.logLoad,2);
});

test('corrected roles stay on simplex; empty calibration leaves source forecast unchanged',()=>{
 assert.deepEqual(toSimplex([-.25,1.25,0,0]),[0,1,0,0]);
 assert.ok(toSimplex([.2,.8,.2,-.2]).every((x,i)=>Math.abs(x-[2/15,11/15,2/15,0][i])<1e-12));
 const p=calibrateInterior([ex(2,1,[1,0,0,0])],[]);
 const r=p({size:2,roles:[1,0,0,0]});
 assert.deepEqual(r.corrected,r.raw);
 assert.equal(r.local,null);
});
