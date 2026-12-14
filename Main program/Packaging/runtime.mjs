// Installed Windows build. Keep all writable data outside the replaceable App folder.
import {resolve,join} from 'node:path';
import {readFileSync} from 'node:fs';
export const root=resolve(import.meta.dirname,'../..');
export const installed=true,library='personal',port=42733;
export const dir=join(root,'Libraries',library);
export const modules=join(import.meta.dirname,'vendor');
export const config=name=>JSON.parse(readFileSync(join(dir,name+'.json'),'utf8'));
