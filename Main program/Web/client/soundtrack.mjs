import {icon} from './icons.mjs';

let lastTitle;
// A shuffled deck lasts one session. Avoid a repeat even when re-entering.
function playlist(tracks){
    let deck=[];
    return ()=>{
        if(!deck.length){
            deck=tracks.slice();
            for(let i=deck.length-1;i>0;i--){
                const j=Math.floor(Math.random()*(i+1));
                [deck[i],deck[j]]=[deck[j],deck[i]];
            }
            if(deck.at(-1).title===lastTitle)deck.unshift(deck.pop());
        }
        return deck.pop();
    };
}

export function soundtrack(host,signal,L,save){
    const player=document.createElement('div');
    player.className='soundtrack';
    const play=L('Play music','播放音乐'),pause=L('Pause music','暂停音乐');
    const label=L('Music volume','音乐音量'),skip=L('Next track','下一曲');
    player.innerHTML='<button type="button" aria-label="'+play+'"></button>'+
        '<div class="sound-level"><span aria-live="polite">'+label+'</span>'+
        '<button type="button" title="'+skip+'" aria-label="'+skip+'" disabled>'+icon('nextMusic',16)+'</button>'+
        '<input type="range" min="0" max="100" aria-label="'+label+'"></div>';
    host.append(player);
    const [toggle,next]=player.querySelectorAll('button');
    const level=player.querySelector('input'),caption=player.querySelector('span');
    let ctx,out,score,draw,track,queued,start,until=0,timer,hold,auto,wanted=false,visible=false;
    function paint(){
        const playing=wanted&&visible&&level.valueAsNumber>0&&ctx?.state==='running';
        toggle.innerHTML=icon(playing?'pauseMusic':'music',17);
        toggle.title=playing?pause:play;
        toggle.setAttribute('aria-label',toggle.title);
        toggle.setAttribute('aria-pressed',String(!!playing));
        next.disabled=!track;
    }
    function fade(value){
        if(!out)return;
        const t=ctx.currentTime;
        out.gain.cancelScheduledValues(t);
        out.gain.setTargetAtTime(2.6*value,t,.035);
    }
    function announce(song){
        track=song;
        caption.textContent=lastTitle=song.title;
        paint();
    }
    // The clock freezes on suspend. Schedule across a boundary without changing
    // the displayed title early, or replaying missed attacks after a long stall.
    function tick(){
        const t=ctx.currentTime;
        start??=t+.08;
        if(t>=start+track.duration){
            start+=track.duration;
            announce(queued||draw());
            queued=null;
        }
        const from=Math.max(start,until,t)-start,to=t+1.25-start;
        score.perform(ctx,out,start,from,Math.min(to,track.duration),track);
        if(to>track.duration){
            queued??=draw();
            score.perform(ctx,out,start+track.duration,Math.max(0,from-track.duration),to-track.duration,queued);
        }
        until=t+1.25;
    }
    function channel(){
        if(out){
            const old=out;
            fade(0);
            setTimeout(()=>old.disconnect(),170);
        }
        out=ctx.createGain();out.gain.value=0;out.connect(ctx.destination);
        start=null;until=0;
    }
    function release(){
        clearInterval(timer);timer=null;clearTimeout(hold);
        if(!ctx)return;
        const old=ctx;
        old.onstatechange=null;
        fade(0);ctx=out=null;
        if(old.state==='suspended')old.close();
        else setTimeout(()=>old.close(),170);
    }
    function failed(){
        if(signal.aborted)return;
        release();wanted=false;paint();
        caption.textContent=L('Music unavailable · retry','音乐暂不可用 · 重试');
        toggle.title=caption.textContent;
    }
    function pump(){
        clearInterval(timer);
        paint();
        if(!visible||!wanted||!level.valueAsNumber||ctx?.state!=='running'||!score)return;
        if(!track)announce(draw());
        fade(level.valueAsNumber/100);
        tick();timer=setInterval(tick,360);
    }
    async function sync(){
        clearInterval(timer);timer=null;clearTimeout(hold);
        if(!wanted||!visible||!level.valueAsNumber){
            if(!ctx)return;
            fade(0);
            const old=ctx;
            const suspend=()=>{if(old===ctx)old.suspend().catch(failed);};
            if(!visible)suspend();else hold=setTimeout(suspend,175);
            paint();return;
        }
        try{
            if(!ctx){
                ctx=new AudioContext({latencyHint:'playback'});
                ctx.onstatechange=pump;
                channel();
            }
            const current=ctx;
            // A browser may wait for a gesture. Leave Play available meanwhile.
            const [,source]=await Promise.all([ctx.resume(),score||import('./score.mjs')]);
            if(current!==ctx)return;
            score=source;draw??=playlist(score.tracks);
            pump();
        }catch{failed();}
    }
    toggle.onclick=()=>{
        wanted=!(wanted&&ctx?.state==='running');
        if(wanted&&!level.valueAsNumber){level.value=30;level.onchange();}
        sync();
    };
    next.onclick=()=>{
        channel();announce(queued||draw());queued=null;
        wanted=true;sync();
    };
    level.oninput=()=>{
        if(wanted&&visible&&level.valueAsNumber&&ctx?.state==='running'){
            clearTimeout(hold);
            if(timer)fade(level.valueAsNumber/100);else pump();
        }else sync();
    };
    level.onchange=()=>save({musicVolume:level.valueAsNumber});
    signal.addEventListener('abort',release,{once:true});
    paint();
    return (active,volume,autoplay)=>{
        if(autoplay!=null&&autoplay!==auto)wanted=auto=autoplay;
        if(volume!=null)level.value=volume;
        const changed=visible!==active;
        visible=active;
        if(changed||volume!=null)sync();
    };
}
