import { configureNearestTexture, createFieldContext, createFullscreenProgram, domainCleanupFragment, domainShadeFragment, remapDomainOwners } from '../rendering/webgl-field';
import type { DspParameters } from './course';
import type { Emission } from './pressure-history';
import { emissionFrequencyColor, emissionFrequencyColorIndex, emissionFrequencyColorLut } from './pressure-domains';

export interface PressureGpuLayer {
 key: string;
 geometry: readonly [number,number,number,number];
 color: number;
 current?: { frequency:number; phase:number; amplitude:number; waveform:OscillatorType; attack:number; emittedHz:number; alignment:number; history:readonly Emission[] };
 microphone?: { rate:number; firstOffset:number; samples:Float32Array; level:number };
}
const MAX_LAYERS=64;
const waveformCode=(wave:OscillatorType)=>wave==='square'?1:wave==='sawtooth'?2:wave==='triangle'?3:0;
const wrapPhase=(phase:number)=>phase%(2*Math.PI);
const fragment=`#version 300 es
precision highp float;
precision highp int;
uniform highp sampler2D layerData, historyData, previousDomains;
uniform ivec4 previousLayerMap[16];
uniform int count, size, composition, colorMode, pulseMode;
uniform bool radial, historical, combined, screen, organicScreen, hard;
uniform float delayScale, gain, pulse, colorPulse, persistence;
out vec4 result;
const float TAU=6.283185307179586;
vec4 layer(int l,int col){return texelFetch(layerData,ivec2(col,l),0);}
vec4 dataAt(int i){int w=textureSize(historyData,0).x;return texelFetch(historyData,ivec2(i%w,i/w),0);}
vec3 unpackColor(float c){uint v=uint(c);return vec3(float((v>>16u)&255u),float((v>>8u)&255u),float(v&255u))/255.;}
float oscillator(float phase,int wave){
 if(wave==1)return sin(phase)>=0.?1.:-1.;
 if(wave==2){float cycles=phase/TAU;return 2.*(cycles-floor(cycles+.5));}
 if(wave==3)return 2./3.141592653589793*asin(clamp(sin(phase),-1.,1.));
 return sin(phase);
}
struct Sample{float value;float level;float attack;float color;bool emitted;};
Sample sampleSource(int l,float delay){
 vec4 m=layer(l,1),cur=layer(l,2),extra=layer(l,3);
 int start=int(m.y),n=int(m.z);float color=colorMode==2?extra.y:m.w;
 if(m.x>0.5){
  float position=(-delay-extra.w)*extra.z;int i=int(floor(position));
  if(i<0||i+1>=n)return Sample(0.,0.,0.,m.w,false);
  vec2 s=mix(dataAt(start+i).xy,dataAt(start+i+1).xy,fract(position));
  return Sample(s.x,layer(l,4).x*s.y,s.y,m.w,true);
 }
 if(!historical)return Sample(cur.z*oscillator(cur.y-TAU*cur.x*delay*delayScale,int(cur.w)),cur.z,cur.z>0.?extra.x:0.,color,cur.z>0.);
 float time=-abs(delay)*delayScale;
 int lo=0,hi=n;
 for(int step=0;step<23;step++){if(lo>=hi)break;int mid=(lo+hi)/2;if(dataAt(start+mid*2).x<=time)lo=mid+1;else hi=mid;}
 if(lo==0)return Sample(0.,0.,0.,color,false);
 vec4 a=dataAt(start+(lo-1)*2),b=dataAt(start+(lo-1)*2+1);
 float attack=b.z>0.?clamp((time-b.y)/b.z,0.,1.):1.;
 float amp=a.z*attack;
 if(colorMode==2)color=b.w;
 return Sample(amp*oscillator(a.w+TAU*a.y*(time-a.x),int(b.x)),amp,a.z>0.?attack:0.,color,a.z>0.);
}
float signedDelay(int l,vec2 xy){vec4 g=layer(l,0);vec2 d=xy-g.xy;return (radial?length(d):dot(d,g.zw)+.7071067811865476)*(12./343.);}
float modulate(float v){v=clamp(v*gain,-1.,1.);if(pulseMode==1)return sign(v)*(1.-pow(1.-abs(v),1.+pulse));if(pulseMode==2)return clamp(v*(1.+pulse),-1.,1.);return v;}
vec3 spectral(float v){vec3 stops[5]=vec3[5](vec3(5,9,25),vec3(25,35,100),vec3(20,135,170),vec3(225,185,70),vec3(255,225,135));float pos=clamp(v,0.,1.)*.999999*4.;int i=int(pos);return floor(mix(stops[i],stops[i+1],fract(pos))+.5)/255.;}
void main(){
 vec2 xy=vec2(gl_FragCoord.x,float(size)-gl_FragCoord.y)/float(size);
 float sum=0.,maxAttack=0.,weight=0.;vec3 weighted=vec3(0.),composite=vec3(screen?0.:1.);
 #ifdef DOMAINS
 int old=int(texelFetch(previousDomains,ivec2(gl_FragCoord.xy),0).x)-1;
 int prior=old>=0&&old<64?previousLayerMap[old/4][old%4]:-1;
 float best=0.,priorScore=0.;vec4 owner=vec4(0.,0.,-1.,0.),previous=owner;
 #endif
 for(int l=0;l<64;l++){if(l>=count)break;
  float delay=signedDelay(l,xy);Sample s=sampleSource(l,delay);
  #ifdef DOMAINS
   float phase=s.level>0.?clamp(s.value/s.level,-1.,1.):0.;
   float score=s.level*(.7+.3*abs(phase));
   vec4 candidate=vec4(float(l+1),s.color,phase,s.attack);
   if(score>best){best=score;owner=candidate;}
   if(l==prior){priorScore=score;previous=candidate;}
  #else
   if(combined){
    if(historical&&layer(l,1).x<.5&&!s.emitted){s.value=0.;s.attack=0.;}
    else{float value=0.,attack=0.;for(int j=0;j<64;j++){if(j>=count)break;Sample other=sampleSource(j,delay);value+=other.value;attack=max(attack,other.attack);}s.value=value;s.attack=attack;}
   }
   sum+=s.value;maxAttack=max(maxAttack,s.attack);
   vec3 rgb=unpackColor(s.color);
   if(composition==0){
    float signedValue=clamp(modulate(s.value)*(1.+colorPulse),-1.,1.);
    float intensity=(signedValue+1.)*.5;
    vec3 tint=colorMode==0?vec3(intensity):floor((intensity<.5?mix(rgb*.15,rgb,intensity*2.):mix(rgb,rgb+(1.-rgb)*.85,(intensity-.5)*2.))*255.+.5)/255.;
    composite=screen?1.-(1.-composite)*(1.-tint):composite*tint;
   }else if(composition==1){float w=max(0.,s.value*gain);weighted+=w*rgb;weight+=w;}
   else {float w=abs(s.value);weighted+=w*rgb;weight+=w;}
  #endif
 }
 #ifdef DOMAINS
 result=priorScore>0.&&priorScore>=best*(1.-persistence)?previous:owner;
 #else
 if(composition==0){result=vec4(composite,1.);return;}
 if(hard&&composition==2&&colorMode==0){
  float gradient=.7*(abs(dFdx(sum))+abs(dFdy(sum)));
  float u=gradient==0.?(sum>=0.?1.:0.):clamp(.5+sum/gradient,0.,1.);
  result=vec4(vec3(mix(1.,u*u*(3.-2.*u),maxAttack)),1.);return;
 }
 float n=modulate(sum);
 if(composition==1){float strength=clamp(max(0.,n)*(1.+colorPulse),0.,1.);vec3 color=weight>0.?weighted/weight:vec3(0.);result=vec4(organicScreen?strength*color:1.-strength*(1.-color),1.);}
 else{vec3 color=colorMode==0?vec3(.5+.5*n):colorMode==2?(weight>0.?(n<0.?weighted/weight*(1.+n):mix(weighted/weight,vec3(1.),n)):vec3(.5)):spectral(.5+.5*n);result=vec4(color,1.);}
 #endif
}`;
/** Keep the GLSL version directive on its own physical line. */
export function pressureDomainFragmentSource(){
 return fragment.replace('#version 300 es',`#version 300 es
#define DOMAINS`);
}
type Targets={ownership:WebGLProgram;cleanup:WebGLProgram;shade:WebGLProgram;raw:WebGLFramebuffer;resolved:WebGLFramebuffer};
export class WorkshopPressureGpu {
 readonly canvas=document.createElement('canvas');
 private gl:WebGL2RenderingContext;
 private programs:WebGLProgram[]=[];
 private textures:WebGLTexture[]=[];
 private framebuffers:WebGLFramebuffer[]=[];
 private program:WebGLProgram;
 private targets:Targets|null=null;
 private priorKeys:string[]=[];
 private layerMap=new Int32Array(MAX_LAYERS);
 private atlas=new Float32Array(0);
 private atlasWidth=1024;
 private atlasHeight=0;
 constructor(private size:number) {
  this.gl=createFieldContext(this.canvas,size);
  try {this.program=this.makeProgram(fragment);this.makeTexture(0);this.makeTexture(1);}
  catch(error){this.destroy();throw error;}
 }
 private makeProgram(source:string){const p=createFullscreenProgram(this.gl,source);this.programs.push(p);return p;}
 private makeTexture(unit:number){const gl=this.gl,t=gl.createTexture();if(!t)throw Error('Texture allocation failed');this.textures.push(t);gl.activeTexture(gl.TEXTURE0+unit);gl.bindTexture(gl.TEXTURE_2D,t);configureNearestTexture(gl,gl.TEXTURE_2D);return t;}
 private makeTarget(unit:number){
  const gl=this.gl,t=this.makeTexture(unit),fb=gl.createFramebuffer();if(!fb)throw Error('Framebuffer allocation failed');this.framebuffers.push(fb);
  gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA16F,this.size,this.size,0,gl.RGBA,gl.HALF_FLOAT,null);
  gl.bindFramebuffer(gl.FRAMEBUFFER,fb);gl.framebufferTexture2D(gl.FRAMEBUFFER,gl.COLOR_ATTACHMENT0,gl.TEXTURE_2D,t,0);
  if(gl.checkFramebufferStatus(gl.FRAMEBUFFER)!==gl.FRAMEBUFFER_COMPLETE)throw Error('Pressure Domains framebuffer unavailable');
  gl.clearBufferfv(gl.COLOR,0,new Float32Array([0,0,-1,0]));return fb;
 }
 private prepareTargets(){
  if(this.targets)return this.targets;const gl=this.gl;
  if(!gl.getExtension('EXT_color_buffer_float')&&!gl.getExtension('EXT_color_buffer_half_float'))throw Error('Pressure Domains requires renderable half-float textures');
  try{this.targets={ownership:this.makeProgram(pressureDomainFragmentSource()),cleanup:this.makeProgram(domainCleanupFragment),shade:this.makeProgram(domainShadeFragment),raw:this.makeTarget(2),resolved:this.makeTarget(3)};this.makeTexture(4);return this.targets;}
  finally{gl.bindFramebuffer(gl.FRAMEBUFFER,null);}
 }
 render(layers:PressureGpuLayer[],p:DspParameters,elapsed:number,delayScale:number,pulseEnvelope:number){
  const gl=this.gl,count=layers.length;
  if(count>MAX_LAYERS)throw Error(`Pressure GPU layer limit ${MAX_LAYERS} exceeded (${count})`);
  if(gl.isContextLost())throw Error('Pressure GPU context lost before draw');
  const domains=p.pressureComposition==='domains'?this.prepareTargets():null,program=domains?.ownership??this.program;
  const texels=layers.reduce((n,l)=>n+(l.microphone?l.microphone.samples.length/2:(l.current?.history.length??0)*2),0);
  const height=Math.max(1,Math.ceil(texels/this.atlasWidth));
  if(height>gl.getParameter(gl.MAX_TEXTURE_SIZE))throw Error(`Pressure history atlas exceeds GPU texture size (${this.atlasWidth}x${height})`);
  if(this.atlas.length!==height*this.atlasWidth*4)this.atlas=new Float32Array(height*this.atlasWidth*4);
  const metadata=new Float32Array(Math.max(1,count)*20);let cursor=0;
  const emissionColor=domains?emissionFrequencyColorIndex:emissionFrequencyColor;
  layers.forEach((l,i)=>{
   const base=i*20,osc=l.current,mic=l.microphone;
   metadata.set(l.geometry,base);
   metadata.set([Number(!!mic),cursor,mic?mic.samples.length/2:osc?.history.length??0,domains?1024+i:l.color],base+4);
   if(osc){
    metadata.set([osc.frequency,wrapPhase(osc.phase+2*Math.PI*osc.frequency*(elapsed-osc.alignment)),osc.amplitude,waveformCode(osc.waveform)],base+8);
    metadata.set([osc.attack,emissionColor(osc.emittedHz),0,0],base+12);
    for(const e of osc.history){
     this.atlas.set([e.time-elapsed,e.frequency,e.amplitude,wrapPhase(e.phase-2*Math.PI*e.frequency*osc.alignment),waveformCode(e.waveform),e.onsetTime-elapsed,e.onsetDuration,emissionColor(e.emittedHz)],cursor*4);cursor+=2;
    }
   }else if(mic){
    metadata.set([0,0,mic.rate,mic.firstOffset],base+12);metadata[base+16]=mic.level;
    for(let j=0;j<mic.samples.length;j+=2){this.atlas[cursor*4]=mic.samples[j];this.atlas[cursor*4+1]=mic.samples[j+1];cursor++;}
   }
  });
  gl.activeTexture(gl.TEXTURE0);gl.bindTexture(gl.TEXTURE_2D,this.textures[0]);gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA32F,5,Math.max(1,count),0,gl.RGBA,gl.FLOAT,metadata);
  gl.activeTexture(gl.TEXTURE1);gl.bindTexture(gl.TEXTURE_2D,this.textures[1]);
  if(this.atlasHeight!==height){gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA32F,this.atlasWidth,height,0,gl.RGBA,gl.FLOAT,this.atlas);this.atlasHeight=height;}
  else gl.texSubImage2D(gl.TEXTURE_2D,0,0,0,this.atlasWidth,height,gl.RGBA,gl.FLOAT,this.atlas);
  gl.useProgram(program);
  const ints={layerData:0,historyData:1,previousDomains:3,count,size:this.size,composition:p.pressureComposition==='separated'?0:p.pressureComposition==='organic'?1:2,colorMode:p.pressureLayerColor==='mono'?0:p.pressureLayerColor==='source'?1:2,pulseMode:p.rmsPulse==='thickness'?1:p.rmsPulse==='opacity'?2:0,radial:Number(p.waveGeometry==='radial'),historical:Number(p.pressurePropagation==='historical'),combined:Number(p.layerSource==='combined'&&count>1),screen:Number(p.rgbBlend==='screen'),organicScreen:Number(p.rgbBlend==='screen'&&(p.pressureLayerColor==='mono'||p.palette!=='mono')),hard:Number(p.pressureTone==='zero-crossing')};
  for(const [key,value] of Object.entries(ints))gl.uniform1i(gl.getUniformLocation(program,key),value);
  for(const [key,value] of Object.entries({delayScale,gain:Math.pow(10,p.exposure/40),pulse:pulseEnvelope*p.rmsPulseDepth,colorPulse:p.rmsLuminosity?pulseEnvelope*p.colorPulseDepth:0,persistence:p.pressureDomainPersistence/100}))gl.uniform1f(gl.getUniformLocation(program,key),value);
  if(domains){
   const palette=new Uint8Array((1024+count)*4);
   const writeColor=(i:number,color:number)=>{palette[i*4]=color>>16;palette[i*4+1]=color>>8&255;palette[i*4+2]=color&255;palette[i*4+3]=255;};
   emissionFrequencyColorLut.forEach((color,i)=>writeColor(i,color));layers.forEach((layer,i)=>writeColor(1024+i,layer.color));
   gl.activeTexture(gl.TEXTURE4);gl.bindTexture(gl.TEXTURE_2D,this.textures[4]);gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA8,1024+count,1,0,gl.RGBA,gl.UNSIGNED_BYTE,palette);
   const keys=layers.map(l=>l.key);this.layerMap.fill(-1);this.layerMap.set(remapDomainOwners(this.priorKeys,keys));this.priorKeys=keys;gl.uniform4iv(gl.getUniformLocation(program,'previousLayerMap[0]'),this.layerMap);
   gl.bindFramebuffer(gl.FRAMEBUFFER,domains.raw);gl.drawArrays(gl.TRIANGLES,0,3);
   gl.bindFramebuffer(gl.FRAMEBUFFER,domains.resolved);gl.useProgram(domains.cleanup);gl.uniform1i(gl.getUniformLocation(domains.cleanup,'domains'),2);gl.uniform1i(gl.getUniformLocation(domains.cleanup,'cleanupEnabled'),Number(p.pressureDomainCleanup));gl.drawArrays(gl.TRIANGLES,0,3);
   gl.bindFramebuffer(gl.FRAMEBUFFER,null);gl.useProgram(domains.shade);gl.uniform1i(gl.getUniformLocation(domains.shade,'domains'),3);gl.uniform1i(gl.getUniformLocation(domains.shade,'palette'),4);gl.uniform1i(gl.getUniformLocation(domains.shade,'hard'),Number(p.pressureTone==='zero-crossing'));gl.uniform1f(gl.getUniformLocation(domains.shade,'softening'),p.pressureDomainSoftening/100);gl.drawArrays(gl.TRIANGLES,0,3);
  }else{this.priorKeys=[];gl.bindFramebuffer(gl.FRAMEBUFFER,null);gl.drawArrays(gl.TRIANGLES,0,3);}
  const error=gl.getError();
  if(gl.isContextLost())throw Error('Pressure GPU context lost during draw');
  if(error!==gl.NO_ERROR)throw Error(`Pressure GPU WebGL error 0x${error.toString(16)} (${this.size}x${this.size}, ${count} layers, atlas ${this.atlasWidth}x${height})`);
  return true;
 }
 destroy(){
  const gl=this.gl;this.programs.forEach(x=>gl.deleteProgram(x));this.textures.forEach(x=>gl.deleteTexture(x));this.framebuffers.forEach(x=>gl.deleteFramebuffer(x));gl.getExtension('WEBGL_lose_context')?.loseContext();
 }
}
