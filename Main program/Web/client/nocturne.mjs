export const title='Frost on the Observatory';

// F minor, 5/4 grouped 3 + 2. Each bar gives dynamics, bass and strings,
// celesta, flute and harp. Offsets and flute lengths count eighth notes.
const bars=[
    // A fragment over an open fifth. D natural first appears in the strings.
    [.78,'- F3 C4',       '0:C5 3:Ab4 4:G4',          '',                         '7:F4'],
    [.81,'F2 Bb3 D4',     '6:D5 9:C5',                '',                         '0:Bb3 2:F4 4:C5'],
    [.83,'Db2 Ab3 C4',    '0:Ab4 6:Eb5',              '',                         '3:F4 4:Ab4'],
    [.78,'C2 G3 Bb3',     '',                         '0:F4:5 6:E4:2.5',          '2:C4'],

    // The celesta completes the falling figure with a leap of a sixth.
    [.88,'F2 Ab3 C4',     '0:C5 3:Ab4 4:G4 6:Eb5 9:C5','',                        '1:F3 7:C4'],
    [.86,'Bb1 G3 F4',     '0:D5 4:C5',                '6:D4:2 8:F4:2',            '2:F4'],
    [.87,'G2 Bb3 Eb4',    '6:D5 8:Eb5',               '0:G4:3 3:Bb4:2 5:F4:3',    '1:Bb3 2:Eb4'],
    [.82,'F2 Eb3 C4',     '0:C5 6:Ab4',               '0:Ab4:5 6:Eb4:2',          '3:C4 8:G3'],
    [.90,'Db2 F3 Ab3 C4', '0:C5 3:Ab4 4:F4 6:Eb5 8:F5','',                        '2:Ab3 7:Ab4'],
    [.86,'C2 Eb3 Ab3',    '0:Eb5 4:C5',               '6:G4:2 8:Ab4:2',           '1:C4 2:Eb4'],
    [.88,'Bb1 F3 Db4',    '6:C5 9:Ab4',               '0:Db5:3 3:C5:1 4:Ab4:2 6:F4:3','2:Ab3 7:Db4'],
    [.79,'C2 G3 Bb3',     '0:G4',                     '3:F4:3 6:E4:2.5',          '0:C4 2:G3'],

    // The flute takes the tune over D-flat, then climbs through the relative major.
    [.87,'Db2 Ab3 F4',    '',                         '0:C5:3 3:Ab4:1 4:G4:2 6:Eb5:3 9:C5:1','1:F3 2:C4 7:Ab4'],
    [.89,'Db2 G3 Bb3',    '4:G5 8:Eb5',               '0:Bb4:4 5:G4:2 8:Eb4:2',  '2:Eb4 6:Bb3'],
    [.93,'C2 Eb3 Ab3',    '3:C5 4:Eb5 6:Bb5 9:G5',    '0:C4:5',                   '1:Eb4 7:C4'],
    [.92,'F2 Ab3 C4',     '0:Ab5 5:G5 7:Eb5',         '3:F4:2 5:G4:2 7:Ab4:3',    '0:F3 1:C4 2:G4'],
    [1,  'D2 Ab3 C4 F4',  '2:F5',                     '0:Bb4:3 3:D5:1 4:C5:2 6:F5:3','1:Bb3 5:F4 8:C4'],
    [.97,'Eb2 G3 D4',     '3:G5 6:F5 9:Bb5',          '0:Eb5:5 6:D5:2 8:Bb4:2',  '1:Bb3 2:F4 7:G4'],
    [.89,'G2 Bb3 Db4',    '4:F5 7:Db5',               '0:Db5:3 3:Bb4:1 4:G4:2 6:F4:3','1:G3 2:Db4'],
    [.78,'C2 G3 Bb3',     '0:C5 3:G4',                '0:E4:4',                   '5:Bb3 6:G3'],

    // Return. The flute answers a tone lower, the celesta a third lower.
    [.90,'F2 Ab3 Eb4',    '0:C5 3:Ab4 4:G4 6:Eb5 9:C5','0:F4:5 6:G4:3',           '1:C4 7:Ab3'],
    [.88,'Bb1 D3 G3',     '0:D5 4:C5 6:Bb4',          '3:D4:2 5:F4:2 7:G4:3',     '1:Bb3 8:F4'],
    [.94,'G2 Bb3 Eb4',    '2:G5 7:F5',                '0:Bb4:3 3:G4:1 4:F4:2 6:D5:3 9:Bb4:1','0:G3 5:Bb3'],
    [.91,'Ab2 Eb3 G3 C4', '0:Eb5 6:C5',               '0:C5:4 5:Bb4:2 7:Ab4:2',   '1:C4 3:Eb4'],
    [.87,'Db2 F3 C4',     '0:Ab4 3:F4 4:Eb4 6:C5 9:Ab4','',                       '2:Ab3 7:F4'],
    [.86,'Bb1 F3 Db4',    '0:Bb4 4:Ab4 6:F4',         '4:C5:2 6:Db5:3',           '1:Bb3 2:F4 8:Ab3'],
    [.85,'C2 G3 Bb3',     '2:G5 6:C5',                '0:C5:3 3:G4:1 4:F4:2 6:E4:3','0:C4 7:G3'],
    [.80,'F2 Ab3 C4',     '0:Ab4 4:G4',               '0:F4:6',                   '2:C4'],

    // Leave just the first three notes for the two soloists to exchange.
    [.81,'- Db3 F3 C4',   '0:C5 3:Ab4 4:G4',          '',                         '7:Eb4'],
    [.80,'Bb1 F3 D4',     '6:D5 9:C5',                '0:F4:3 3:D4:1 4:C4:4',     '2:Bb3'],
    [.79,'F2 Ab3 Eb4',    '0:G4 3:Ab4 6:C5',          '0:Eb4:4 5:G4:3',           '0:F3 7:C4'],
    [.76,'- F3 C4',       '0:Eb5',                    '0:F4:5',                   '6:G4']
];

export const duration=bars.length*5;
export const notes=[];
for(const [i,[dynamic,chord,celesta,flute,harp]] of bars.entries()){
    function add(part,pitch,beat,level,length=0){
        const step={C:0,D:2,E:4,F:5,G:7,A:9,B:11}[pitch[0]]-(pitch[1]==='b'?1:0);
        const hz=440*2**(+pitch.at(-1)-4+(step-9)/12);
        notes.push({time:i*5+beat/2,part,hz,level:level*dynamic,length:length/2});
    }
    const [bass,...strings]=chord.split(' ');
    if(bass!=='-')add('bass',bass,0,.066,8.6);
    strings.forEach((pitch,j)=>add('strings',pitch,j*.12,.020,9.5));
    for(const [part,line,peak] of [['celesta',celesta,.088],['flute',flute,.052],['harp',harp,.041]]){
        if(!line)continue;
        for(const note of line.split(' ')){
            const [offset,pitch,span]=note.split(':');
            const beat=+offset, accent=beat===0?1:beat===6?.96:.90;
            add(part,pitch,beat+(beat%2)*.04,peak*accent,span?+span*.88:0);
        }
    }
}
notes.sort((a,b)=>a.time-b.time);
