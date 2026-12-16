import {globeRadius} from './flight.mjs';
import {bake,flightLens,link} from './optics.mjs';
import {skyBasis,canvasSky,panorama} from './galaxy.mjs';

// The same planet rotation is used for the sphere and any rings.
const vertex=`#version 300 es
layout(location=0) in vec3 pos;
layout(location=1) in vec3 tint;
layout(location=2) in float size;
layout(location=3) in vec3 center;
layout(location=4) in float variant;
layout(location=5) in vec2 uv;
uniform vec3 eye,side,up,back;
uniform vec2 scale;
uniform float focal,ratio,shift,lines;
uniform int pass;
out vec3 color,normal,viewDir;
flat out float power,lod;
out vec2 surfaceUV;
void main(){
    if(pass==6){
        vec3 q=vec3(dot(pos,side),dot(pos,up),-dot(pos,back));
        gl_Position=vec4(q.xy*scale+vec2(shift*q.z,0.),0.,q.z);
        surfaceUV=vec2(uv.x,1.-uv.y);
        return;
    }
    bool globe=pass==2||pass==4;
    vec3 local=pos;
    if(globe){
        float a=fract(variant)*.8-.4;
        vec2 tilt=vec2(cos(a),sin(a));
        local.yz=mat2(.93295,-.36,.36,.93295)*local.yz;
        local.xy=mat2(tilt,vec2(-tilt.y,tilt.x))*local.xy;
    }
    surfaceUV=uv+vec2(fract(variant)-.16,0.);
    if(pass==5){
        // Infinite sky. It follows the camera basis but has no parallax.
        vec3 q=vec3(dot(pos,side),dot(pos,up),-dot(pos,back));
        gl_Position=vec4(q.xy*scale+vec2(shift*q.z,0.),0.,q.z);
        gl_PointSize=ratio*(1.3+1.45*size);
        power=size;
        return;
    }
    vec3 p=(globe?center+local*size:pos)-eye;
    vec3 q=vec3(dot(p,side),dot(p,up),-dot(p,back));
    gl_Position=vec4(q.xy*scale+vec2(shift*q.z,0.),q.z-.2,q.z);
    float r=size*focal/max(.1,q.z);
    float apparent=r*(.28+.72*smoothstep(5.,${globeRadius}.0,r));
    gl_PointSize=ratio*clamp(pass==3?r*12.+23.:apparent*6.+4.8,5.,90.);
    color=tint;normal=local;
    viewDir=globe?normalize(eye-center):back;
    power=pass==0?(size>.5?size:size*lines):(globe?variant:r);
    lod=globe?max(0.,log2(34.*dot(eye-center,back)/(ratio*size*focal))):0.;
    if((pass==1&&r>=${globeRadius}.0)||(pass==3&&r>=3.)||(pass==4&&floor(variant)!=4.))
        gl_Position=vec4(0.,0.,2.,1.);
}`;
const fragment=`#version 300 es
precision highp float;
precision highp int;
uniform highp sampler2DArray atlas;
uniform sampler2D panorama;
uniform float exposure;
in vec3 color,normal,viewDir;
flat in float power,lod;
in vec2 surfaceUV;
uniform int pass;
out vec4 pixel;
void main(){
    if(pass==6){
        pixel=vec4(texture(panorama,surfaceUV).rgb,exposure);
        return;
    }
    if(pass==5){
        float k=1.-smoothstep(.08,.5,length(gl_PointCoord-.5));
        pixel=vec4(.71,.83,1.,k*(.14+.52*power));
        return;
    }
    if(pass==0){pixel=vec4(color,power);return;}
    if(pass==3||pass==1){
        float d=length(gl_PointCoord-.5)*2.;
        float halo=pow(max(0.,1.-d),2.);
        if(pass==3)pixel=vec4(color,.07*halo*(1.-smoothstep(1.,3.,power)));
        else{
            float core=1.-smoothstep(.18,.38,d);
            pixel=vec4(mix(color,vec3(1.),.53*core),min(1.,core+.57*halo)*(.46+.54*smoothstep(0.,.45,power)));
        }
        return;
    }
    if(pass==4){
        float r=length(normal);
        float gap=smoothstep(.013,.03,abs(r-1.68));
        pixel=vec4(.95,.84,.67,gap*(.55+.15*sin(108.*r)+.12*cos(43.*r)));
        return;
    }
    vec3 n=normalize(normal),v=normalize(viewDir);
    vec3 base=textureLod(atlas,vec3(surfaceUV,floor(power)),lod).rgb;
    base=mix(base,color,.11);
    float mu=clamp(dot(n,v),0.,1.);
    float rim=pow(1.-mu,3.);
    vec3 c;
    if(power>=6.){
        c=base*(.7+.65*mu)+rim*base*.29;
    }else{
        float incidence=dot(n,normalize(vec3(-.71,.53,.5)));
        float sun=smoothstep(-.15,.15,incidence)*sqrt(max(.012,incidence));
        c=base*(.23+.90*sun)+rim*mix(color,vec3(.68,.82,1.),.48)*(.26+.63*sun);
    }
    pixel=vec4(c,1.);
}`;

function sphere(){
    const points=[],indices=[],rows=20,cols=32;
    for(let j=0;j<=rows;j++){
        const a=Math.PI*j/rows;
        for(let i=0;i<=cols;i++){
            const b=Math.PI*2*i/cols;
            points.push(Math.sin(a)*Math.sin(b),Math.cos(a),Math.sin(a)*Math.cos(b),i/cols,1-j/rows);
            if(i&&j){
                const k=j*(cols+1)+i;
                indices.push(k-cols-2,k-1,k,k,k-cols-1,k-cols-2);
            }
        }
    }
    const shell=indices.length;
    for(let i=0;i<=64;i++){
        const a=Math.PI*i/32,k=points.length/5;
        for(const r of [1.29,1.91])points.push(Math.cos(a)*r,0,Math.sin(a)*r,0,0);
        if(i)indices.push(k-2,k-1,k,k,k-1,k+1);
    }
    return {shell,points:new Float32Array(points),indices:new Uint16Array(indices)};
}
// The star field is a deterministic set of rays, with one inclined dense band.
// It has no graph IDs, cannot be picked and never contributes trails.
function sky(count){
    const data=new Float32Array(count*4);
    let seed=7341;
    const rand=()=>(seed=Math.imul(seed,16807)>>>0)/4294967296;
    for(let i=0;i<data.length;i+=4){
        const lon=rand()*6.2831853;
        const y=rand()<.68?rand()*2-1:(rand()+rand()+rand()-1.5)*.27;
        const h=Math.sqrt(1-y*y),x=h*Math.sin(lon);
        data[i]=.9165*x-.4*y;data[i+1]=.4*x+.9165*y;
        data[i+2]=h*Math.cos(lon);data[i+3]=rand()**4;
    }
    return data;
}
function webgl(gl){
    const program=link(gl,vertex,fragment),loc={},optics=flightLens(gl);
    bake(gl);
    gl.useProgram(program);
    gl.uniform1i(gl.getUniformLocation(program,'atlas'),1);
    gl.uniform1i(gl.getUniformLocation(program,'panorama'),2);
    loc.exposure=gl.getUniformLocation(program,'exposure');
    let galaxy;
    function background(bitmap){
        if(galaxy)gl.deleteTexture(galaxy);
        galaxy=null;
        if(!bitmap)return;
        galaxy=gl.createTexture();
        gl.activeTexture(gl.TEXTURE2);gl.bindTexture(gl.TEXTURE_2D,galaxy);
        gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MIN_FILTER,gl.LINEAR);
        gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_T,gl.CLAMP_TO_EDGE);
        gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,gl.RGBA,gl.UNSIGNED_BYTE,bitmap);
        gl.activeTexture(gl.TEXTURE0);
    }
    for(const name of 'eye side up back scale focal ratio pass shift lines'.split(' '))
        loc[name]=gl.getUniformLocation(program,name);
    function buffer(data,target=gl.ARRAY_BUFFER){
        const b=gl.createBuffer();
        gl.bindBuffer(target,b);gl.bufferData(target,data,gl.STATIC_DRAW);
        return b;
    }
    const globe=sphere(),mesh=buffer(globe.points);
    buffer(globe.indices,gl.ELEMENT_ARRAY_BUFFER);
    gl.enableVertexAttribArray(0);gl.enable(gl.BLEND);
    gl.blendFuncSeparate(gl.SRC_ALPHA,gl.ONE_MINUS_SRC_ALPHA,gl.ONE,gl.ONE_MINUS_SRC_ALPHA);
    const instances=gl.createBuffer();
    const skyCount=14200,skyBuffer=buffer(sky(skyCount));
    let stars,lines,visible=new Float32Array(0);
    function upload(nodes,edges){
        let i=0;
        const data=new Float32Array((nodes.length+edges.length*2)*7);
        function point(p,s){
            data.set(p.xyz,i);data.set(p.rgb,i+3);data[i+6]=s;i+=7;
        }
        for(const p of nodes)point(p,p.radius);
        for(const e of edges){
            const a=e.onPath?.94:e.inherited||e.verdict&&e.verdict!=='met'?.038:.145;
            point(e.a,a);point(e.b,a);
        }
        if(stars)gl.deleteBuffer(stars);
        stars=buffer(data);lines=edges.length*2;
    }
    function paint(view,nodes,edges,near,ratio){
        const {w,h,f,eye,right,up,back}=view;
        ratio*=optics.begin(view);
        gl.useProgram(program);
        gl.clear(gl.COLOR_BUFFER_BIT|gl.DEPTH_BUFFER_BIT);
        gl.uniform2f(loc.scale,2*f/w,2*f/h);
        gl.uniform1f(loc.shift,2*view.cx/w-1);
        gl.disableVertexAttribArray(1);gl.disableVertexAttribArray(2);
        if(galaxy&&view.galaxy>0){
            const [x,y,z]=skyBasis(view);
            gl.uniform3fv(loc.side,x);gl.uniform3fv(loc.up,y);gl.uniform3fv(loc.back,z);
            gl.uniform1f(loc.exposure,.66*view.galaxy*view.fade);
            bindMesh();
            gl.uniform1i(loc.pass,6);
            gl.drawElements(gl.TRIANGLES,globe.shell,gl.UNSIGNED_SHORT,0);
            gl.disableVertexAttribArray(5);
        }
        gl.uniform3fv(loc.eye,eye);gl.uniform3fv(loc.side,right);
        gl.uniform3fv(loc.up,up);gl.uniform3fv(loc.back,back);
        gl.uniform1f(loc.lines,view.lines);
        gl.uniform1f(loc.focal,f);gl.uniform1f(loc.ratio,ratio);
        gl.bindBuffer(gl.ARRAY_BUFFER,skyBuffer);
        gl.enableVertexAttribArray(2);
        gl.vertexAttribPointer(0,3,gl.FLOAT,false,16,0);
        gl.vertexAttribPointer(2,1,gl.FLOAT,false,16,12);
        gl.uniform1i(loc.pass,5);gl.drawArrays(gl.POINTS,0,skyCount);
        gl.bindBuffer(gl.ARRAY_BUFFER,stars);
        gl.enableVertexAttribArray(1);
        gl.vertexAttribPointer(0,3,gl.FLOAT,false,28,0);
        gl.vertexAttribPointer(1,3,gl.FLOAT,false,28,12);
        gl.vertexAttribPointer(2,1,gl.FLOAT,false,28,24);
        if(nodes.length<6001){
            gl.uniform1i(loc.pass,3);gl.drawArrays(gl.POINTS,0,nodes.length);
        }
        gl.uniform1i(loc.pass,0);gl.drawArrays(gl.LINES,nodes.length,lines);
        gl.uniform1i(loc.pass,1);gl.drawArrays(gl.POINTS,0,nodes.length);
        if(near.length)globes(near);
        optics.finish(view);
    }
    function bindMesh(){
        gl.bindBuffer(gl.ARRAY_BUFFER,mesh);
        gl.vertexAttribPointer(0,3,gl.FLOAT,false,20,0);
        gl.enableVertexAttribArray(5);gl.vertexAttribPointer(5,2,gl.FLOAT,false,20,12);
    }
    function globes(near){
        bindMesh();
        gl.enable(gl.DEPTH_TEST);
        gl.uniform1i(loc.pass,2);
        const count=near.length*8;
        if(visible.length<count)visible=new Float32Array(Math.max(512,count*2));
        let i=0;
        let rings=false;
        for(const p of near){
            visible.set(p.rgb,i);visible[i+3]=p.radius;
            const layer=p.material*3+p.subtype;
            rings||=layer===4;
            visible.set(p.xyz,i+4);visible[i+7]=layer+.998*p.variant;i+=8;
        }
        gl.bindBuffer(gl.ARRAY_BUFFER,instances);
        gl.bufferData(gl.ARRAY_BUFFER,visible,gl.STREAM_DRAW,0,count);
        for(let j=1;j<=4;j++){
            gl.enableVertexAttribArray(j);
            gl.vertexAttribPointer(j,j%2?3:1,gl.FLOAT,false,32,[0,0,12,16,28][j]);
            gl.vertexAttribDivisor(j,1);
        }
        gl.drawElementsInstanced(gl.TRIANGLES,globe.shell,gl.UNSIGNED_SHORT,0,near.length);
        if(rings){
            gl.uniform1i(loc.pass,4);gl.depthMask(false);
            gl.drawElementsInstanced(gl.TRIANGLES,globe.indices.length-globe.shell,gl.UNSIGNED_SHORT,globe.shell*2,near.length);
            gl.depthMask(true);
        }
        for(let j=1;j<=4;j++){
            gl.vertexAttribDivisor(j,0);
            gl.disableVertexAttribArray(j);
        }
        gl.disableVertexAttribArray(5);gl.disable(gl.DEPTH_TEST);
    }
    return {paint,upload,background};
}
function canvas2d(canvas){
    const g=canvas.getContext('2d'),rays=sky(5200);
    let skyImage;
    function paint(view,nodes,edges,near,ratio){
        const {w,h,lines,right,up,back,cx,f}=view;
        g.setTransform(ratio,0,0,ratio,0,0);
        g.clearRect(0,0,w,h);
        skyImage?.(g,view);
        g.fillStyle='#c8dfff';
        for(let i=0;i<rays.length;i+=4){
            const x=rays[i],y=rays[i+1],z=rays[i+2],k=rays[i+3];
            const d=-x*back[0]-y*back[1]-z*back[2];
            if(d<.01)continue;
            g.globalAlpha=.18+k*.45;
            g.fillRect(cx+f*(x*right[0]+y*right[1]+z*right[2])/d,
                h/2-f*(x*up[0]+y*up[1]+z*up[2])/d,1+k,1+k);
        }
        g.globalAlpha=1;
        g.strokeStyle='rgba(144,173,215,'+(.24*lines)+')';g.beginPath();
        for(const {a,b} of edges)if(a.d>.1&&b.d>.1&&(a.visible||b.visible)){
            g.moveTo(a.x,a.y);g.lineTo(b.x,b.y);
        }
        g.stroke();
        for(const p of nodes)if(p.visible&&p.rawRadius<globeRadius){
            g.fillStyle=p.color;g.beginPath();
            g.arc(p.x,p.y,Math.max(1.25,p.r*(.28+.72*Math.max(0,(p.r-5)/(globeRadius-5)))),0,Math.PI*2);g.fill();
        }
        near.sort((a,b)=>b.d-a.d);
        const palette=['#c98960','#addeed','#9d6152','#d69062','#ecce90','#56b5da','#f65622','#ffb947','#77bfff'];
        for(const {x,y,r,material,subtype,variant} of near){
            const color=palette[material*3+subtype];
            g.save();g.beginPath();g.arc(x,y,r,0,Math.PI*2);g.clip();
            const light=material===2;
            const grad=g.createRadialGradient(x-r*.4,y-r*.42,0,x,y,r);
            grad.addColorStop(0,'#fcfdff');grad.addColorStop(light?.8:.36,color);
            grad.addColorStop(.94,light?color:'#0a1125');grad.addColorStop(1,color);
            g.fillStyle=grad;g.fill();
            if(r>16){
                g.translate(x,y);g.rotate(variant*.8-.4);
                g.fillStyle=light?'#fff7':'#ede6d739';
                if(material===1){
                    for(let i=-7;i<=7;i++)g.fillRect(-r,i*r/7,2*r,r*(.04+.025*Math.sin(i)));
                }else for(let i=1;i<=54;i++){
                    g.beginPath();g.arc(Math.sin(i*8+variant)*r,Math.cos(i*17)*r,
                        r*(light?.052:.13)*Math.abs(Math.sin(i)),0,Math.PI*2);g.fill();
                }
            }
            g.restore();
        }
    }
    return {paint,upload(){},background(bitmap){skyImage=canvasSky(bitmap);}};
}

// A lost WebGL canvas cannot be reused as a 2D canvas. Keep the camera and hit layer.
export function renderer(host,mode,changed){
    let canvas,gl,backend,request;
    function background(enabled){
        if(enabled===!!request)return;
        if(!enabled){
            request.abort();request=null;
            backend.background(null);
            delete host.dataset.sky;
            return;
        }
        request=new AbortController();
        const {signal}=request;
        panorama(!gl||mode==='eco',signal).then(image=>{
            try{
                if(signal.aborted)return;
                backend.background(image);
                host.dataset.sky='milky-way';
                changed(true);
            }finally{image.close();}
        }).catch(()=>{if(!signal.aborted)host.dataset.sky='stars';});
    }
    const lost=()=>fallback();
    function replace(){
        request?.abort();request=null;
        delete host.dataset.sky;
        if(canvas){
            canvas.removeEventListener('webglcontextlost',lost);
            canvas.remove();
            gl?.getExtension('WEBGL_lose_context')?.loseContext();
            gl=null;
        }
        canvas=document.createElement('canvas');
        canvas.className='cosmos';
        host.prepend(canvas);
    }
    function fallback(){
        replace();backend=canvas2d(canvas);
        host.dataset.engine='Canvas';changed();
    }
    if(mode!=='cpu'){
        replace();
        try{
            gl=canvas.getContext('webgl2',{antialias:false,alpha:true,premultipliedAlpha:true,
                powerPreference:mode==='eco'?'low-power':'default'});
            if(gl){
                backend=webgl(gl);
                canvas.addEventListener('webglcontextlost',lost);
                host.dataset.engine='WebGL 2';
            }
        }catch(error){console.warn('Universe',error.message);}
    }
    if(!backend)fallback();
    return {
        upload:(...args)=>backend.upload(...args),
        paint(view,nodes,edges,near,ratio){
            const w=Math.round(view.w*ratio),h=Math.round(view.h*ratio);
            if(canvas.width!==w||canvas.height!==h){canvas.width=w;canvas.height=h;}
            background(view.galaxy>0);
            backend.paint(view,nodes,edges,near,ratio);
        },
        dispose(){
            request?.abort();
            canvas.removeEventListener('webglcontextlost',lost);
            gl?.getExtension('WEBGL_lose_context')?.loseContext();
            canvas.remove();
        }
    };
}
