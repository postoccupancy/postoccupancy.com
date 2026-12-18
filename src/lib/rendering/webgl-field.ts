export const fullscreenVertex=`#version 300 es
void main(){vec2 p=vec2(float((gl_VertexID<<1)&2),float(gl_VertexID&2));gl_Position=vec4(p*2.-1.,0.,1.);}`;
export function createFullscreenProgram(gl:WebGL2RenderingContext, source:string) {
 const compile=(kind:number,code:string)=>{const shader=gl.createShader(kind);if(!shader)throw Error('Unable to allocate shader');gl.shaderSource(shader,code);gl.compileShader(shader);if(!gl.getShaderParameter(shader,gl.COMPILE_STATUS)){const log=gl.getShaderInfoLog(shader);gl.deleteShader(shader);throw Error(log??'Shader compilation failed');}return shader;};
 const vs=compile(gl.VERTEX_SHADER,fullscreenVertex);
 let fs:WebGLShader|null=null, program:WebGLProgram|null=null;
 try {fs=compile(gl.FRAGMENT_SHADER,source);program=gl.createProgram();if(!program)throw Error('Unable to allocate program');gl.attachShader(program,vs);gl.attachShader(program,fs);gl.linkProgram(program);if(!gl.getProgramParameter(program,gl.LINK_STATUS))throw Error(gl.getProgramInfoLog(program)??'Shader link failed');return program;}
 catch(error){if(program)gl.deleteProgram(program);throw error;}finally{gl.deleteShader(vs);if(fs)gl.deleteShader(fs);}
}
export function configureNearestTexture(gl:WebGL2RenderingContext,target:number) {
 gl.texParameteri(target,gl.TEXTURE_MIN_FILTER,gl.NEAREST);gl.texParameteri(target,gl.TEXTURE_MAG_FILTER,gl.NEAREST);gl.texParameteri(target,gl.TEXTURE_WRAP_S,gl.CLAMP_TO_EDGE);gl.texParameteri(target,gl.TEXTURE_WRAP_T,gl.CLAMP_TO_EDGE);
}
export function createFieldContext(canvas:HTMLCanvasElement,size:number) {
 canvas.width=canvas.height=size;
 const gl=canvas.getContext('webgl2',{alpha:false,antialias:false,preserveDrawingBuffer:true});
 if(!gl)throw Error('WebGL2 unavailable');
 if(size>gl.getParameter(gl.MAX_TEXTURE_SIZE))throw Error('Requested raster exceeds GPU texture size');
 gl.viewport(0,0,size,size);return gl;
}
export function remapDomainOwners<T>(previous:readonly T[],current:readonly T[]):Int32Array {return Int32Array.from(previous,key=>current.indexOf(key));}
export const domainRead=`
vec4 readDomain(ivec2 p){return texelFetch(domains,clamp(p,ivec2(0),textureSize(domains,0)-1),0);}
`;
export const domainCleanupFragment=`#version 300 es
precision highp float;
precision highp int;
uniform highp sampler2D domains;
uniform bool cleanupEnabled;
out vec4 result;
${domainRead}
void main(){
 ivec2 p=ivec2(gl_FragCoord.xy);
 vec4 center=readDomain(p);
 if(!cleanupEnabled){result=center;return;}
 int samples[5];
 samples[0]=int(center.x);
 samples[1]=int(readDomain(p+ivec2(-1,0)).x);
 samples[2]=int(readDomain(p+ivec2(1,0)).x);
 samples[3]=int(readDomain(p+ivec2(0,1)).x);
 samples[4]=int(readDomain(p+ivec2(0,-1)).x);
 int owner=samples[0],count=1;
 for(int i=1;i<5;i++)if(samples[i]==owner)count++;
 if(count<3){
  for(int candidate=1;candidate<5;candidate++){
   int candidateCount=0;
   for(int i=0;i<5;i++)if(samples[i]==samples[candidate])candidateCount++;
   if(candidateCount>count){owner=samples[candidate];count=candidateCount;}
  }
 }
 // The CPU scans top-left first; GL framebuffer Y is reversed.
 if(owner!=samples[0]){
  for(int dy=1;dy>=-1;dy--)for(int dx=-1;dx<=1;dx++){
   vec4 neighbor=readDomain(p+ivec2(dx,dy));
   if(int(neighbor.x)==owner){result=neighbor;return;}
  }
 }
 result=center;
}`;

/** Keep a display-independent 60 Hz deadline without accumulating missed frames. */
export function nextFrameDeadline(now:number,previous:number,fps=60){const period=1000/fps;return previous&&now-previous<period?previous+period:now+period;}
export const domainShadeFragment=`#version 300 es
precision highp float;
precision highp int;
uniform highp sampler2D domains;
uniform highp sampler2D palette;
uniform bool hard;
uniform float softening;
out vec4 result;
${domainRead}
const vec3 background=vec3(5.,9.,25.)/255.;
vec3 domainColor(vec4 sampleData){
 vec3 color=texelFetch(palette,ivec2(int(sampleData.y),0),0).rgb;
 return floor(mix(background,color,sampleData.w)*255.+.5)/255.;
}
void main(){
 ivec2 p=ivec2(gl_FragCoord.xy);
 vec4 center=readDomain(p);
 if(center.x==0.){result=vec4(background,1.);return;}
 vec4 neighbors[4];
 neighbors[0]=readDomain(p+ivec2(-1,0));
 neighbors[1]=readDomain(p+ivec2(1,0));
 neighbors[2]=readDomain(p+ivec2(0,1));
 neighbors[3]=readDomain(p+ivec2(0,-1));
 vec3 color=domainColor(center),adjacent=vec3(0.);
 float count=0.;
 float phases[4];
 for(int i=0;i<4;i++){
  vec4 n=neighbors[i];
  phases[i]=n.x==center.x?n.z:center.z;
  if(n.x>0.&&n.x!=center.x){adjacent+=domainColor(n);count+=1.;}
 }
 if(count>0.)color=mix(color,adjacent/count,count*softening/4.);
 float gradient=(abs(phases[1]-phases[0])+abs(phases[3]-phases[2]))*.35;
 float unit=gradient<1e-7?(center.z>=0.?1.:0.):clamp(.5+center.z/gradient,0.,1.);
 result=vec4(mix(background,color,hard?unit*unit*(3.-2.*unit):clamp(center.z,0.,1.)),1.);
}`;

