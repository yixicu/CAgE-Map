import test from 'node:test';
import assert from 'node:assert/strict';
import { shortlistAudit } from './bridge-shortlist-audit.mjs';
test('nonmatching rows do not improve recall and both roles require correct witnessed pairs',()=>{
 const truth=new Map([[1,true],[2,false],[5,true]]);
 const rows=[{a:0,b:2},{a:1,b:0},{a:0,b:1},{a:1,b:2}];
 const x=shortlistAudit(rows,3,truth,[2,4]);
 assert.equal(x[2].recall,1/3);
 assert.equal(x[2].precision,1/2);
 assert.equal(x[2].supportedRecall,0);
 assert.equal(x[2].hasBothRoleSets,false);
 assert.equal(x[4].supportedRecall,2/3);
 assert.equal(x[4].hasBothRoleSets,true);
});
test('an empty shortlist is abstention, not successful recovery',()=>{
 assert.deepEqual(shortlistAudit([],2,new Map([[1,true]]),[10])[10],
   {recall:0,precision:0,supportedRecall:0,hasBothRoleSets:false,returned:0});
});
