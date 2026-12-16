import test from 'node:test';
import assert from 'node:assert/strict';
import { parseCards, scoreVisible } from './benchmark-pdeatlas-regional.mjs';

test('uses only authored card attributes and scoped inline dependencies',()=>{
 const src=`:::definition "p" (parent := "basics")
text
:::
:::theorem "q" (uses := "p")
outside formula
:::
:::proof "q"
{uses "p, unresolved"}[]
:::
{uses "not-a-dependency"}[]`;
 const g=parseCards([['Blueprint/Chapters/Sobolev/Core.lean',src]]);
 assert.equal(g.nodes.length,2);
 assert.equal(g.unresolved,1);
 assert.deepEqual(g.edges,[{from:0,to:1,flags:3}]);
 assert.equal(g.nodes[0].fine,'basics');
});

test('max over fine endpoint groups is not the coarse sum; disconnected routes stay zero',()=>{
 const groups=['A','A','M','M','B','C'];
 const fine=['a1','a2','m1','m2','b','c'];
 const edges=[[0,2],[1,2],[2,4],[1,3],[3,5]];
 const a=scoreVisible(groups,fine,edges);
 assert.equal(a.get('A:B').exact,2);
 assert.equal(a.get('A:B').localized,1);
 assert.equal(a.get('A:B').three,0);
 const b=scoreVisible(groups,fine,[[0,2],[3,4]]);
 assert.equal(b.get('A:B').aggregate,1);
 assert.equal(b.get('A:B').exact,0);
 const c=scoreVisible(groups,fine,[[0,2],[2,3],[3,4]]);
 assert.equal(c.get('A:B').exact,0);
 assert.equal(c.get('A:B').three,1);
});
