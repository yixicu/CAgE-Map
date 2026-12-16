import * as nocturne from './nocturne.mjs';
import * as tides from './tides.mjs';
import * as aurora from './aurora.mjs';

export const title='A Shore of Distant Suns';

// Two bars of 6/8 per line, dotted quarter = 48. The first column is the
// bass and sustained strings. The others are felt keys, harp and solo viola.
// Entries give the eighth-note offset, pitch and (for viola) bow length.
const phrases=[
    // Departure. A rising fifth answered by a falling step.
    ['D2 F#3 A3 E4', '0:A4 3:E5 5:D5',              '7:D4 9:A3 11:F#4'],
    ['G2 D3 B3 F#4', '2:B4 5:A4',                   '0:D4 6:G3 8:D4 9:F#4'],
    ['B1 F#3 A3 D4', '0:F#4 3:A4 4:B4 7:D5',        '2:B3 6:F#4 10:A4'],
    ['A1 E3 B3 E4',  '0:C#5 4:B4 6:A4',             '1:A3 3:E4 8:B3 10:E4 11:C#4'],

    ['D2 A2 F#3 E4', '0:A4 3:E5 5:D5 8:F#5 10:E5', '2:D4 4:A3 6:F#4 9:A4'],
    ['F#2 C#3 A3 E4','1:C#5 4:A4',                  '0:F#3 3:C#4 6:A3 7:E4 9:A4', '6:C#4:5'],
    ['G2 D3 B3 F#4', '0:B4 2:D5 5:A4 9:F#4',        '1:B3 4:G4 8:D4',             '0:D4:5 6:B3:5'],
    ['E2 B2 G3 D4',  '0:E4 6:B4 9:A4 11:C#5',       '2:G3 3:B3 5:F#4 8:E4',      '0:G3:5 6:A3:5'],

    // Crossing. Weave the harp through the gaps in the upper line.
    ['B1 F#3 A3 D4', '0:D5 4:C#5 6:B4 10:A4',       '0:B3 2:F#4 3:A4 7:F#4 9:D4', '3:F#3:5 9:A3:3'],
    ['G2 D3 B3 F#4', '0:B4 5:D5 8:E5',              '1:D4 3:A4 6:D4 9:B3 11:A3',  '0:B3:6 7:D4:4'],
    ['F#2 A2 D3 A3', '0:F#5 3:A5 5:F#5 7:E5 9:D5', '0:F#3 2:A3 4:E4 6:A4 10:F#4','0:E4:5 6:D4:5'],
    ['A1 E3 B3 C#4', '0:E5 5:C#5',                  '1:A3 2:C#4 4:A4 7:E4 9:B3',  '0:C#4:6 7:B3:3 10:A3:2'],

    ['E2 B2 G3 D4',  '1:B4 3:E5 5:D5 9:G5',         '0:E3 2:B3 6:F#4 8:B4 11:G4', '0:G3:4 5:B3:6'],
    ['F#2 D3 A3 E4', '0:F#5 2:E5 4:D5 8:A4',        '0:A3 3:F#4 5:A4 9:E4 11:D4', '0:D4:8 9:C#4:3'],
    ['G2 D3 B3 F#4', '0:B4 3:D5 4:E5 6:A5 10:G5',   '1:D4 2:G4 5:B4 8:F#4 9:D4',  '0:B3:5 6:E4:5'],
    ['A2 E3 A3 D4',  '0:E5 5:D5 9:C#5',             '0:A3 3:B4 6:E4 8:A4',         '0:D4:5 6:B3:5'],

    // Distant suns. A new leading tone opens out into A major.
    // The viola takes the tune while the keys move up an octave.
    ['C#2 E3 A3 B3', '0:A5 7:E5',                   '2:E4 5:B4 9:C#5',            '0:A3:3 3:E4:2 5:D4:6'],
    ['E2 B2 G#3 D4', '3:B5 5:G#5',                  '0:B3 6:F#4 8:B4',            '0:C#4:5 6:B3:5'],
    ['F#2 C#3 A3 E4','1:A5 6:C#6 9:B5',             '0:A3 4:C#4 8:A4',            '0:A3:3 3:C#4:2 5:E4:6'],
    ['B1 F#3 A3 D4', '0:F#5',                       '3:A4 5:F#4 9:B3 11:D4',      '0:F#4:4 4:E4:2 6:D4:5'],

    ['G2 D3 A3 B3',  '0:D5 4:A5 6:G5',              '1:B3 3:D4 8:B4 9:F#4',       '0:B3:5 6:D4:5'],
    ['A2 D3 F#3 E4', '1:F#5 3:E5 5:D5 9:A4',        '0:A3 4:F#4 7:D4 11:A3',      '0:A3:4 5:F#3:6'],
    ['A#1 F3 A3 D4', '0:F5 4:E5 7:D5',              '2:D4 5:A4 10:F4',            '0:F3:5 6:A3:5'],
    ['A1 E3 B3 E4',  '0:C#5 5:B4',                  '1:A3 3:E4 8:C#4',            '0:E3:8'],

    // Homeward. The bass walks underneath the opening call.
    ['D2 A2 F#3 E4', '0:A4 3:E5 5:D5 9:F#5',        '1:D4 4:A3 7:F#4 10:A4'],
    ['C#2 E3 A3 B3', '0:E5 3:C#5 6:B4 10:A4',       '0:E4 2:A4 5:E4 8:B3',        '3:A3:8'],
    ['B1 F#3 A3 D4', '0:F#4 3:A4 4:B4 7:D5 10:E5',  '1:B3 6:F#4 9:C#5',           '0:B3:6 7:A3:4'],
    ['A2 D3 F#3 A3', '0:F#5 4:E5 6:D5',             '2:D4 5:A4 8:F#4 9:E4 11:D4', '0:D4:5 6:A3:5'],

    ['G2 D3 B3 F#4', '0:B4 3:D5 5:A4',              '1:B3 4:G4 8:D4 10:A3',       '0:G3:6 7:B3:4'],
    ['F#2 A2 D3 A3', '0:F#4 5:A4 7:E5 9:D5',        '0:E4 3:D4 8:A3',             '0:A3:5 6:F#3:5'],
    ['E2 B2 G3 D4',  '1:B4 4:A4 6:F#4',             '0:B3 5:G3 9:E4'],
    ['A1 E3 A3 D4',  '0:E4 5:D4',                   '2:B3 7:A3 10:E4']
];
const eighth=60/48/3, span=12*eighth;
export const duration=phrases.length*span;

// Phrase dynamics, independent of the listener's volume setting.
const dynamics=[
    .80,.76,.81,.78, .86,.83,.86,.91,
    .94,.97,1,.91, .96,.99,1,.84,
    .76,.74,.82,.80, .89,.92,.86,.69,
    .89,.90,.96,.98, .87,.81,.74,.68
];
function frequency(pitch){
    const step={C:0,D:2,E:4,F:5,G:7,A:9,B:11}[pitch[0]]+(pitch[1]==='#'?1:0);
    return 440*2**(+pitch.at(-1)-4+(step-9)/12);
}

const notes=[];
for(const [i,[chord,keys,harp,viola]] of phrases.entries()){
    const add=(part,pitch,beat,level,length=0)=>{
        const time=i*span+beat*eighth;
        notes.push({part,time,hz:frequency(pitch),level:level*dynamics[i],length:length*eighth});
    };
    const [root,...strings]=chord.split(' ');
    add('bass',root,0,.069,11);
    strings.forEach((pitch,n)=>add('strings',pitch,n*.09,.021,11.5));
    for(const [part,line] of [['keys',keys],['harp',harp],['viola',viola]]){
        if(!line)continue;
        for(const entry of line.split(' ')){
            const [beat,pitch,length]=entry.split(':');
            const accent=beat%6===0?1:beat%3===0?.91:.80;
            const level=part==='keys'?.093:part==='harp'?.039:.042;
            // Sit slightly behind the beat, especially on the light eighths.
            const delay=beat%3===0?0:.035+.021*Math.sin(i*7+beat*3);
            add(part,pitch,+beat+delay,accent*level,+length||0);
        }
    }
}
notes.sort((a,b)=>a.time-b.time);

// A short, diffuse stereo reflection. Dampen highs and sub-bass in the
// tail, then set its energy explicitly so the mix survives rate changes.
function impulse(ctx){
    const rate=ctx.sampleRate, frames=Math.round(2.6*rate);
    const buffer=ctx.createBuffer(2,frames,rate);
    const treble=1-Math.exp(-2*Math.PI*2800/rate), bass=1-Math.exp(-2*Math.PI*160/rate);
    const decay=Math.exp(-6/frames), first=Math.round(.037*rate);
    let seed=17351;
    for(let ch=0;ch<2;ch++){
        const data=buffer.getChannelData(ch);
        let low=0,slow=0,fade=1,energy=0;
        for(let i=first;i<frames;i++){
            seed=(Math.imul(1664525,seed)+1013904223)>>>0;
            low+=treble*(seed/2147483648-1-low);
            slow+=bass*(low-slow);
            data[i]=(low-slow)*fade*Math.min(1,(i-first)/(.06*rate));
            energy+=data[i]**2;
            fade*=decay;
        }
        const scale=.145/Math.sqrt(energy);
        for(let i=first;i<frames;i++)data[i]*=scale;
    }
    return buffer;
}

const banks=new WeakMap(), halls=new WeakMap();
function instruments(ctx){
    if(!banks.has(ctx)){
        const wave=(...partials)=>ctx.createPeriodicWave(
            new Float32Array(partials.length+1),new Float32Array([0,...partials]),
            {disableNormalization:true}
        );
        banks.set(ctx,{
            impulse:impulse(ctx),
            bass:wave(.92,.34,.17,.05,.031),
            strings:wave(.87,.30,.21,.09,.062,.034,.028,.012,.009),
            felt:wave(.88,.29,.098,.045,.026,.008),
            harp:wave(.87,.21,.16,.024,.05,.009,.015),
            flute:wave(.94,.16,.063,.018,.012),
            nylon:wave(.86,.38,.11,.16,.052,.046,.024,.02),
            cello:wave(.77,.4,.29,.14,.12,.083,.06,.03,.033,.014),
            tine:wave(.96,.064,.17,.023,.038),
            pure:wave(1),
            viola:wave(.79,.34,.28,.16,.068,.08,.039,.047,.026,.012)
        });
    }
    return banks.get(ctx);
}

function play(ctx,output,at,{part,hz,level,length}){
    const bank=instruments(ctx);
    if(!halls.has(output)){
        const hall=ctx.createConvolver();
        hall.normalize=false;
        hall.buffer=bank.impulse;
        hall.connect(output);
        halls.set(output,hall);
    }
    function tone(wave,ratio,amount,pan,attack,tail,bend=0){
        const source=ctx.createOscillator(), env=ctx.createGain(), position=ctx.createStereoPanner();
        source.setPeriodicWave(wave);
        source.frequency.value=hz*ratio;
        source.detune.setValueAtTime(bend,at);
        source.detune.linearRampToValueAtTime(-bend*.3,at+attack+length);
        const peak=amount*level, end=at+length+tail;
        const gain=env.gain;
        gain.setValueAtTime(0,at);
        gain.linearRampToValueAtTime(peak,at+attack);
        if(length){
            gain.linearRampToValueAtTime(peak*.79,at+length);
            gain.linearRampToValueAtTime(peak*.17,at+length+tail*.63);
        }else{
            gain.exponentialRampToValueAtTime(peak*.52,at+tail*.13);
            gain.exponentialRampToValueAtTime(peak*.004,at+tail*.95);
        }
        gain.linearRampToValueAtTime(0,end);
        position.pan.value=pan;
        source.connect(env).connect(position);
        position.connect(output);
        position.connect(halls.get(output));
        source.start(at);
        source.stop(end);
    }
    switch(part){
        case 'bass':
            tone(bank.bass,1,1,0,.41,1.38,-2);
            break;
        case 'strings':
            tone(bank.strings,.9987,1,-.74,1.23,1.59,3);
            tone(bank.strings,1.0018,.91,.71,1.52,1.81,-4);
            break;
        case 'viola':
            tone(bank.viola,1,1,-.26,.31,.87,-7);
            break;
        case 'keys':{
            // A second string and a much shorter, bright hammer transient.
            const strength=Math.min(1,(520/hz)**.54);
            tone(bank.felt,1,strength,.10,.016,3.91);
            tone(bank.felt,1.0013,.29*strength,-.38,.036,3.23);
            tone(bank.harp,2.003,.17*strength,.27,.009,.65,4);
            break;
        }
        case 'celesta':
            tone(bank.pure,1,.91,.31,.013,3.5);
            tone(bank.pure,2.006,.32,-.18,.009,1.72);
            tone(bank.pure,5.39,.095,.34,.006,.46);
            break;
        case 'flute':
            tone(bank.flute,1,1,-.19,.19,.45,-6);
            break;
        case 'guitar':
            tone(bank.nylon,1,1,.24,.012,2.92);
            tone(bank.harp,2,.18,-.16,.007,.42,5);
            break;
        case 'cello':
            tone(bank.cello,1,1.12,-.32,.22,.83,-5);
            break;
        case 'rhodes':
            tone(bank.tine,1,1,.15,.025,4.2);
            tone(bank.pure,1.002,.29,-.45,.04,3.8);
            tone(bank.pure,4.008,.14,.24,.01,.72);
            break;
        case 'pad':
            tone(bank.flute,.998,1,-.72,.97,2.36,3);
            tone(bank.flute,1.002,1,.72,1.03,2.41,-3);
            break;
        case 'harp':
            tone(bank.harp,1,1,.49,.023,2.63);
            tone(bank.felt,3.002,.12,-.57,.015,1.07);
            break;
    }
}

// Only schedule new attacks. Their releases and the room ring freely
// across the seam. All time bounds are in seconds since the first downbeat.
export const tracks=[{title,duration,notes},nocturne,tides,aurora];

export function perform(ctx,output,start,from,to,track=tracks[0]){
    const {duration,notes}=track;
    for(let cycle=Math.floor(from/duration);cycle*duration<to;cycle++){
        const offset=cycle*duration;
        for(const note of notes){
            const position=offset+note.time;
            if(position>=to)break;
            if(position>=from)play(ctx,output,start+position,note);
        }
    }
}
