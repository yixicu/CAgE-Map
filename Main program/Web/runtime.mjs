import { resolve,join } from 'node:path';
import { readFileSync } from 'node:fs';

export const installed=false;
export const root=resolve(import.meta.dirname,'../..');
export const library=process.env.CARNOT_LIBRARY||'review';
if (!/^(?:review|personal|test-[a-z0-9-]+)$/.test(library)) throw Error('Invalid CARNOT_LIBRARY');
export const test=library.startsWith('test-');
export const dir=join(root,test?'Test Scripts':'Libraries',library);
export const config=name=>JSON.parse(readFileSync(join(dir,name+'.json'),'utf8'));
export const port=test?Number(process.env.CARNOT_PORT||0):library==='review'?42731:42732;
export const modules=join(root,'Main program/Trilium/node_modules');
