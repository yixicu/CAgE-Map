import {network} from './graph.mjs';
import {scene} from './layout.mjs';
import {config,L,updatePrefs} from './preferences.mjs';
import {contextMenu} from './context.mjs';

// One active rendering surface, even with many open tabs. Leave work coordinates alone.
export function surfaces(root,actions){
    const work=network(root,actions),saved=new WeakMap();
    let host,space,menu,tab,surface,pending,restore,request=0;
    const api={
        show(data,prefs,names,tint,reset){
            const token=++request;
            const previous=tab;
            tab=prefs.tab;
            if(prefs.surface!=='universe'||!data.nodes.length){
                if(host){
                    space?.dispose();menu?.close();host.remove();root.hidden=false;
                    host=space=pending=restore=null;
                }
                work.show(data,prefs,names,tint,reset);
                const prior=saved.get(tab);
                if(prior){
                    if(prior.surface===prefs.surface)work.restore(prior.camera);
                    saved.delete(tab);
                }
                surface=prefs.surface;
                return;
            }
            if(!host){
                if(previous===tab&&root.querySelector('.board'))saved.set(tab,{surface,camera:work.checkpoint().camera});
                work.suspend();root.hidden=true;
                host=document.createElement('div');host.id='universe';
                host.textContent=L('Plotting star systems…','正在定位星域…');
                root.after(host);
                menu??=contextMenu({...actions,fit:api.fit});
            }
            if(previous!==tab)restore=null;
            const show=()=>{
                pending=null;
                space.show(data,{...prefs,allNodes:true},names,tint,reset);
                if(restore){space.restore(restore);restore=null;}
            };
            if(space&&space.mode===config.renderer)return show();
            pending=import('./universe.mjs').then(({universe})=>{
                if(token!==request)return;
                space?.dispose();
                space=universe(host,actions,menu,scene,config.renderer,L,config,updatePrefs);
                show();
            }).catch(error=>{
                if(token!==request)return;
                space?.dispose();space=pending=null;
                host.textContent=L('Could not open Universe · ','无法启用沉浸宇宙 · ')+error.message;
            });
        },
        ready:()=>host?!!space&&!pending:!!root.querySelector('.board'),
        checkpoint:()=>host?space.checkpoint():work.checkpoint(),
        restore(camera){
            if(host&&camera?.universe){
                if(!space||pending)restore=camera;
                else space.restore(camera);
            }else if(!host&&!camera?.universe)work.restore(camera);
        },
        fit:()=>host?space?.fit():work.fit()
    };
    for(const key of ['pan','undoMove','selectTool','zoom','reset','flows','visible','hint'])
        api[key]=(...args)=>host?space?.[key]?.(...args):work[key](...args);
    return api;
}
