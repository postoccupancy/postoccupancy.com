import { remapDomainOwners } from './domain-owners';
// GPU pressure renderer. Color Domains uses three passes with persistent cleaned ownership.
type Geometry={ownerKey:object;indices:Uint16Array;fractions:Float32Array;lookupAmp:Float32Array;lookupAttack:Float32Array;lookupPhase:Float32Array;lookupWaveNumber:Float32Array;lookupColorPosition?:Float32Array;phaseDistance:number;frontDistance?:number;sourceX:number;sourceY:number;dx:number;dy:number;radius:number;radial:boolean;circle:boolean};
const vertex=`#version 300 es
void main(){vec2 p=vec2(float((gl_VertexID<<1)&2),float(gl_VertexID&2));gl_Position=vec4(p*2.-1.,0.,1.);}`;
const fragment=`#version 300 es
precision highp float;
precision highp int;
uniform highp sampler2DArray geometry;
uniform highp sampler2D history;
uniform highp sampler2D palette;
uniform int count,size;
uniform bool analytic;
uniform vec4 sources[64];
uniform vec4 shapes[64];
// Four front distances per uniform vector; negative means the baseline lookup.
uniform vec4 fronts[16];
uniform float exposure,divisor,pulse;
uniform bool environmental,screen,monochromeEdge;
#ifdef DOMAINS
uniform highp sampler2D previousDomains;
uniform ivec4 previousLayerMap[16];
#endif
out vec4 result;
void main(){
 ivec2 p=ivec2(int(gl_FragCoord.x),size-1-int(gl_FragCoord.y));
 #ifdef DOMAINS
 int previousIndex=int(texelFetch(previousDomains,ivec2(gl_FragCoord.xy),0).x)-1;
 int previousOwner=-1;
 if(previousIndex>=0&&previousIndex<64)previousOwner=previousLayerMap[previousIndex/4][previousIndex%4];
 float presence=0.,best=-1.,previousScore=-1.;
 vec4 dominant=vec4(0.,0.,-1.,0.),previous=dominant;
 #else
 float sum=0.,weight=0.,edgeAttack=0.;vec3 rgb=vec3(0.);
 #endif
 for(int l=0;l<64;l++){if(l>=count)break;
 vec4 g;
 if(analytic){
 vec4 s=sources[l],q=shapes[l];vec2 xy=(vec2(p)+.5)*360./float(size);
 float corner=360.*sqrt(2.)/2.;
 float d=q.y>0.5?(q.z>0.5?max(0.,length(xy-s.xy)-q.x+corner):length(xy-s.xy)):max(0.,dot(s.zw,xy-(q.z>0.5?vec2(180.):s.xy))+corner);
 d=min(d,float(textureSize(history,0).x-1));g=vec4(floor(d),fract(d),q.w,0.);
 }else g=texelFetch(geometry,ivec3(p,l),0);
 int i=int(g.x);vec4 a=texelFetch(history,ivec2(i,l),0);
 vec4 b=texelFetch(history,ivec2(min(i+1,textureSize(history,0).x-1),l),0);
 vec4 h=mix(a,b,g.y);
 // Two 12-bit normalized values fit exactly in a float's 24-bit integer range.
 // Decode before interpolation: this keeps the history texture and fetch count unchanged.
 uint packedA=uint(a.w),packedB=uint(b.w);
 float attack=mix(float(packedA&4095u),float(packedB&4095u),g.y)/4095.;
 float front=fronts[l/4][l%4];
 float coverage=front>=0.?clamp(.5+(front-(g.x+g.y))*float(size)/360.,0.,1.):1.;
 float oscillation=cos(h.y+h.z*g.z);
 #ifdef DOMAINS
 float sourceAmp=h.x*coverage;
 float score=sourceAmp*(.7+.3*abs(oscillation));
 presence+=sourceAmp;
 if(score>best||l==previousOwner){
  float color=mix(float(packedA>>12u),float(packedB>>12u),g.y)/4095.;
  vec4 data=vec4(float(l+1),floor(clamp(color,0.,1.)*1023.+.5),oscillation,attack);
  if(score>best){best=score;dominant=data;}
  if(l==previousOwner){previousScore=score;previous=data;}
 }
 #else
 float amp=(environmental?clamp(h.x+exposure*attack,0.,attack):h.x)*coverage;
 float v=amp*oscillation;float w=abs(v);
 sum+=v;
 if(monochromeEdge&&amp>1e-8)edgeAttack=max(edgeAttack,attack);
 if(!monochromeEdge){float color=mix(float(packedA>>12u),float(packedB>>12u),g.y)/4095.;weight+=w;rgb+=w*texelFetch(palette,ivec2(int(floor(clamp(color,0.,1.)*1023.+.5)),0),0).rgb;}
 #endif
 }
 #ifdef DOMAINS
 result=presence>1e-5?(previousScore>=0.&&previousScore>=best*.85?previous:dominant):vec4(0.,0.,-1.,0.);
 #else
 float n=clamp(sum/divisor,-1.,1.);
 if(monochromeEdge){
  // Approximate the CPU's central-difference zero-crossing coverage with local GPU derivatives.
  float gradient=.7*(abs(dFdx(n))+abs(dFdy(n)));
  float unit=gradient<1e-7?(n>=0.?1.:0.):clamp(.5+n/gradient,0.,1.);
  float tone=mix(1.,unit*unit*(3.-2.*unit),edgeAttack);
  result=vec4(vec3(tone),1.);return;
 }
 vec3 hue=weight>1e-8?rgb/weight:vec3(.5);
 float avg=(hue.r+hue.g+hue.b)/3.;
 vec3 color;
 if(screen)color=clamp(max(0.,n)*(1.+pulse),0.,1.)*clamp(vec3(avg)+(hue-avg)*1.5,0.,1.);
 else color=clamp(clamp(.5+.5*n*(1.+pulse),0.,1.)*(1.+1.5*(hue/max(.15,avg)-1.)),0.,1.);
 result=vec4(color,1.);
 #endif
}`;

 // GPU storage uses half-float RGBA: exact owner and palette index, signed
 // carrier phase, and attack envelope. Nothing is read back to the CPU.
const domainRead=`
vec4 readDomain(ivec2 p){return texelFetch(domains,clamp(p,ivec2(0),textureSize(domains,0)-1),0);}
`;
const cleanFragment=`#version 300 es
precision highp float;
precision highp int;
uniform highp sampler2D domains;
out vec4 result;
${domainRead}
void main(){
 ivec2 p=ivec2(gl_FragCoord.xy);
 vec4 center=readDomain(p);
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
const shadeFragment=`#version 300 es
precision highp float;
precision highp int;
uniform highp sampler2D domains;
uniform highp sampler2D palette;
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
 if(count>0.)color=mix(color,adjacent/count,min(.22,count*.055));
 float gradient=(abs(phases[1]-phases[0])+abs(phases[3]-phases[2]))*.35;
 float unit=gradient<1e-7?(center.z>=0.?1.:0.):clamp(.5+center.z/gradient,0.,1.);
 result=vec4(mix(background,color,unit*unit*(3.-2.*unit)),1.);
}`;

type DomainTargets={
 ownership:WebGLProgram;clean:WebGLProgram;shade:WebGLProgram;
 raw:WebGLTexture;resolved:WebGLTexture;
 rawFramebuffer:WebGLFramebuffer;resolvedFramebuffer:WebGLFramebuffer;
};
export class PlaneGpu {
 readonly canvas=document.createElement('canvas');
 private gl:WebGL2RenderingContext;
 private program:WebGLProgram;
 private domainTargets:DomainTargets|null=null;
 private textures:WebGLTexture[]=[];
 private cached:Geometry[]|null=null;
 private historyData=new Float32Array(0);
 private frontData=new Float32Array(64);
 private previousDomainKeys:object[]=[];
 private previousLayerMap=new Int32Array(64);
 constructor(private size:number,colors:Uint32Array){
 this.canvas.width=this.canvas.height=size;
 const gl=this.canvas.getContext('webgl2',{alpha:false,antialias:false,preserveDrawingBuffer:true});
 if(!gl)throw Error('WebGL2 unavailable');this.gl=gl;
 const p=this.createProgram(fragment);this.program=p;
 gl.useProgram(p);gl.viewport(0,0,size,size);
 for(let i=0;i<3;i++){const t=gl.createTexture()!;this.textures.push(t);gl.activeTexture(gl.TEXTURE0+i);const target=i===0?gl.TEXTURE_2D_ARRAY:gl.TEXTURE_2D;gl.bindTexture(target,t);gl.texParameteri(target,gl.TEXTURE_MIN_FILTER,gl.NEAREST);gl.texParameteri(target,gl.TEXTURE_MAG_FILTER,gl.NEAREST);gl.texParameteri(target,gl.TEXTURE_WRAP_S,gl.CLAMP_TO_EDGE);gl.texParameteri(target,gl.TEXTURE_WRAP_T,gl.CLAMP_TO_EDGE);}
 const palette=new Uint8Array(colors.length*4);colors.forEach((c,i)=>{palette[i*4]=c>>16;palette[i*4+1]=c>>8&255;palette[i*4+2]=c&255;palette[i*4+3]=255;});
 gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA8,colors.length,1,0,gl.RGBA,gl.UNSIGNED_BYTE,palette);
 ['geometry','history','palette'].forEach((n,i)=>gl.uniform1i(gl.getUniformLocation(p,n),i));
 }
 private createProgram(source:string){
 const gl=this.gl;
 const compile=(kind:number,code:string)=>{const s=gl.createShader(kind)!;gl.shaderSource(s,code);gl.compileShader(s);if(!gl.getShaderParameter(s,gl.COMPILE_STATUS)){const log=gl.getShaderInfoLog(s);gl.deleteShader(s);throw Error(log??'Shader compilation failed');}return s;};
 const vs=compile(gl.VERTEX_SHADER,vertex),fs=compile(gl.FRAGMENT_SHADER,source),p=gl.createProgram()!;
 gl.attachShader(p,vs);gl.attachShader(p,fs);gl.linkProgram(p);gl.deleteShader(vs);gl.deleteShader(fs);if(!gl.getProgramParameter(p,gl.LINK_STATUS)){const log=gl.getProgramInfoLog(p);gl.deleteProgram(p);throw Error(log??'Shader link failed');}
 return p;
 }
 private prepareDomains(){
 if(this.domainTargets)return this.domainTargets;
 const gl=this.gl;
 if(!gl.getExtension('EXT_color_buffer_float')&&!gl.getExtension('EXT_color_buffer_half_float'))throw Error('Color Domains requires renderable half-float textures');
 const programs:WebGLProgram[]=[],textures:WebGLTexture[]=[],framebuffers:WebGLFramebuffer[]=[];
 try{
 const program=(code:string)=>{const p=this.createProgram(code);programs.push(p);return p;};
 const ownership=program(fragment.replace('#version 300 es','#version 300 es\n#define DOMAINS'));
 const clean=program(cleanFragment),shade=program(shadeFragment);
 const target=(unit:number)=>{
 const tex=gl.createTexture()!,fb=gl.createFramebuffer()!;textures.push(tex);framebuffers.push(fb);
 gl.activeTexture(gl.TEXTURE0+unit);gl.bindTexture(gl.TEXTURE_2D,tex);
 gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MIN_FILTER,gl.NEAREST);gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MAG_FILTER,gl.NEAREST);gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_S,gl.CLAMP_TO_EDGE);gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_T,gl.CLAMP_TO_EDGE);
 gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA16F,this.size,this.size,0,gl.RGBA,gl.HALF_FLOAT,null);
 gl.bindFramebuffer(gl.FRAMEBUFFER,fb);gl.framebufferTexture2D(gl.FRAMEBUFFER,gl.COLOR_ATTACHMENT0,gl.TEXTURE_2D,tex,0);
 if(gl.checkFramebufferStatus(gl.FRAMEBUFFER)!==gl.FRAMEBUFFER_COMPLETE)throw Error('Color Domains framebuffer unavailable');
 gl.clearBufferfv(gl.COLOR,0,new Float32Array([0,0,-1,0]));
 return {tex,fb};
 };
 const raw=target(3),resolved=target(4);
 gl.useProgram(ownership);['geometry','history','palette'].forEach((n,i)=>gl.uniform1i(gl.getUniformLocation(ownership,n),i));gl.uniform1i(gl.getUniformLocation(ownership,'previousDomains'),4);
 gl.useProgram(clean);gl.uniform1i(gl.getUniformLocation(clean,'domains'),3);
 gl.useProgram(shade);gl.uniform1i(gl.getUniformLocation(shade,'domains'),4);gl.uniform1i(gl.getUniformLocation(shade,'palette'),2);
 this.domainTargets={ownership,clean,shade,raw:raw.tex,resolved:resolved.tex,rawFramebuffer:raw.fb,resolvedFramebuffer:resolved.fb};
 return this.domainTargets;
 }catch(error){programs.forEach(p=>gl.deleteProgram(p));textures.forEach(t=>gl.deleteTexture(t));framebuffers.forEach(f=>gl.deleteFramebuffer(f));throw error;}
 finally{gl.bindFramebuffer(gl.FRAMEBUFFER,null);}
 }
 render(bands:Geometry[],environmental:boolean,exposure:number,divisor:number,pulse:number,screen:boolean,analytic=false,monochromeEdge=false,colorDomains=false){
 const gl=this.gl,n=bands.length;if(gl.isContextLost()||n>64||n===0) return false;
 const width=bands[0].lookupAmp.length;if(width>gl.getParameter(gl.MAX_TEXTURE_SIZE)||n>gl.getParameter(gl.MAX_ARRAY_TEXTURE_LAYERS))return false;
 const domains=colorDomains?this.prepareDomains():null,p=domains?.ownership??this.program;
 gl.useProgram(p);
 if(analytic){gl.activeTexture(gl.TEXTURE0);gl.bindTexture(gl.TEXTURE_2D_ARRAY,this.textures[0]);if(this.cached!==bands){gl.texImage3D(gl.TEXTURE_2D_ARRAY,0,gl.RGBA32F,1,1,1,0,gl.RGBA,gl.FLOAT,null);this.cached=bands;}gl.uniform4fv(gl.getUniformLocation(p,'sources[0]'),new Float32Array(bands.flatMap(b=>[b.sourceX,b.sourceY,b.dx,b.dy])));gl.uniform4fv(gl.getUniformLocation(p,'shapes[0]'),new Float32Array(bands.flatMap(b=>[b.radius,Number(b.radial),Number(b.circle),b.phaseDistance])));}else if(this.cached!==bands){gl.activeTexture(gl.TEXTURE0);gl.bindTexture(gl.TEXTURE_2D_ARRAY,this.textures[0]);gl.texImage3D(gl.TEXTURE_2D_ARRAY,0,gl.RGBA32F,this.size,this.size,n,0,gl.RGBA,gl.FLOAT,null);
 const data=new Float32Array(this.size*this.size*4);bands.forEach((b,l)=>{for(let i=0;i<b.indices.length;i++){data[i*4]=b.indices[i];data[i*4+1]=b.fractions[i];data[i*4+2]=b.phaseDistance;}gl.texSubImage3D(gl.TEXTURE_2D_ARRAY,0,0,0,l,this.size,this.size,1,gl.RGBA,gl.FLOAT,data);});this.cached=bands;}
 if(this.historyData.length!==width*n*4)this.historyData=new Float32Array(width*n*4);
 bands.forEach((b,l)=>{for(let i=0;i<width;i++){const j=(l*width+i)*4;this.historyData[j]=b.lookupAmp[i];this.historyData[j+1]=b.lookupPhase[i];this.historyData[j+2]=b.lookupWaveNumber[i];this.historyData[j+3]=Math.round((b.lookupColorPosition?.[i]??0)*4095)*4096+Math.round(b.lookupAttack[i]*4095);}});
 gl.activeTexture(gl.TEXTURE1);gl.bindTexture(gl.TEXTURE_2D,this.textures[1]);gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA32F,width,n,0,gl.RGBA,gl.FLOAT,this.historyData);
 gl.useProgram(p);this.frontData.fill(-1);bands.forEach((b,l)=>{this.frontData[l]=b.frontDistance??-1;});gl.uniform4fv(gl.getUniformLocation(p,'fronts[0]'),this.frontData);gl.uniform1i(gl.getUniformLocation(p,'analytic'),Number(analytic));gl.uniform1i(gl.getUniformLocation(p,'count'),n);gl.uniform1i(gl.getUniformLocation(p,'size'),this.size);gl.uniform1i(gl.getUniformLocation(p,'environmental'),Number(environmental));gl.uniform1i(gl.getUniformLocation(p,'screen'),Number(screen));gl.uniform1i(gl.getUniformLocation(p,'monochromeEdge'),Number(monochromeEdge));
 for(const [key,value] of Object.entries({exposure,divisor,pulse}))gl.uniform1f(gl.getUniformLocation(p,key),value);
 if(domains){
 const keys=bands.map(b=>b.ownerKey);this.previousLayerMap.fill(-1);this.previousLayerMap.set(remapDomainOwners(this.previousDomainKeys,keys));gl.uniform4iv(gl.getUniformLocation(p,'previousLayerMap[0]'),this.previousLayerMap);this.previousDomainKeys=keys;
 gl.bindFramebuffer(gl.FRAMEBUFFER,domains.rawFramebuffer);gl.drawArrays(gl.TRIANGLES,0,3);
 gl.bindFramebuffer(gl.FRAMEBUFFER,domains.resolvedFramebuffer);gl.useProgram(domains.clean);gl.drawArrays(gl.TRIANGLES,0,3);
 gl.bindFramebuffer(gl.FRAMEBUFFER,null);gl.useProgram(domains.shade);gl.drawArrays(gl.TRIANGLES,0,3);
 }else{gl.bindFramebuffer(gl.FRAMEBUFFER,null);gl.drawArrays(gl.TRIANGLES,0,3);}
 return gl.getError()===gl.NO_ERROR&&!gl.isContextLost();
 }
 destroy(){const d=this.domainTargets;if(d){[d.raw,d.resolved].forEach(t=>this.gl.deleteTexture(t));[d.rawFramebuffer,d.resolvedFramebuffer].forEach(f=>this.gl.deleteFramebuffer(f));[d.ownership,d.clean,d.shade].forEach(p=>this.gl.deleteProgram(p));this.domainTargets=null;}this.textures.forEach(t=>this.gl.deleteTexture(t));this.gl.deleteProgram(this.program);this.gl.getExtension('WEBGL_lose_context')?.loseContext();}
}
