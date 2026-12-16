// Only loaded with Universe. No image files, per-node bitmaps or readbacks.
export function link(gl,vertex,fragment){
    const program=gl.createProgram();
    for(const [type,src] of [[gl.VERTEX_SHADER,vertex],[gl.FRAGMENT_SHADER,fragment]]){
        const shader=gl.createShader(type);
        gl.shaderSource(shader,src);gl.compileShader(shader);
        gl.attachShader(program,shader);gl.deleteShader(shader);
    }
    gl.linkProgram(program);
    if(!gl.getProgramParameter(program,gl.LINK_STATUS)){
        const msg=gl.getAttachedShaders(program).map(s=>gl.getShaderInfoLog(s)).join(' ');
        throw Error(msg+gl.getProgramInfoLog(program));
    }
    return program;
}
const screen=`#version 300 es
out vec2 uv;
void main(){
    uv=vec2(gl_VertexID==1?2.:0.,gl_VertexID==2?2.:0.);
    gl_Position=vec4(uv*2.-1.,0.,1.);
}`;
const surface=`#version 300 es
precision highp float;
uniform int layer;
in vec2 uv;
out vec4 pixel;
float hash3(vec3 p){
    p=fract(p*vec3(.1031,.1030,.0973));
    p+=dot(p,p.yxz+33.33);
    return fract((p.x+p.y)*p.z);
}
float noise3(vec3 p){
    vec3 b=floor(p),f=fract(p);
    f=f*f*(3.-2.*f);
    vec3 a=vec3(1.,0.,0.),d=a.yxz,e=a.yzx;
    return mix(mix(mix(hash3(b),hash3(b+a),f.x),mix(hash3(b+d),hash3(b+a+d),f.x),f.y),
               mix(mix(hash3(b+e),hash3(b+a+e),f.x),mix(hash3(b+d+e),hash3(b+1.),f.x),f.y),f.z);
}
float terrain(vec3 p){
    return .54*noise3(p)+.26*noise3(p*2.12)+.13*noise3(p*4.31)+.07*noise3(p*8.73);
}

void main(){
    float lon=uv.x*6.2831853,lat=(uv.y-.5)*3.14159265;
    vec3 n=vec3(sin(lon)*cos(lat),sin(lat),cos(lon)*cos(lat));
    vec3 p=n*3.5+vec3(float(layer)*9.,17.,5.);
    float land=terrain(p),fine=noise3(p*17.+2.*land);
    vec3 c;
    if(layer<3){
        float crust=smoothstep(.37,.64,land+.09*(fine-.5));
        float vein=abs(land-.47+.033*(fine-.5));
        if(layer==0){
            c=mix(vec3(.24,.16,.12),vec3(.95,.64,.38),crust);
            c=mix(c,vec3(.89,.85,.77),smoothstep(.8,.96,abs(n.y)+.24*(land-.5)));
        }else if(layer==1){
            c=mix(vec3(.14,.35,.45),vec3(.93,.96,.99),smoothstep(.012,.14,vein));
        }else{
            c=mix(vec3(.13,.09,.14),vec3(.52,.42,.37),crust);
            c=mix(c,vec3(1.,.34,.04),1.-smoothstep(.0,.029,vein));
        }
        c*=.85+.30*(fine-.5)+.23*(1.-abs(2.*land-1.));
    }else if(layer<6){
        vec2 delta=vec2(n.x*3.7,(n.y+.21)*8.);
        float storm=layer==3&&n.z>.0?length(delta):6.;
        float y=n.y+.094*(land-.5)+.065*exp(-storm*storm*.23);
        float bands=.53+.23*sin(28.*y)+.13*sin(67.*y+land*2.)+.1*sin(130.*y+land*7.)+.18*(land-.5);
        vec3 deep=layer==3?vec3(.51,.21,.095):layer==4?vec3(.59,.45,.25):vec3(.06,.30,.65);
        vec3 high=layer==5?vec3(.49,.95,1.):vec3(1.,.94,.81);
        c=mix(deep,high,smoothstep(.1,.89,bands));
        c=mix(c,vec3(.88,.32,.14)+.13*cos(12.*storm+land*5.),1.-smoothstep(.7,1.,storm));
    }else{
        vec3 base=layer==6?vec3(.97,.19,.055):layer==7?vec3(1.,.60,.15):vec3(.27,.55,1.);
        float heat=smoothstep(.31,.87,land*.68+fine*.32);
        c=mix(base*.69,mix(base,vec3(1.),.69),heat);
        c*=1.-.47*smoothstep(.19,.3,abs(land-.5));
    }
    pixel=vec4(c,1.);
}`;

// Nine equirectangular layers, 192 x 96 RGBA8 plus mips = ~864 KiB total.
// Evaluate noise just once per context, with the same workload for any map size.
export function bake(gl){
    const program=link(gl,screen,surface),loc=gl.getUniformLocation(program,'layer');
    const fbo=gl.createFramebuffer(),texture=gl.createTexture(),target=gl.TEXTURE_2D_ARRAY;
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(target,texture);
    gl.texStorage3D(target,8,gl.RGBA8,192,96,9);
    gl.texParameteri(target,gl.TEXTURE_WRAP_T,gl.CLAMP_TO_EDGE);
    gl.bindFramebuffer(gl.FRAMEBUFFER,fbo);
    gl.viewport(0,0,192,96);gl.useProgram(program);
    for(let i=0;i<9;i++){
        gl.framebufferTextureLayer(gl.FRAMEBUFFER,gl.COLOR_ATTACHMENT0,texture,0,i);
        gl.uniform1i(loc,i);gl.drawArrays(gl.TRIANGLES,0,3);
    }
    gl.bindFramebuffer(gl.FRAMEBUFFER,null);
    gl.generateMipmap(target);gl.activeTexture(gl.TEXTURE0);
    gl.deleteFramebuffer(fbo);gl.deleteProgram(program);
}

const lens=`#version 300 es
precision highp float;
uniform sampler2D scene;
uniform vec2 center,extent;
uniform float strength;
in vec2 uv;
out vec4 pixel;
void main(){
    vec2 p=uv-center;
    float r2=dot(p*extent,p*extent);
    vec2 q=p*inversesqrt(1.+.92*strength*(1.-r2));
    vec2 src=center+q;
    vec2 fringe=q*(.014*r2*strength);
    vec4 red=texture(scene,src-fringe),green=texture(scene,src),blue=texture(scene,src+fringe);
    pixel=vec4(red.r,green.g,blue.b,max(green.a,max(red.a,blue.a)));
}`;

// One bounded temporary scene during powered flight. No framebuffer copy at rest.
export function flightLens(gl){
    const program=link(gl,screen,lens);
    const [center,extent,strength]=['center','extent','strength'].map(k=>gl.getUniformLocation(program,k));
    const vao=gl.createVertexArray();
    let fbo,texture,depth,width,height;
    function release(){
        if(!fbo)return;
        gl.deleteFramebuffer(fbo);gl.deleteTexture(texture);gl.deleteRenderbuffer(depth);
        fbo=texture=depth=null;
    }
    function begin(view){
        const w=gl.drawingBufferWidth,h=gl.drawingBufferHeight;
        if(!view.boost){release();gl.viewport(0,0,w,h);return 1;}
        const ratio=Math.min(1,Math.sqrt(1500000/(w*h)));
        const a=Math.max(1,Math.round(w*ratio)),b=Math.max(1,Math.round(h*ratio));
        if(!fbo||width!==a||height!==b){
            release();width=a;height=b;
            fbo=gl.createFramebuffer();texture=gl.createTexture();depth=gl.createRenderbuffer();
            gl.bindTexture(gl.TEXTURE_2D,texture);
            gl.texStorage2D(gl.TEXTURE_2D,1,gl.RGBA8,a,b);
            gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MIN_FILTER,gl.LINEAR);
            gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_T,gl.CLAMP_TO_EDGE);
            gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_S,gl.CLAMP_TO_EDGE);
            gl.bindRenderbuffer(gl.RENDERBUFFER,depth);
            gl.renderbufferStorage(gl.RENDERBUFFER,gl.DEPTH_COMPONENT16,a,b);
            gl.bindFramebuffer(gl.FRAMEBUFFER,fbo);
            gl.framebufferTexture2D(gl.FRAMEBUFFER,gl.COLOR_ATTACHMENT0,gl.TEXTURE_2D,texture,0);
            gl.framebufferRenderbuffer(gl.FRAMEBUFFER,gl.DEPTH_ATTACHMENT,gl.RENDERBUFFER,depth);
        }else gl.bindFramebuffer(gl.FRAMEBUFFER,fbo);
        gl.viewport(0,0,width,height);
        return ratio;
    }
    function finish(view){
        if(!fbo)return;
        gl.bindFramebuffer(gl.FRAMEBUFFER,null);
        gl.viewport(0,0,gl.drawingBufferWidth,gl.drawingBufferHeight);
        gl.useProgram(program);gl.bindVertexArray(vao);gl.disable(gl.BLEND);
        gl.uniform2f(center,view.cx/view.w,.5);
        const radius=Math.sqrt(view.r2);
        gl.uniform2f(extent,view.w/radius,view.h/radius);
        gl.uniform1f(strength,view.boost);
        gl.drawArrays(gl.TRIANGLES,0,3);
        gl.bindVertexArray(null);gl.enable(gl.BLEND);
    }
    return {begin,finish};
}
