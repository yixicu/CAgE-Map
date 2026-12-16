import assert from 'node:assert/strict';
import test from 'node:test';
import { scoreRoleAnalogies } from '../Main program/Web/experiments/region-role-analogy.mjs';

test('alternating roles support a missing pair without a directed path',()=>{
  const cells=[{from:0,to:1,count:2},{from:2,to:1,count:3},{from:2,to:3,count:4}];
  const r=scoreRoleAnalogies(4,cells);
  assert.deepEqual([...r.scores],[[3,{weighted:24,binary:1}]]);
  assert.equal(r.limited,false);
  assert.equal(scoreRoleAnalogies(4,cells,{maxVisits:1}).scores.size,0);
  assert.equal(scoreRoleAnalogies(4,cells,{maxVisits:1}).limited,true);
});

test('sparse score equals dense M M-transpose M, only on absent ordered pairs',()=>{
  for(let seed=1;seed<=16;seed++) {
    let x=seed;
    const n=6,m=Array.from({length:n},(_,a)=>Array.from({length:n},(_,b)=>{
      x=(Math.imul(x,1664525)+1013904223)>>>0;
      return a===b?0:(x>>>28)%5;
    }));
    const cells=m.flatMap((row,from)=>row.flatMap((count,to)=>count?[{from,to,count}]:[]));
    const r=scoreRoleAnalogies(n,cells);
    assert.equal(r.limited,false);
    for(let a=0;a<n;a++) for(let b=0;b<n;b++) {
      let weighted=0,binary=0;
      if(a!==b&&!m[a][b]) for(let u=0;u<n;u++) for(let v=0;v<n;v++){
        const p=m[a][v]*m[u][v]*m[u][b];
        weighted+=p;
        binary+=Number(p>0);
      }
      assert.deepEqual(r.scores.get(a*n+b),weighted?{weighted,binary}:undefined);
    }
  }
});
