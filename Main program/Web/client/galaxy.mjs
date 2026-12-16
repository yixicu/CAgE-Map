// NASA SVS Deep Star Maps 2020, 4k Milky Way (celestial coordinates).
// Use ICRS right ascension increasing to the left. Rotate the galactic plane
// relative to the map, then express the three viewing axes in UV sphere space.
// Only the camera orientation enters this transform, never graph coordinates.
function skyAxis([x,y,z]){
    const u=.916515139*x+.4*y,h=-.4*x+.916515139*y;
    const a=.28*u-.96*z,b=-.96*u-.28*z;
    // Inverse ICRS-to-Galactic rotation, in mesh order (Y, Z, -X).
    return [-.87343705*a-.44482972*b-.19807634*h,
        -.48383507*a+.74698218*b+.45598381*h,
        .05487566*a-.49410944*b+.86766614*h];
}

export function skyBasis(view){
    return [skyAxis(view.right),skyAxis(view.up),skyAxis(view.back)];
}

// A decoded bitmap is temporary. Leave the original point sky available if the
// image cannot be decoded. The initial plane never loads this module or asset.
export async function panorama(small,signal){
    const response=await fetch('/milkyway.webp',{signal});
    if(!response.ok)throw Error('Milky Way unavailable');
    return createImageBitmap(await response.blob(),small?{resizeWidth:1024,resizeHeight:512}:{});
}

// Canvas fallback caches the projected image. Zoom, pan and selection change
// opacity but don't resample the sky unless the ray geometry actually changed.
export function canvasSky(bitmap){
    if(!bitmap)return;
    const source=document.createElement('canvas'),tile=document.createElement('canvas');
    source.width=bitmap.width;source.height=bitmap.height;
    const g=source.getContext('2d');
    g.drawImage(bitmap,0,0);
    const data=new Uint32Array(g.getImageData(0,0,source.width,source.height).data.buffer);
    const width=source.width,height=source.height;
    source.width=source.height=0;
    const paint=tile.getContext('2d');
    let previous,frame;
    return (ctx,view)=>{
        const {w,h,cx,f,galaxy,fade}=view;
        const key=[...view.right,...view.up,w,h,cx,f].join();
        if(key!==previous){
            previous=key;
            const [side,up,back]=skyBasis(view);
            const scale=Math.min(400/w,240/h,1);
            const a=Math.max(1,Math.round(w*scale)),b=Math.max(1,Math.round(h*scale));
            if(tile.width!==a||tile.height!==b||!frame){
                tile.width=a;tile.height=b;
                frame=paint.createImageData(a,b);
            }
            const dest=new Uint32Array(frame.data.buffer);
            for(let j=0,k=0;j<b;j++){
                const v=(h/2-(j+.5)*h/b)/f;
                for(let i=0;i<a;i++,k++){
                    const u=((i+.5)*w/a-cx)/f;
                    const x=u*side[0]+v*up[0]-back[0],y=u*side[1]+v*up[1]-back[1],z=u*side[2]+v*up[2]-back[2];
                    const lon=Math.atan2(x,z)/(2*Math.PI);
                    const row=Math.min(height-1,Math.floor(height*Math.acos(Math.max(-1,Math.min(1,y/Math.sqrt(1+u*u+v*v))))/Math.PI));
                    dest[k]=data[row*width+Math.floor(width*(lon<0?1+lon:lon))];
                }
            }
            paint.putImageData(frame,0,0);
        }
        ctx.globalAlpha=Math.min(1,.66*galaxy*fade);
        ctx.drawImage(tile,0,0,w,h);
        ctx.globalAlpha=1;
    };
}
