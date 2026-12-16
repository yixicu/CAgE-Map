export const title='Letters from the Turning Earth';

// One 4/4 bar per row, with its own duration in seconds and dynamic.
// Guitar slots are eighths (. rests, + rolls a chord). Cello entries
// give the starting eighth, pitch and bow length in eighths.
const bars=[
    // Two falling fourths, A–E and F#–C#. Leave the first line to the guitar.
    [3.94,.94,'A2 E3 A4 E4 . F#4 . C#4'],
    [3.82,.91,'G#2 B2 B3 E3 . D4 C#4 B3'],
    [3.80,.95,'F#2+A3 C#3 . E4 C#4 A3 . E4', '0:F#3:5 5:E3:3'],
    [4.04,.90,'E2 G#3 B3 . E4 . G#4 B4',     '0:C#3:6'],
    [3.84,.98,'D3+A4 . C#4 F#4 . E4 A3',     '0:A3:2 2:E3:2 4:F#3:3 7:C#3:3'],
    [3.76,.94,'A2 E3 . E4 . B3 C#4 A3',       '2:B2:2 4:A2:3'],
    [3.86,.95,'B2 F#3 A3 . D4 C#4 . B3',      '1:D3:4 5:F#3:3'],
    [4.14,.87,'E2 B2 . A3 . G#3 . E4',        '0:E3:4 4:B2:2'],

    // Lengthen the answer under the open strings. D major shades into D minor.
    [3.80,.98,'A2+E4 . C#4 B3 . A3 E4',       '0:A3:3 3:E3:2 5:F#3:2 7:C#3:4'],
    [3.74,.96,'G#2 E3 B3 . C#4 . G#3 B3',     '3:B2:3 6:G#2:2'],
    [3.68,.99,'F#2 C#3 E3+A3 . B3 E4 C#4',    '0:A2:3 3:C#3:2 5:E3:3'],
    [3.82,1,  'E2 A2 C#4 . E4 G4 . A4',       '0:G3:4 4:A3:3'],
    [3.76,1.04,'D3 A3 D5 A4 . B4 . F#4',      '0:F#3:3 3:E3:2 5:D3:3'],
    [4.02,.97,'D3 A3 F4 . E4 B3 D4',          '0:B2:4 4:F3:3'],
    [3.92,.94,'E2 A2 C#4 A3 . E4 B3',         '0:E3:4 4:C#3:2 6:A2:2'],
    [4.24,.88,'E2 B2 D4 . B3 G#3',            '0:G#2:3 3:B2:2 5:E3:3'],

    // The tune turns to A minor. The cello anticipates its new shape in C.
    [3.98,.90,'A2 E3 A4 E4 . G4 . C4'],
    [3.84,.94,'B2 G3 . D4 E4 . D4 B3',        '0:G3:2 2:D3:2 4:E3:2 6:B2:2'],
    [3.70,.99,'C3 G3 C5 G4 . A4 . E4',        '0:E3:5 5:G3:2'],
    [3.78,.93,'B2 E3 G3 D4 B3 . E4',          '0:E3:3 3:D3:2 5:B2:3'],
    [3.70,.96,'F2 C3 E4 . A3 C4',             '0:A2:3 3:C3:3 6:F3:2'],
    [3.66,1,  'E2 C3 G3 E4 . D4 E4',          '0:G3:4 4:A3:2 6:B3:2'],
    [3.74,1.04,'D3 A3 . F4 . E4 D4',          '0:C4:3 3:G3:2 5:A3:3'],
    [4.02,.96,'G2 D3 G3 . C4 . B3',           '0:F3:5 5:D3:3'],

    // Let the bow carry the high line. The bass walks down to the dominant.
    [3.72,1.04,'C3 E3 . G4 . E4 B3',          '0:C4:2 2:G3:2 4:A3:3 7:E3:3'],
    [3.60,.99,'B2 E3 G3 . B3 E4 D4',          '2:D3:3 5:G3:3'],
    [3.66,1.06,'A2 E3 . C4 E4 . G4',          '0:C4:4 4:B3:2 6:A3:2'],
    [3.80,1,  'G2 C3 E3 . Bb3 E4 . G4',       '0:G3:3 3:E3:2 5:C3:3'],
    [3.76,.99,'F2 C3 E4 A4 . G4 . C4',        '0:C3:4 4:A2:4'],
    [3.84,.96,'D3 A3 . D4 . E4 F4',           '0:F3:4 4:D3:3'],
    [3.96,.95,'B2 F#3 A3 D4 . B3 . D4',       '0:A3:3 3:F#3:2 5:D3:3'],
    [4.30,.88,'E2 B2 E3 . G#3 B3',            '0:B2:3 3:G#2:3'],

    // Return in A. The last two statements overlap, one octave apart.
    [3.96,.94,'A2+C#4 E3 A4 E4 . F#4 . C#4'],
    [3.82,.91,'G#2 E3 B3 C#4 . E4 . G#4',     '0:B2:4 4:C#3:4'],
    [3.74,.96,'F#2+C#4 A3 . E4 C#4 . B3 A3',  '0:A3:2 2:E3:2 4:F#3:3 7:C#3:3'],
    [3.80,.94,'E2 B2 E3 . E4 . B4',           '2:B2:3 5:G#2:3'],
    [3.86,.98,'D3 A3 A4 E4 . F#4 . C#4',      '0:A3:3 3:E3:2 5:F#3:3'],
    [4.02,.92,'A2 E3 . C#4 B3 A3 . E4',       '0:C#3:5 5:E3:3'],
    [4.22,.90,'B2 F#3 D4 . E2 B2 . G#3',      '0:D3:4 4:B2:4'],
    [4.56,.87,'A2+E3 A3 C#4 . E4',            '0:A2:5']
];

export const notes=[];
let elapsed=0;
for(const [span,dynamic,guitar,cello] of bars){
    const eighth=span/8;
    function add(part,pitch,slot,strength,length=0,delay=0){
        const key={C:0,'C#':1,D:2,E:4,F:5,'F#':6,G:7,'G#':8,A:9,Bb:10,B:11}[pitch.slice(0,-1)];
        const hz=440*2**(+pitch.at(-1)-4+(key-9)/12);
        const time=elapsed+slot*eighth+delay;
        notes.push({time,part,hz,level:strength*dynamic,length});
    }
    for(const [slot,chord] of guitar.split(' ').entries()){
        if(chord==='.')continue;
        for(const [string,pitch] of chord.split('+').entries()){
            const strength=+pitch.at(-1)>=4?.082:slot===0?.070:.053;
            add('guitar',pitch,slot,strength,0,string*.026+(slot%2)*.018);
        }
    }
    if(cello)for(const bow of cello.split(' ')){
        const [slot,pitch,count]=bow.split(':');
        add('cello',pitch,+slot,count>=3?.057:.049,count*eighth-.18);
    }
    elapsed+=span;
}
export const duration=elapsed;
notes.sort((a,b)=>a.time-b.time);
