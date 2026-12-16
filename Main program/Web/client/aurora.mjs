export const title='When the Sky Turns Jade';

// One bar of 4/4 per line. Seconds, expression, bass and pad, Rhodes,
// bowed melody, celesta. 3Eb4/2 starts on eighth 3 and lasts two eighths.
const bars=[
    // A falling third, a step back up, then a leap across the bar line.
    [4.2,.84,'Ab2 Eb3 C4',     '0G4 3Eb4 6F4'],
    [4.1,.81,'G2 Eb3 Bb3 F4',  '0Bb4 4D5 6C5'],
    [4.0,.83,'F2 C3 Ab3 Eb4',  '1Ab4 3C5 6G4',            '',                     '7Eb5'],
    [4.3,.75,'Eb2 G3 Bb3',     '2D4 3G4'],
    [4.1,.85,'Db2 Ab3 C4 F4',  '0G5 3Eb5 6F5'],
    [4.0,.82,'C2 Ab3 Eb4',     '0Bb4 1C5 5G4',            '',                     '4Eb5'],
    [4.0,.81,'Bb1 F3 Ab3 C4',  '0F4 2Eb5 5D5 7C5'],
    [4.3,.78,'Eb2 G3 D4',      '0Bb4 3F4',                '6Bb3/1 7C4/1'],

    // The viola catches the figure. Let the piano answer between bows.
    [4.0,.89,'Ab2 Eb3 C4',     '1C5 5Bb4',                '0G4/3 3Eb4/2 6F4/2'],
    [3.9,.90,'G2 Eb3 Bb3 F4',  '2G4 7F5',                 '0Bb4/4 4D5/2 6C5/2'],
    [3.9,.87,'F2 C3 Eb4',      '0C5 3Eb5 7C5',            '0Ab4/4 5G4/3'],
    [4.1,.81,'C2 Eb3 G3 Bb3',  '2G4 5D5 6G5',             '0D4/3 4C4/2'],
    [4.0,.86,'Db2 Ab3 C4',     '0F4 1Ab4 5C5',            '2Eb4/2 4F4/2 6G4/2'],
    [3.9,.91,'Ab2 Eb3 C4',     '1G5 6Eb5',                '0Ab4/3 4C5/4',         '3Bb5'],
    [4.0,.90,'Bb1 F3 Ab3 C4',  '2D5 5Bb4',                '0Bb4/3 3G4/2 6F4/2'],
    [4.3,.79,'C2 G3 Bb3',      '1G4 4D5 6G5',             '0Eb4/5'],

    // A quieter arch in D flat. A descending bass leads back through E major.
    [4.2,.77,'Db2 Ab3 C4 F4',  '0Eb5 4Ab4',               '',                     '3F5 6Ab5'],
    [4.0,.75,'Gb2 Bb3 Db4 F4', '2Bb4 6F5',                '',                     '0Eb5'],
    [4.0,.81,'Bb1 F3 Ab3 Db4', '0Eb5 3Db5 5C5',           '',                     '7Ab5'],
    [4.2,.76,'Ab2 Eb3 Gb3 Bb3','0Eb4 1C5 5Bb4'],
    [4.0,.83,'Gb2 Db3 Bb3',    '1Ab4 4Bb4 7F5',           '0F4/3 3Db4/2 6Eb4/2'],
    [3.8,.86,'F2 C3 Ab3 Eb4',  '0C5 3G5 6Eb5',            '0Ab4/4 5G4/3'],
    [3.9,.88,'E2 Ab3 B3',      '1B4 4Gb5 6Eb5',           '0Gb4/4 5Eb4/3'],
    [4.1,.82,'Eb2 Ab3 Db4',    '0Bb4 3F5',                '0F4/4 5Bb3/2'],

    // Open out into A flat. The high point comes early in the phrase.
    [3.8,.92,'Ab2 Eb3 G3',     '0Bb4 3Eb5 6C5',           '0C4/2 2Eb4/2 4G4/4',   '5Bb5'],
    [3.7,.95,'G2 Eb3 Bb3 F4',  '1G4 3Bb4 6F5',            '0Bb4/3 3D5/2 5C5/3'],
    [3.8,1,  'F2 C3 Ab3 Eb4',  '0G4 1C5 5Ab4',            '0F5/3 3Eb5/2 6C5/2',   '4G5 7C6'],
    [3.9,.90,'Eb2 G3 Bb3',     '2G5 4Eb5 7D5',            '0G4/4 5Eb4/2'],
    [3.8,.94,'Db2 Ab3 C4',     '0Ab4 3Eb5 6G5',           '0F4/3 3Ab4/2 5C5/3'],
    [3.8,.96,'C2 Ab3 Eb4',     '1C5 4Eb5',                '0Bb4/3 3G4/2 5Ab4/3',  '0G5 6C6'],
    [3.9,.89,'Bb1 F3 Ab3 Db4', '0C5 2Ab4 5Db5 7C5',       '0F4/4 4Eb4/3'],
    [4.2,.84,'Eb2 Bb3 Db4 F4', '1Bb4 5Eb5',               '0Ab4/3 3G4/3'],

    // Return. The last two bars share a single breath of the pad.
    [4.1,.84,'Ab2 Eb3 C4',     '0G4 3Eb4 6F4',            '',                     '4C5'],
    [4.0,.82,'G2 D3 Bb3 F4',   '0Bb4 4C5 7D5'],
    [4.0,.83,'C2 G3 Bb3',      '1G4 6Bb4',                '0Eb4/4 5D4/2'],
    [4.1,.77,'Bb1 F3 G3 D4',   '0F5 3D5 6G4',             '0Bb3/5'],
    [4.1,.81,'F2 Ab3 Eb4',     '0G4 3C5 6Ab4',            '1C4/4 6Eb4/2'],
    [4.2,.79,'Bb1 F3 Ab3 C4',  '1Bb4 5F5',                '0F4/2 2Eb4/2 4D4/3'],
    [4.3,.76,'Eb2 Bb3 C4',     '0G4 3F4 5Eb4',            '0G3/5',                '6Bb5'],
    [4.6,.71,'- Bb3 C4',       '0Bb4 2Eb5']
];

export const notes=[];
let start=0;
for(const [i,[seconds,expression,harmony,piano,bow,bells]] of bars.entries()){
    const eighth=seconds/8;
    function play(part,pitch,offset,peak,length=0){
        const step={C:0,D:2,E:4,F:5,G:7,A:9,B:11}[pitch[0]]-(pitch[1]==='b'?1:0);
        const hz=440*2**(+pitch.at(-1)-4+(step-9)/12);
        notes.push({time:start+offset,part,hz,level:peak*expression,length});
    }
    const [bass,...pad]=harmony.split(' ');
    if(bass!=='-')play('bass',bass,0,.058,seconds-.83);
    // Tie common tones so that inner voices don't pulse at each downbeat.
    for(const [n,pitch] of pad.entries()){
        if(bars[i-1]?.[2].split(' ').includes(pitch))continue;
        let end=i+1, hold=seconds;
        while(bars[end]?.[2].split(' ').includes(pitch))hold+=bars[end++][0];
        play('pad',pitch,.11*n,.020,hold-1.1-.11*n);
    }
    for(const [part,line,peak] of [['rhodes',piano,.084],['viola',bow,.046],['celesta',bells,.051]]){
        if(!line)continue;
        for(const note of line.split(' ')){
            const [key,beats]=note.split('/');
            const count=+key[0], weak=count%2;
            const offset=count*eighth+weak*.039+(part==='viola'?.018:0);
            const length=beats?beats*eighth-.14:0;
            play(part,key.slice(1),offset,peak*(weak?.88:1),length);
        }
    }
    start+=seconds;
}
export const duration=Math.round(start*10)/10;
notes.sort((a,b)=>a.time-b.time);
