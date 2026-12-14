import assert from 'node:assert/strict';
import {spawn,execFileSync} from 'node:child_process';
import {once} from 'node:events';
import {readFileSync,existsSync,rmSync} from 'node:fs';
import {randomUUID} from 'node:crypto';
import {resolve,join} from 'node:path';
import {setTimeout as sleep} from 'node:timers/promises';
const root=resolve(import.meta.dirname,'..'), entry=join(root,'Main program/Web/kg.mjs');
const lib='test-sample-lens-'+randomUUID(), folder=join(root,'Test Scripts',lib);
const env={...process.env,CARNOT_LIBRARY:lib,CARNOT_PORT:'0',CAGE_MAP_ID:'default',CAGE_DESKTOP:'0'};
const opts={env,cwd:root,encoding:'utf8',timeout:15000};
const worker=spawn(process.execPath,[entry,'serve'],{...opts});
let log='';
for(const s of [worker.stdout,worker.stderr])s.on('data',x=>{log=(log+x).slice(-8000);});
const closed=once(worker,'exit');
try {
    const cfg=join(folder,'agent.json');
    for(let i=0;i<300&&!existsSync(cfg)&&worker.exitCode===null;i++)await sleep(100);
    assert(existsSync(cfg),'service not ready: '+log);
    const {url}=JSON.parse(readFileSync(cfg,'utf8'));
    const call=(name,payload={})=>JSON.parse(execFileSync(process.execPath,[entry,name,JSON.stringify(payload)],opts));
    const args={id:'fourier',leftLens:'whole',rightLens:'foundations',includeWeak:true,limit:4};
    const workspace=call('workspace');
    assert.equal(workspace.id,'default');
    assert.equal(workspace.matched,true);
    const before=call('pending');
    const neighbors=call('neighbors',{id:'fourier'});
    const cli=call('compareHypotheses',args);
    const requests=[{jsonrpc:'2.0',id:1,method:'tools/call',params:{name:'compareHypotheses',arguments:args}}];
    const msgs=execFileSync(process.execPath,[entry,'mcp'],{...opts,input:requests.map(x=>JSON.stringify(x)).join('\n')+'\n'}).trim().split('\n').map(x=>JSON.parse(x));
    assert.equal(msgs[0].result.isError,undefined);
    const mcp=JSON.parse(msgs[0].result.content[0].text);
    assert.deepEqual(cli,mcp);
    for(const [label,lens] of [['left',args.leftLens],['right',args.rightLens]]){
        const base=call('hypotheses',{id:args.id,lens,includeWeak:true,limit:4,round:0,destinationRound:0});
        assert.deepEqual(cli[label],base);
    }
    assert.deepEqual(before,call('pending'));
    assert.deepEqual(neighbors,call('neighbors',{id:'fourier'}));
    assert((await fetch(url+'/health')).ok);
    console.log(JSON.stringify({library:lib,cli:true,mcp:true,baselineMatches:true,proposalsUnchanged:true,results:[cli.left.items.length,cli.right.items.length]}));
} finally {
    if(worker.exitCode===null)worker.kill('SIGTERM');
    await closed;
    rmSync(folder,{recursive:true,force:true});
}
