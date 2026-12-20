import {parentPort,workerData} from 'node:worker_threads';
import {join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {existsSync} from 'node:fs';
import {installed} from './runtime.mjs';

// Trilium binds its database and entity cache once per JS environment.
const {dir,tr,sample,create}=workerData;
const database=join(dir,'document.db');
const fresh=!existsSync(database);
if (fresh&&!create) throw Error('Map database missing');
if (!installed) await import(pathToFileURL(join(tr,'node_modules/tsx/dist/loader.mjs')).href);
const {openLibrary}=await import(installed?'../Engine/library.mjs':'./library.mjs');
const dispatch=await openLibrary(sample,fresh);
parentPort.on('message',({seq,web,name,args})=>{
    // Serialize here. Some internal navigation results have non-cloneable methods.
    try {
        const result=dispatch(web,name,args);
        parentPort.postMessage({seq,result:web&&name==='figure'?result:{json:JSON.stringify(result)}});
    }
    catch (e) {parentPort.postMessage({seq,error:e.message||'Invalid request',field:e.field,expected:e.expected});}
});
parentPort.postMessage({ready:true});
