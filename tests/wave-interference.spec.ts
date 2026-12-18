import {expect,test,type Page,type WebSocketRoute} from '@playwright/test';
import {queryPlaneResolution,validatePlaneResolution,cpuPlaneResolution} from '../src/lib/plane-resolution';
import {decodeWaveState,encodeWaveState,rendererParameters,waveDefaults,wavePresets} from '../src/lib/wave-interference/state';import {analysisDeltaSeconds,fftReferenceBands,fftRelativeBands,waveAnalysisFrame,wavePrehistory,waveFrontCoverage} from '../src/lib/wave-interference/renderer';

test('stress raster is explicit, GPU-only and not a saved resolution',()=>{
 expect(queryPlaneResolution(new URLSearchParams('renderer=webgl&benchmark=1&resolution=3840'))).toBe(3840);
 expect(queryPlaneResolution(new URLSearchParams('renderer=webgl&resolution=3840'))).toBe(0);
 expect(queryPlaneResolution(new URLSearchParams('renderer=cpu&benchmark=1&resolution=3840'))).toBe(0);
 expect(queryPlaneResolution(new URLSearchParams('renderer=webgl&benchmark=1&resolution=2160'))).toBe(2160);
 expect(validatePlaneResolution(3840)).toBe(0);
 expect(cpuPlaneResolution(3840)).toBe(720);
});

async function installMocks(page:Page){await page.addInitScript(()=>{
 const metrics={contexts:0,streams:0,trackStops:0,splitterOutputs:[] as number[],constraints:null as MediaStreamConstraints|null};
 class Param{value=0;setTargetAtTime(value:number){this.value=value}}
 class Node{connect(...args:unknown[]){if(args.length>1)metrics.splitterOutputs.push(Number(args[1]));return this}disconnect(){}}
 class Analyser extends Node{fftSize=2048;smoothingTimeConstant=0;minDecibels=-120;maxDecibels=0;get frequencyBinCount(){return this.fftSize/2}getFloatFrequencyData(values:Float32Array){for(let index=0;index<values.length;index++)values[index]=Math.max(-100,-18-4*Math.abs(index-5),-24-1.5*Math.abs(index-43),-28-.5*Math.abs(index-171))}getFloatTimeDomainData(values:Float32Array){for(let index=0;index<values.length;index++)values[index]=.1*Math.sin(index*.1)}}
 class Context{state:AudioContextState='suspended';sampleRate=48000;currentTime=0;destination=new Node();constructor(){metrics.contexts++}createGain(){const node=new Node() as Node&{gain:Param};node.gain=new Param();return node}createOscillator(){const node=new Node() as Node&{frequency:Param;type:OscillatorType;start:()=>void;stop:()=>void};node.frequency=new Param();node.type='sine';node.start=()=>{};node.stop=()=>{};return node}createBiquadFilter(){const node=new Node() as Node&{frequency:Param;Q:Param;type:BiquadFilterType};node.frequency=new Param();node.Q=new Param();node.type='lowpass';return node}createAnalyser(){return new Analyser()}createMediaStreamSource(){return new Node()}createChannelSplitter(){return new Node()}async resume(){this.state='running'}async close(){this.state='closed'}}
 const inputs=new Map(),midiInput={id:'dj2go2',name:'DJ2GO2',manufacturer:'Numark',type:'input',state:'connected',connection:'open',onmidimessage:null as ((event:{data:Uint8Array})=>void)|null};inputs.set(midiInput.id,midiInput);
 Object.defineProperty(window,'AudioContext',{value:Context});
 Object.defineProperty(navigator,'mediaDevices',{value:{enumerateDevices:async()=>[{kind:'audioinput',deviceId:'umc1820',groupId:'usb',label:'UMC1820'}],getUserMedia:async(constraints:MediaStreamConstraints)=>{metrics.streams++;metrics.constraints=constraints;return{getTracks:()=>[{stop(){metrics.trackStops++}}]}}}});
 Object.defineProperty(navigator,'requestMIDIAccess',{value:async()=>({inputs,outputs:new Map(),sysexEnabled:false,onstatechange:null})});
 Object.assign(window,{__waveMetrics:metrics,__emitMidi:(data:number[])=>midiInput.onmidimessage?.({data:new Uint8Array(data)})});
})}
const emit=(page:Page,data:number[])=>page.evaluate(data=>(window as typeof window&{__emitMidi:(data:number[])=>void}).__emitMidi(data),data);


test('FFT reference bands sample logarithmic centers exactly and use timestamp deltas',()=>{const sampleRate=48000,fftSize=2048,binHz=sampleRate/fftSize,ramp=Float32Array.from({length:fftSize/2},(_,index)=>-120+index*.125),frame={sequence:1,timestamp:0,sampleRate,fftSize,fftBinsDb:ramp,rms:.1},bands=fftReferenceBands(frame);for(let index=0;index<64;index++){const center=60*Math.pow(100,index/63),position=center/binHz,left=Math.floor(position),fraction=position-left;expect(bands[index]).toBeCloseTo(ramp[left]*(1-fraction)+ramp[left+1]*fraction,5);}for(const frequency of [100,1000,4000]){const position=frequency/binHz,bins=Float32Array.from({length:fftSize/2},(_,index)=>-18-3*Math.abs(index-position));const values=fftReferenceBands({...frame,fftBinsDb:bins}),peak=values.reduce((best,value,index)=>value>values[best]?index:best,0),expected=Math.round(Math.log(frequency/60)/Math.log(100)*63);expect(Math.abs(peak-expected)).toBeLessThanOrEqual(1);}expect(analysisDeltaSeconds(1000,null)).toBe(.05);expect(analysisDeltaSeconds(1057,1000)).toBeCloseTo(.057);expect(analysisDeltaSeconds(1000,1000)).toBe(.001);expect(analysisDeltaSeconds(2000,1000)).toBe(.5);const full={...frame,timestamp:2,fftBandsDb:new Float32Array(256),waveform:new Float32Array(2048),microphoneWaveform:new Float32Array(2048),microphoneSamples:new Float32Array(128)};expect(Object.keys(waveAnalysisFrame(full))).toEqual(['sequence','timestamp','sampleRate','fftSize','fftBinsDb','rms','analysisDurationMs']);const flat=new Float32Array(64).fill(-60);expect([...fftRelativeBands(flat)]).toEqual(new Array(64).fill(0));flat[31]=-20;const relative=fftRelativeBands(flat);expect(relative[31]).toBe(1);expect(relative.every(value=>Number.isFinite(value)&&value>=0&&value<=1)).toBe(true);});
test('state validation, four presets, and supported renderer modes stay bounded',()=>{expect(wavePresets.map(item=>item.name)).toEqual(['FFT Lines','FFT Rings','Plane Lines','Plane Rings']);expect(waveDefaults).toMatchObject({spectrum:'raw',xSpacing:0,ySpacing:0});expect(wavePresets[0].state).toMatchObject({visualization:'fft',spectrum:'raw',geometry:'lines',arrangement:'line',layers:8,xSpacing:0,ySpacing:0,exposure:40,blend:'multiply'});expect(wavePresets[1].state).toMatchObject({visualization:'fft',spectrum:'raw',geometry:'rings',arrangement:'line',layers:3,xSpacing:125,ySpacing:0,exposure:25,blend:'multiply'});expect(decodeWaveState(encodeWaveState({...waveDefaults,layers:8,xSpacing:125,ySpacing:-35,angleOffset:20}))).toMatchObject({layers:8,xSpacing:125,ySpacing:-35,angleOffset:20});expect(decodeWaveState('bad')).toEqual(waveDefaults);expect(rendererParameters({...waveDefaults,visualization:'fft',geometry:'lines'})).toMatchObject({mode:'stripes',waveGeometry:'linear'});expect(rendererParameters({...waveDefaults,visualization:'plane',geometry:'rings'})).toMatchObject({mode:'pressure',waveGeometry:'radial',layerLayout:'circle'});const migrated=decodeWaveState(btoa(encodeURIComponent(JSON.stringify({visualization:'plane',geometry:'lines',layers:3,spacing:80,xSpacing:120,ySpacing:0,circleRadius:400,blend:'screen',exposure:25,persistence:0}))));expect(migrated).toMatchObject({arrangement:'line',planeAngleOffset:45});expect(migrated.xSpacing).toBeCloseTo(126.6666667);expect(migrated.ySpacing).toBeCloseTo(126.6666667);expect(rendererParameters({...waveDefaults,geometry:'rings',arrangement:'line'})).toMatchObject({waveGeometry:'radial',layerLayout:'line'})});

test('fresh Wave Interference pages use the Electric Sea exhibition defaults',async({page})=>{await page.routeWebSocket('wss://rf.postoccupancy.com',()=>{});await page.goto('/instruments/wave-interference');await expect(page.getByRole('combobox',{name:'Input',exact:true})).toHaveText('Electric Sea');await expect(page.getByRole('slider',{name:'Base Note'})).toHaveAttribute('aria-valuenow','10');await expect(page.getByRole('slider',{name:'Pitch Span'})).toHaveAttribute('aria-valuenow','60');await expect(page.getByRole('slider',{name:'Maximum Voices'})).toHaveAttribute('aria-valuenow','4');await expect(page.getByRole('combobox',{name:'Visualization'})).toHaveText('Plane Waves');await expect(page.getByRole('combobox',{name:'Spectrum'})).toHaveText('Raw');await expect(page.getByRole('combobox',{name:'Wave geometry'})).toHaveText('Rings');await expect(page.getByRole('combobox',{name:'Source arrangement'})).toHaveText('Circle');await expect(page.getByRole('combobox',{name:'Blend'})).toHaveText('Color Domains')});

test('black and white edge state round trips and renders a crisp monochrome pressure boundary',async({page})=>{
 expect(decodeWaveState(encodeWaveState({...waveDefaults,visualization:'plane',blend:'edge'}))).toMatchObject({visualization:'plane',blend:'edge'});
 await installMocks(page);await page.goto('/instruments/wave-interference');await page.getByRole('button',{name:'Show comments'}).click();await page.getByRole('button',{name:'Plane Lines'}).click();await page.getByRole('button',{name:'Start audio'}).click();await page.getByRole('combobox',{name:'Blend'}).click();await page.getByRole('option',{name:'B&W Edge'}).click();await page.waitForTimeout(800);
 const pixels=await page.getByLabel('Wave Interference visualization').evaluate(node=>{const canvas=node as HTMLCanvasElement,context=canvas.getContext('2d')!,side=Math.min(canvas.width,canvas.height),left=Math.floor((canvas.width-side)/2),top=Math.floor((canvas.height-side)/2),data=context.getImageData(left,top,side,side).data;let dark=0,light=0,middle=0,chromatic=0;for(let index=0;index<data.length;index+=16){const r=data[index],g=data[index+1],b=data[index+2];if(Math.max(r,g,b)-Math.min(r,g,b)>2)chromatic++;if(r<16)dark++;else if(r>239)light++;else middle++;}return{dark,light,middle,chromatic}});
 expect(pixels.chromatic).toBeLessThan(200);expect(pixels.dark).toBeGreaterThan(100);expect(pixels.light).toBeGreaterThan(100);expect(pixels.middle).toBeLessThan((pixels.dark+pixels.light)*.2);
});

test('controller uses one persistent canvas, selected microphone channel, and local presets',async({page})=>{await installMocks(page);await page.goto('/instruments/wave-interference');await page.getByRole('button',{name:'Show comments'}).click();const canvas=page.locator('canvas');await expect(canvas).toBeVisible();await canvas.evaluate(node=>{(node as HTMLCanvasElement&{token?:string}).token='persistent'});await expect(page.getByRole('button',{name:'FFT Rings'})).toBeVisible();await page.getByRole('button',{name:'Plane Lines'}).click();await expect(page.getByText('Visualization',{exact:true}).locator('..').getByRole('combobox')).toHaveText('Plane Waves');await expect(page.getByText('Blend',{exact:true}).locator('..').getByRole('combobox')).toHaveText('Screen');await expect(page.getByLabel('RMS luminosity')).toBeChecked();await expect(page.getByText('Wave geometry',{exact:true}).locator('..').getByRole('combobox')).toHaveText('Lines');await expect(page.getByRole('combobox',{name:'Spectrum'})).toHaveText('Raw');expect(await canvas.evaluate(node=>(node as HTMLCanvasElement&{token?:string}).token)).toBe('persistent');await page.getByText('Device',{exact:true}).locator('..').getByRole('combobox').click();await page.getByRole('option',{name:'UMC1820'}).click();await page.getByText('Input channel',{exact:true}).locator('..').getByRole('combobox').click();await page.getByRole('option',{name:'Channel 3'}).click();await page.getByRole('button',{name:'Start audio'}).click();await expect(page.getByText(/Audio active: UMC1820, channel 3/)).toBeVisible();await expect.poll(async()=>page.evaluate(()=>(window as typeof window&{__waveMetrics:{streams:number}}).__waveMetrics.streams)).toBe(1);const metrics=await page.evaluate(()=>(window as typeof window&{__waveMetrics:{constraints:MediaStreamConstraints;splitterOutputs:number[]}}).__waveMetrics);expect(metrics.constraints.audio).toMatchObject({deviceId:{exact:'umc1820'}});expect(metrics.splitterOutputs).toContain(2);await expect(page.getByLabel('Input level')).toBeVisible()});

test('MIDI learn supports spectrum, preset cycling, arrangement-aware spacing, persistence, and removal',async({page})=>{const consoleErrors:string[]=[];page.on('console',message=>{if(message.type()==='error')consoleErrors.push(message.text())});await installMocks(page);await page.goto('/instruments/wave-interference');await page.getByRole('button',{name:'Show comments'}).click();await page.getByRole('button',{name:'FFT Lines'}).click();await page.getByRole('button',{name:'Enable MIDI input'}).click();await expect(page.getByText(/MIDI ready/)).toBeVisible();
 const spacingRow=page.getByText('Source spacing',{exact:true}).locator('..');await spacingRow.getByRole('button',{name:'Learn'}).click();await emit(page,[0xB1,10,64]);await spacingRow.getByRole('combobox').click();await page.getByRole('option',{name:'Relative 1/127'}).click();await emit(page,[0xB1,10,1]);await expect(page.getByRole('slider',{name:'X spacing'})).toHaveAttribute('aria-valuenow','5');await expect(page.getByRole('slider',{name:'Y spacing'})).toHaveAttribute('aria-valuenow','5');
 const arrangementRow=page.getByText('Source arrangement',{exact:true}).last().locator('..');await arrangementRow.getByRole('button',{name:'Learn'}).click();await emit(page,[0x92,41,100]);await emit(page,[0x92,41,100]);await expect(page.getByRole('combobox',{name:'Source arrangement'})).toHaveText('Circle');const radius=Number(await page.getByRole('slider',{name:'Circle radius'}).getAttribute('aria-valuenow'));await emit(page,[0xB1,10,1]);await expect(page.getByRole('slider',{name:'Circle radius'})).toHaveAttribute('aria-valuenow',String(radius+5));
 const spectrumRow=page.getByText('Spectrum',{exact:true}).last().locator('..');await spectrumRow.getByRole('button',{name:'Learn'}).click();await emit(page,[0x92,42,100]);await emit(page,[0x92,42,100]);await expect(page.getByRole('combobox',{name:'Spectrum'})).toHaveText('Relative');await emit(page,[0x82,42,64]);await expect(page.getByRole('combobox',{name:'Spectrum'})).toHaveText('Relative');
 await page.getByRole('slider',{name:'Exposure'}).fill('50');const presetRow=page.getByText('Presets',{exact:true}).locator('..');await presetRow.getByRole('button',{name:'Learn'}).click();await emit(page,[0xB2,43,64]);await emit(page,[0xB2,43,90]);await expect(page.getByRole('combobox',{name:'Visualization'})).toHaveText('Plane Waves');await expect(page.getByRole('slider',{name:'Exposure'})).toHaveAttribute('aria-valuenow','25');await expect(page.getByRole('combobox',{name:'Source arrangement'})).toHaveText('Line');await expect(page.getByRole('slider',{name:'X spacing'})).toHaveAttribute('aria-valuenow','0');
 await page.getByLabel('Remove preset MIDI mapping').click();await expect(page.getByLabel('Remove preset MIDI mapping')).toBeDisabled();await page.evaluate(()=>{for(let index=0;index<700;index++)(window as typeof window&{__emitMidi:(data:number[])=>void}).__emitMidi([0xB0,99,index%128])});await expect(page.locator('[aria-label="MIDI event monitor"] > div')).toHaveCount(8);expect(consoleErrors.filter(message=>message.includes('same key'))).toEqual([]);await page.reload();await page.getByRole('button',{name:'Enable MIDI input'}).click();await expect(page.getByText('Controller',{exact:true}).locator('..').getByRole('combobox')).toHaveText('DJ2GO2');await page.getByRole('button',{name:'Clear all mappings'}).click();await page.reload();await page.getByRole('button',{name:'Enable MIDI input'}).click();await expect(page.getByLabel('Remove spectrum MIDI mapping')).toBeDisabled();await expect(page.getByRole('button',{name:'Clear all mappings'})).toBeDisabled()});

test('MIDI learn directly controls Electric Sea Base Note and Pitch Span',async({page})=>{await installMocks(page);await page.goto('/instruments/wave-interference');await page.getByRole('combobox',{name:'Input',exact:true}).click();await page.getByRole('option',{name:'Electric Sea'}).click();await page.getByRole('button',{name:'Enable MIDI input'}).click();await expect(page.getByText(/MIDI ready/)).toBeVisible();const baseRow=page.getByLabel('Remove baseNote MIDI mapping').locator('..'),spanRow=page.getByLabel('Remove pitchSpan MIDI mapping').locator('..');await baseRow.getByRole('button',{name:'Learn'}).click();await emit(page,[0xB0,20,64]);await emit(page,[0xB0,20,72]);await expect(page.getByRole('slider',{name:'Base Note'})).toHaveAttribute('aria-valuenow','72');await spanRow.getByRole('button',{name:'Learn'}).click();await emit(page,[0xB0,21,64]);await spanRow.getByRole('combobox').click();await page.getByRole('option',{name:'Relative 1/127'}).click();await emit(page,[0xB0,21,1]);await expect(page.getByRole('slider',{name:'Pitch Span'})).toHaveAttribute('aria-valuenow','61');await emit(page,[0xB0,21,127]);await expect(page.getByRole('slider',{name:'Pitch Span'})).toHaveAttribute('aria-valuenow','60')});

test('fixed original rasters render all four configurations and both plane blends from microphone bands',async({page})=>{await installMocks(page);await page.goto('/instruments/wave-interference?resolution=360');await page.getByRole('button',{name:'Show comments'}).click();await page.getByRole('combobox',{name:'Input',exact:true}).click();await page.getByRole('option',{name:'Audio Input',exact:true}).click();await page.getByRole('button',{name:'Start audio'}).click();const canvas=page.getByLabel('Wave Interference visualization'),checksum=()=>canvas.evaluate(node=>{const context=(node as HTMLCanvasElement).getContext('2d')!,data=context.getImageData(0,0,(node as HTMLCanvasElement).width,(node as HTMLCanvasElement).height).data;let hash=2166136261;for(let index=0;index<data.length;index+=97)hash=Math.imul(hash^data[index],16777619);return hash>>>0});const results:number[]=[];for(const preset of ['FFT Lines','FFT Rings','Plane Lines','Plane Rings']){await page.getByRole('button',{name:preset}).click();await page.waitForTimeout(preset.startsWith('Plane')?1000:120);results.push(await checksum());await expect(canvas).toHaveAttribute('data-internal-raster',preset.startsWith('FFT')?'256x256':'360x360');await expect(canvas).toHaveAttribute('data-waveform-reserved','false')}expect(new Set(results).size).toBe(4);await expect(canvas).toHaveAttribute('data-layer-directions','45,165,285');await expect(canvas).toHaveAttribute('data-plane-mode','pressure-sum');const blend=page.getByText('Blend',{exact:true}).locator('..').getByRole('combobox');await blend.click();await page.getByRole('option',{name:'Multiply'}).click();await page.waitForTimeout(100);const multiply=await checksum();await blend.click();await page.getByRole('option',{name:'Screen'}).click();await page.waitForTimeout(100);expect(await checksum()).not.toBe(multiply);expect(Number(await canvas.getAttribute('data-render-ms'))).toBeGreaterThan(0);expect(Number(await canvas.getAttribute('data-presentation-frame-interval-ms'))).toBeGreaterThan(0)});

test('all visualization, geometry, and source-arrangement combinations render independently',async({page})=>{test.setTimeout(90000);await installMocks(page);await page.goto('/instruments/wave-interference');await page.getByRole('combobox',{name:'Input',exact:true}).click();await page.getByRole('option',{name:'Audio Input',exact:true}).click();await page.getByRole('button',{name:'Start audio'}).click();const canvas=page.getByLabel('Wave Interference visualization'),select=async(label:string,option:string)=>{await page.getByRole('combobox',{name:label,exact:true}).click();await page.getByRole('option',{name:option,exact:true}).click()},checksum=()=>canvas.evaluate(node=>{const data=(node as HTMLCanvasElement).getContext('2d')!.getImageData(0,0,(node as HTMLCanvasElement).width,(node as HTMLCanvasElement).height).data;let hash=2166136261;for(let index=0;index<data.length;index+=97)hash=Math.imul(hash^data[index],16777619);return hash>>>0}),results=new Map<string,number>();for(const [visualization,visualLabel] of [['fft','FFT'],['plane','Plane Waves']] as const){await select('Visualization',visualLabel);for(const [geometry,geometryLabel] of [['lines','Lines'],['rings','Rings']] as const){await select('Wave geometry',geometryLabel);for(const [arrangement,arrangementLabel] of [['line','Line'],['circle','Circle']] as const){await select('Source arrangement',arrangementLabel);await page.waitForTimeout(visualization==='plane'?500:100);await expect(canvas).toHaveAttribute('data-source-arrangement',arrangement);const key=`${visualization}-${geometry}-${arrangement}`,hash=await checksum(),contrast=await canvas.evaluate(node=>{const data=(node as HTMLCanvasElement).getContext('2d')!.getImageData(0,0,(node as HTMLCanvasElement).width,(node as HTMLCanvasElement).height).data;let sum=0,sum2=0,count=0;for(let index=0;index<data.length;index+=16){const value=(data[index]+data[index+1]+data[index+2])/3;sum+=value;sum2+=value*value;count++}return Math.sqrt(Math.max(0,sum2/count-(sum/count)**2))});expect(contrast,key).toBeGreaterThan(2);results.set(key,hash)}}}expect(results.size).toBe(8);for(const visualization of ['fft','plane'])for(const geometry of ['lines','rings'])expect(results.get(`${visualization}-${geometry}-line`)).not.toBe(results.get(`${visualization}-${geometry}-circle`));await select('Visualization','FFT');await select('Wave geometry','Rings');await select('Source arrangement','Line');await page.getByRole('slider',{name:'X spacing'}).fill('125');await page.waitForTimeout(100);const unrotated=await checksum();await page.getByRole('slider',{name:'Angle offset'}).fill('45');await page.waitForTimeout(100);expect(await checksum()).not.toBe(unrotated);await select('Visualization','Plane Waves');await select('Wave geometry','Lines');await select('Source arrangement','Circle');await expect(page.getByRole('combobox',{name:'Spectrum'})).toBeVisible();await page.getByRole('combobox',{name:'Spectrum'}).click();await page.getByRole('option',{name:'Relative'}).click();await page.waitForTimeout(500);expect(await checksum()).toBeGreaterThan(0);await select('Source arrangement','Line');await page.getByRole('slider',{name:'X spacing'}).fill('1000');await page.getByRole('slider',{name:'Y spacing'}).fill('-1000');await page.waitForTimeout(150);expect(await checksum()).toBeGreaterThan(0);await expect(canvas).toHaveAttribute('data-internal-raster','360x360')});

test('Electric Sea sources update live, retain identity history through slot reuse, and restore manual geometry',async({page})=>{let socket!:WebSocketRoute;const commands:Array<Record<string,unknown>>=[];await page.routeWebSocket('wss://rf.postoccupancy.com',ws=>{socket=ws;ws.onMessage(raw=>commands.push(JSON.parse(String(raw))))});await page.goto('/instruments/wave-interference');const select=async(label:string,option:string)=>{await page.getByRole('combobox',{name:label,exact:true}).click();await page.getByRole('option',{name:option,exact:true}).click()},canvas=page.getByLabel('Wave Interference visualization');await select('Source arrangement','Line');await page.getByRole('slider',{name:'X spacing'}).fill('125');await select('Visualization','Plane Waves');await select('Input','Electric Sea');socket.send(JSON.stringify({type:'resident_voices',device:'osc/indoor-sky/temperature',ready:true,voices:[{id:1,active:true,frequencyHz:.05,confidence:.9}]}));socket.send(JSON.stringify({type:'resident_voices',device:'osc/electric-sky/rms',ready:true,voices:[{id:1,active:true,frequencyHz:.1,confidence:.8}]}));await expect(page.getByRole('status')).toContainText('2 available · 2 visualized');await expect(canvas).toHaveAttribute('data-active-source-keys',/osc\/indoor-sky\/temperature::1/);await expect(canvas).toHaveAttribute('data-active-source-keys',/osc\/electric-sky\/rms::1/);await expect.poll(async()=>((await canvas.getAttribute('data-emitted-wavelengths'))?.match(/temperature::1:([^|]+)/)?.[1].split(',').length??0)).toBe(1);const oldWavelength=(await canvas.getAttribute('data-emitted-wavelengths'))?.match(/temperature::1:([^|]+)/)?.[1];const before=await canvas.getAttribute('data-active-source-frequencies');socket.send(JSON.stringify({type:'resident_voices',device:'osc/indoor-sky/temperature',ready:true,voices:[{id:1,active:true,frequencyHz:.2,confidence:.9}]}));await expect.poll(()=>canvas.getAttribute('data-active-source-frequencies')).not.toBe(before);await expect.poll(async()=>((await canvas.getAttribute('data-emitted-wavelengths'))?.match(/temperature::1:([^|]+)/)?.[1].split(',').length??0)).toBe(2);const wavelengths=(await canvas.getAttribute('data-emitted-wavelengths'))?.match(/temperature::1:([^|]+)/)?.[1].split(',')??[];expect(wavelengths[0]).toBe(oldWavelength);expect(wavelengths[1]).not.toBe(oldWavelength);await page.getByRole('slider',{name:'Maximum Voices'}).fill('1');await expect(page.getByRole('status')).toContainText('2 available · 1 visualized');await expect.poll(async()=>Number((await canvas.getAttribute('data-retained-wave-samples'))?.match(/temperature::1:(\d+)/)?.[1]??0)).toBeGreaterThan(0);socket.send(JSON.stringify({type:'resident_voices',device:'osc/indoor-sky/temperature',ready:false,voices:[]}));await expect(canvas).toHaveAttribute('data-active-source-keys','osc/electric-sky/rms::1');await expect(canvas).toHaveAttribute('data-retained-source-keys',/osc\/indoor-sky\/temperature::1/);expect(Number((await canvas.getAttribute('data-retained-wave-samples'))?.match(/temperature::1:(\d+)/)?.[1]??0)).toBeGreaterThan(0);await select('Input','Audio Input');await expect(page.getByRole('slider',{name:'X spacing'})).toHaveAttribute('aria-valuenow','125');await expect(canvas).toHaveAttribute('data-active-source-keys','');await expect.poll(()=>commands.some(command=>command.type==='resident_subscribe'&&command.enabled===false)).toBe(true)});

test('Electric Sea plane layers remain additive and use distinct oscillator colors',async({page})=>{let socket!:WebSocketRoute;await page.routeWebSocket('wss://rf.postoccupancy.com',ws=>{socket=ws});await page.goto('/instruments/wave-interference');const select=async(label:string,option:string)=>{await page.getByRole('combobox',{name:label,exact:true}).click();await page.getByRole('option',{name:option,exact:true}).click()},canvas=page.getByLabel('Wave Interference visualization');await select('Visualization','Plane Waves');await select('Blend','Screen');await select('Input','Electric Sea');await page.getByRole('slider',{name:'Base Note'}).fill('48');await page.getByRole('slider',{name:'Maximum Voices'}).fill('3');socket.send(JSON.stringify({type:'resident_voices',device:'osc/test/value',ready:true,voices:[{id:1,active:true,frequencyHz:.05,confidence:.9},{id:2,active:true,frequencyHz:.1,confidence:.8},{id:3,active:true,frequencyHz:.2,confidence:.7}]}));await expect(page.getByRole('status')).toContainText('3 available · 3 visualized');await expect(canvas).toHaveAttribute('data-plane-amplitude-divisor','1');await expect.poll(async()=>((await canvas.getAttribute('data-plane-layer-colors'))??'').split('|').filter(Boolean).length).toBeGreaterThanOrEqual(3);const colors=((await canvas.getAttribute('data-plane-layer-colors'))??'').split('|').filter(Boolean);expect(new Set(colors.slice(-3)).size).toBe(3);await page.getByRole('slider',{name:'Maximum Voices'}).fill('1');await expect(canvas).toHaveAttribute('data-plane-amplitude-divisor','1')});

test('Electric Sea reports voice counts while preserving the shared FFT representation',async({page})=>{test.setTimeout(90000);let socket!:WebSocketRoute;await page.routeWebSocket('wss://rf.postoccupancy.com',ws=>{socket=ws});await page.goto('/instruments/wave-interference');const select=async(label:string,option:string)=>{await page.getByRole('combobox',{name:label,exact:true}).click();await page.getByRole('option',{name:option,exact:true}).click()},canvas=page.getByLabel('Wave Interference visualization'),send=(voices:Array<{id:number;frequencyHz:number;confidence:number}>)=>socket.send(JSON.stringify({type:'resident_voices',device:'osc/test/value',ready:true,voices:voices.map(voice=>({...voice,active:true}))})),checksum=()=>canvas.evaluate(node=>{const data=(node as HTMLCanvasElement).getContext('2d')!.getImageData(0,0,(node as HTMLCanvasElement).width,(node as HTMLCanvasElement).height).data;let hash=2166136261;for(let index=0;index<data.length;index+=97)hash=Math.imul(hash^data[index],16777619);return hash>>>0}),contrast=()=>canvas.evaluate(node=>{const data=(node as HTMLCanvasElement).getContext('2d')!.getImageData(0,0,(node as HTMLCanvasElement).width,(node as HTMLCanvasElement).height).data;let sum=0,sum2=0,count=0;for(let index=0;index<data.length;index+=16){const value=(data[index]+data[index+1]+data[index+2])/3;sum+=value;sum2+=value*value;count++}return Math.sqrt(Math.max(0,sum2/count-(sum/count)**2))}),peak=()=>canvas.evaluate(node=>{const data=(node as HTMLCanvasElement).getContext('2d')!.getImageData(0,0,(node as HTMLCanvasElement).width,(node as HTMLCanvasElement).height).data;let maximum=0;for(let index=0;index<data.length;index+=4)maximum=Math.max(maximum,data[index],data[index+1],data[index+2]);return maximum});await select('Source arrangement','Line');await select('Wave geometry','Lines');await select('Input','Electric Sea');await page.getByRole('slider',{name:'Base Note'}).fill('48');await select('Visualization','FFT');await page.getByRole('slider',{name:'Angle offset'}).fill('0');await expect(page.getByRole('slider',{name:'Number of layers'})).toHaveCount(0);await page.getByRole('slider',{name:'Maximum Voices'}).fill('1');send([{id:1,frequencyHz:.05,confidence:.9},{id:2,frequencyHz:.1,confidence:.8},{id:3,frequencyHz:.2,confidence:.7},{id:4,frequencyHz:.4,confidence:.6}]);await expect(page.getByRole('status')).toContainText('4 available · 1 visualized');await expect(canvas).toHaveAttribute('data-environmental-layer-count','1');await expect(canvas).toHaveAttribute('data-layer-directions','0');await select('Blend','Add');await page.waitForTimeout(100);await page.getByRole('slider',{name:'Maximum Voices'}).fill('3');await expect(page.getByRole('status')).toContainText('4 available · 3 visualized');await expect(canvas).toHaveAttribute('data-environmental-layer-count','3');await expect.poll(async()=>((await canvas.getAttribute('data-environmental-fft-layers'))??'').split('|').filter(Boolean).length).toBe(3);const layers=(await canvas.getAttribute('data-environmental-fft-layers'))!.split('|');expect(new Set(layers.map(layer=>layer.split(':').at(-2))).size).toBe(3);await select('Blend','Multiply');await page.waitForTimeout(100);const defaultMultiplyPeak=await peak();await page.getByRole('slider',{name:'Exposure'}).fill('60');await page.waitForTimeout(100);expect(await peak()).toBeGreaterThanOrEqual(defaultMultiplyPeak);await page.getByRole('slider',{name:'Exposure'}).fill('25');await expect(canvas).toHaveAttribute('data-layer-directions','0,120,240');expect(await contrast()).toBeGreaterThan(2);await select('Blend','Add');await page.waitForTimeout(100);const lineHash=await checksum();await select('Source arrangement','Circle');await expect(canvas).toHaveAttribute('data-layer-directions','0,120,240');await page.waitForTimeout(100);expect(await checksum()).not.toBe(lineHash);await page.getByRole('slider',{name:'Circle radius'}).fill('300');await page.getByRole('slider',{name:'Angle offset'}).fill('45');await expect(canvas).toHaveAttribute('data-layer-directions','45,165,285');await page.getByRole('slider',{name:'Maximum Voices'}).fill('1');send([{id:1,frequencyHz:.05,confidence:.2}]);await expect.poll(async()=>Number((await canvas.getAttribute('data-active-visual-amplitudes'))?.split(':').at(-1))).toBeLessThan(.3);await expect.poll(()=>canvas.getAttribute('data-environmental-fft-transitioning')).toBe('false');await expect.poll(async()=>Number((await canvas.getAttribute('data-environmental-fft-layers'))?.split(':').at(-1))).toBeLessThan(.3);const quietHash=await checksum();send([{id:1,frequencyHz:.05,confidence:.9}]);await expect(canvas).toHaveAttribute('data-environmental-fft-transitioning','true');await expect.poll(()=>canvas.getAttribute('data-environmental-fft-transitioning')).toBe('false');await expect.poll(async()=>Number((await canvas.getAttribute('data-active-visual-amplitudes'))?.split(':').at(-1))).toBeGreaterThan(.8);await expect.poll(checksum).not.toBe(quietHash);const defaultOffset=Number(await canvas.getAttribute('data-environmental-exposure-offset'));await page.getByRole('slider',{name:'Exposure'}).fill('60');await expect.poll(async()=>Number(await canvas.getAttribute('data-environmental-exposure-offset'))).toBeGreaterThan(defaultOffset);await select('Visualization','Plane Waves');await select('Blend','Screen');await expect.poll(async()=>Number((await canvas.getAttribute('data-retained-wave-samples'))?.match(/value::1:(\d+)/)?.[1]??0)).toBeGreaterThan(0);await select('Input','Audio Input');await expect(page.getByRole('slider',{name:'Number of layers'})).toBeVisible()});

test('Electric Sea substitutes Maximum Voices without changing manual FFT geometry settings',async({page})=>{let socket!:WebSocketRoute;await page.routeWebSocket('wss://rf.postoccupancy.com',ws=>{socket=ws});await page.goto('/instruments/wave-interference');const select=async(label:string,option:string)=>{await page.getByRole('combobox',{name:label,exact:true}).click();await page.getByRole('option',{name:option,exact:true}).click()},canvas=page.getByLabel('Wave Interference visualization');await select('Input','Audio Input');await select('Visualization','FFT');await page.getByRole('slider',{name:'Angle offset'}).fill('0');await select('Wave geometry','Lines');await select('Source arrangement','Circle');await page.getByRole('slider',{name:'Circle radius'}).fill('300');await page.getByRole('slider',{name:'Number of layers'}).fill('4');await expect(canvas).toHaveAttribute('data-layer-directions','0,90,180,270');await select('Input','Electric Sea');await page.getByRole('slider',{name:'Maximum Voices'}).fill('4');socket.send(JSON.stringify({type:'resident_voices',device:'osc/test/value',ready:true,voices:[{id:1,active:true,frequencyHz:.05,confidence:.9},{id:2,active:true,frequencyHz:.1,confidence:.8}]}));await expect(page.getByRole('status')).toContainText('2 available · 2 visualized');await expect(canvas).toHaveAttribute('data-environmental-layer-count','4');await expect(canvas).toHaveAttribute('data-layer-directions','0,90,180,270');await expect(page.getByRole('slider',{name:'Circle radius'})).toHaveAttribute('aria-valuenow','300');await select('Input','Audio Input');await expect(page.getByRole('slider',{name:'Number of layers'})).toHaveAttribute('aria-valuenow','4');await expect(page.getByRole('slider',{name:'Circle radius'})).toHaveAttribute('aria-valuenow','300');await expect(canvas).toHaveAttribute('data-layer-directions','0,90,180,270')});

test('presentation receives state and analysis without opening audio, MIDI, or waveform space',async({page})=>{await installMocks(page);await page.goto('/instruments/wave-interference');const popupPromise=page.waitForEvent('popup');await page.getByRole('button',{name:'Presentation'}).click();const popup=await popupPromise,canvas=popup.getByLabel('Wave Interference visualization');await expect(page.getByRole('status').filter({hasText:'Preview paused while presentation is active'})).toHaveText('Preview paused while presentation is active');await expect(canvas).toBeVisible();await expect(popup.getByText(/Waiting for Wave Interference/)).toHaveCount(0);await expect(canvas).toHaveAttribute('data-waveform-reserved','false');expect(await popup.evaluate(()=>typeof navigator.requestMIDIAccess)).toBe('function');expect(await page.evaluate(()=>(window as typeof window&{__waveMetrics:{contexts:number}}).__waveMetrics.contexts)).toBe(0);await popup.reload();await expect(page.getByRole('status').filter({hasText:'Preview paused while presentation is active'})).toHaveText('Preview paused while presentation is active');await popup.close();await expect(page.getByRole('status').filter({hasText:'Preview paused while presentation is active'})).toHaveCount(0,{timeout:6000})});

test('synthetic wave diagnostics restart and change source without opening audio', async ({page}) => {
  await installMocks(page);
  await page.routeWebSocket('wss://rf.postoccupancy.com', () => {});
  await page.goto('/instruments/wave-interference/diagnostics?renderer=cpu&frames=60');
  const canvas = page.getByLabel('Synthetic wave visualization');
  await expect(canvas).toBeVisible();
  await expect(canvas).toHaveAttribute('data-plane-backend', 'cpu');
  await expect(canvas).toHaveAttribute('data-active-source-frequencies', 'diagnostic:1:440.000');
  await page.getByLabel('Wavefront lookup', {exact: true}).selectOption('phase');
  await expect(canvas).toHaveAttribute('data-wave-front-mode', 'phase');
  await page.getByLabel('Wavefront lookup', {exact: true}).selectOption('precise');
  await expect(canvas).toHaveAttribute('data-wave-front-mode', 'precise');
  await page.getByLabel('Test', {exact: true}).selectOption('continuous');
  await expect.poll(async () => Number(await canvas.getAttribute('data-plane-simulation-seconds'))).toBeGreaterThanOrEqual(15);
  await page.getByLabel('Frequency', {exact: true}).selectOption('1500');
  await expect(canvas).toHaveAttribute('data-active-source-frequencies', 'diagnostic:1:1500.000');
  await page.getByLabel('Test', {exact: true}).selectOption('ramp');
  await expect.poll(async () => Number(await canvas.getAttribute('data-plane-simulation-seconds'))).toBeGreaterThan(1);
  await expect(canvas).toHaveAttribute('data-active-visual-amplitudes', 'diagnostic:1:1.000');
  await page.getByRole('button', {name: 'Restart wave'}).click();
  await expect.poll(async () => Number(await canvas.getAttribute('data-plane-simulation-seconds'))).toBeLessThan(1);
  const metrics = await page.evaluate(() => (window as typeof window & {__waveMetrics: {contexts: number; streams: number}}).__waveMetrics);
  expect(metrics).toMatchObject({contexts: 0, streams: 0});
  await page.getByRole('button',{name:'Maximum load'}).click();
  await expect(canvas).toHaveAttribute('data-plane-retained-layers','8');
  await expect(page.getByLabel('Test',{exact:true})).toHaveValue('continuous');
});

test('wavefront interpolation preserves phase and separates the amplitude discontinuity from pixel coverage', () => {
  const first = {t: 2, amp: .8, phase: -1.7, waveNumber: .25, colorPosition: .3};
  const before = first.t - 1/24;
  const phase = wavePrehistory(first, before, 'phase');
  expect(phase.amp).toBe(0);
  expect(phase.phase).toBeCloseTo(first.phase + first.waveNumber, 10);
  expect(phase.waveNumber).toBe(first.waveNumber);
  expect(phase.colorPosition).toBe(first.colorPosition);
  expect(wavePrehistory(first, before, 'precise')).toMatchObject({...phase, amp: first.amp});
  // A 2160 raster has 1/6 virtual units per pixel. The front moves independently
  // of the old one-unit lookup grid, with the same coverage at every sub-grid offset.
  for(let i=0;i<20;i++){
    const front=10+i/20, pixelWidth=1/6;
    expect(waveFrontCoverage(front,front,pixelWidth)).toBe(.5);
    expect(waveFrontCoverage(front,front-.1,pixelWidth)).toBe(1);
    expect(waveFrontCoverage(front,front+.1,pixelWidth)).toBe(0);
  }
});

test('Plane Waves defaults to gradual onset and retains precise lookup when disabled', async ({page}) => {
  await page.routeWebSocket('wss://rf.postoccupancy.com', () => {});
  await page.goto('/instruments/wave-interference');
  const onset = page.getByLabel('Gradual onset');
  await expect(onset).toBeChecked();
  const canvas = page.getByLabel('Wave Interference visualization');
  await expect(canvas).toHaveAttribute('data-wave-front-mode','precise');
  await expect(canvas).toHaveAttribute('data-smooth-onset','true');
  await onset.uncheck();
  await expect(canvas).toHaveAttribute('data-smooth-onset','false');
  await expect(canvas).toHaveAttribute('data-wave-front-mode','precise');
  expect(decodeWaveState(encodeWaveState({...waveDefaults,smoothOnset:false})).smoothOnset).toBe(false);
});

test('Plane Waves resolution selector resizes the CPU raster without remounting the canvas',async({page})=>{
 await page.routeWebSocket('wss://rf.postoccupancy.com',()=>{});
 await page.goto('/instruments/wave-interference?renderer=cpu');
 const canvas=page.getByLabel('Wave Interference visualization');
 await expect(canvas).toHaveAttribute('data-internal-raster','360x360');
 await canvas.evaluate(node=>{(node as HTMLCanvasElement & {token?:string}).token='same'});
 await page.getByRole('combobox',{name:'Resolution',exact:true}).click();
 await page.getByRole('option',{name:'540 × 540',exact:true}).click();
 await expect(canvas).toHaveAttribute('data-internal-raster','540x540');
 await page.getByRole('combobox',{name:'Resolution',exact:true}).click();
 await expect(page.getByRole('option',{name:'2160 × 2160',exact:true})).toBeEnabled();
 await page.getByRole('option',{name:'2160 × 2160',exact:true}).click();
 await expect(canvas).toHaveAttribute('data-internal-raster','720x720');
 await page.getByRole('combobox',{name:'Resolution',exact:true}).click();
 await page.getByRole('option',{name:'Auto',exact:true}).click();
 await expect(canvas).toHaveAttribute('data-internal-raster','360x360');
 expect(await canvas.evaluate(node=>(node as HTMLCanvasElement & {token?:string}).token)).toBe('same');
});

test.describe('GPU B&W Edge',()=>{
 test.use({launchOptions:{args:['--enable-unsafe-swiftshader']}});
 test('renders monochrome zero-crossings on WebGL at selected resolution',async({page})=>{
  await installMocks(page);
  await page.routeWebSocket('wss://rf.postoccupancy.com',()=>{});
  await page.goto('/instruments/wave-interference?renderer=webgl&geometry=shader&frames=60');
  const supported=await page.evaluate(()=>{const canvas=document.createElement('canvas'),gl=canvas.getContext('webgl2');if(!gl)return false;gl.getExtension('WEBGL_lose_context')?.loseContext();return true});
  test.skip(!supported,'WebGL2 unavailable');
  await page.getByRole('combobox',{name:'Input',exact:true}).click();
  await page.getByRole('option',{name:'Audio Input',exact:true}).click();
  await page.getByRole('button',{name:'Start audio'}).click();
  await page.getByRole('combobox',{name:'Blend',exact:true}).click();
  await page.getByRole('option',{name:'B&W Edge',exact:true}).click();
  await page.getByRole('combobox',{name:'Resolution',exact:true}).click();
  await page.getByRole('option',{name:'540 × 540',exact:true}).click();
  const canvas=page.getByLabel('Wave Interference visualization');
  await expect(canvas).toHaveAttribute('data-plane-backend','webgl',{timeout:15000});
  await expect(canvas).toHaveAttribute('data-plane-geometry-backend','shader');
  await expect(canvas).toHaveAttribute('data-internal-raster','540x540');
  await expect.poll(()=>canvas.evaluate(node=>{
   const c=node as HTMLCanvasElement,ctx=c.getContext('2d')!,side=Math.min(c.width,c.height),data=ctx.getImageData(Math.floor((c.width-side)/2),Math.floor((c.height-side)/2),side,side).data;
   let dark=0,light=0,chromatic=0;
   for(let i=0;i<data.length;i+=16){if(data[i]<16)dark++;if(data[i]>239)light++;if(Math.max(data[i],data[i+1],data[i+2])-Math.min(data[i],data[i+1],data[i+2])>2)chromatic++}
   return dark>100&&light>100&&chromatic<200;
  }),{timeout:15000}).toBe(true);
 });
});


test('gradual onset preserves contrast ramp through exposure and edge display mapping', async () => {
  const {onsetGain, exposedOnsetAmplitude, onsetEdgeTone, onsetDomainColor} = await import('../src/lib/wave-onset');
  for (const age of [0,.1,.5,1]) {
    const gain = onsetGain(age);
    expect(exposedOnsetAmplitude(gain*.8,gain,.6)).toBeCloseTo(gain);
    expect(onsetEdgeTone(0,gain)).toBeCloseTo(1-gain);
  }
  expect(onsetDomainColor(0xff4938,0)).toBe(0x050919);
  expect(onsetDomainColor(0xff4938,1)).toBe(0xff4938);
  expect(onsetDomainColor(0xff4938,.5) >> 16).toBe(130);
});


test('synthetic B&W Edge actually fades the leading wave rather than only toggling state', async ({page}) => {
  await installMocks(page);
  await page.routeWebSocket('wss://rf.postoccupancy.com', () => {});
  await page.goto('/instruments/wave-interference/diagnostics?renderer=cpu&frames=60');
  const canvas=page.getByLabel('Synthetic wave visualization');
  await page.getByLabel('Frequency',{exact:true}).selectOption('4000');
  await page.getByLabel('Wavefront lookup',{exact:true}).selectOption('precise');
  await page.getByLabel('Blend',{exact:true}).selectOption('edge');
  const measure=async()=>{
    await expect.poll(async()=>Number(await canvas.getAttribute('data-plane-simulation-seconds'))).toBeGreaterThan(2);
    return canvas.evaluate(node=>{
      const c=node as HTMLCanvasElement, side=Math.min(c.width,c.height), radius=Number(c.dataset.planeSimulationSeconds)*24;
      const pixels=c.getContext('2d')!.getImageData(0,0,c.width,c.height).data;
      let min=255;
      for(let y=0;y<c.height;y++)for(let x=0;x<c.width;x++){
        const d=Math.hypot(x+.5-c.width/2,y+.5-c.height/2)*360/side;
        if(d>=radius-9&&d<=radius-2)min=Math.min(min,pixels[(y*c.width+x)*4]);
      }
      return min;
    });
  };
  const abrupt=await measure();
  await page.getByLabel('Test',{exact:true}).selectOption('ramp');
  await expect(canvas).toHaveAttribute('data-smooth-onset','true');
  const gradual=await measure();
  expect(abrupt).toBeLessThan(60);
  expect(gradual).toBeGreaterThan(abrupt+80);
});


test.describe('GPU Color Domains',()=>{
 test.use({launchOptions:{args:['--enable-unsafe-swiftshader']}});
 test('matches the CPU ownership and neighborhood shading on a fixed two-source field',async({page})=>{
  await installMocks(page);
  await page.routeWebSocket('wss://rf.postoccupancy.com',()=>{});
  const diagnostics='/instruments/wave-interference/diagnostics?geometry=shader&resolution=360&snapshot=1&renderer=';
  await page.goto(diagnostics+'webgl');
  const supported=await page.evaluate(()=>{
   const gl=document.createElement('canvas').getContext('webgl2');if(!gl)return false;
   const supported=Boolean(gl.getExtension('EXT_color_buffer_float')||gl.getExtension('EXT_color_buffer_half_float'));
   gl.getExtension('WEBGL_lose_context')?.loseContext();return supported;
  });
  test.skip(!supported,'WebGL2 renderable half-float textures unavailable');
  const capture=async(backend:'webgl'|'cpu',direct=false)=>{
   await page.goto(diagnostics+backend+(direct?'&copy=direct':''));
   await page.getByLabel('Sources',{exact:true}).selectOption('2');
   await page.getByLabel('Wavefront lookup',{exact:true}).selectOption('precise');
   await page.getByLabel('Blend',{exact:true}).selectOption('colorEdge');
   await page.getByLabel('Test',{exact:true}).selectOption('continuous');
   const canvas=page.getByLabel('Synthetic wave visualization');
   await expect(canvas).toHaveAttribute('data-plane-domain-backend',backend==='webgl'?'webgl-three-pass':'cpu');
   await expect(canvas).toHaveAttribute('data-internal-raster','360x360');
   await expect(canvas).toHaveAttribute('data-plane-retained-layers','2');
   await expect.poll(async()=>Number(await canvas.getAttribute('data-plane-simulation-seconds'))).toBeGreaterThanOrEqual(15);
   return canvas.evaluate(node=>{
    const c=node as HTMLCanvasElement,side=Math.min(c.width,c.height),pixels=c.getContext('2d')!.getImageData(Math.floor((c.width-side)/2),Math.floor((c.height-side)/2),side,side).data;
    const samples:number[]=[];for(let y=1;y<side;y+=4)for(let x=1;x<side;x+=4){const i=(y*side+x)*4;samples.push(pixels[i],pixels[i+1],pixels[i+2]);}return samples;
   });
  };
  const gpu=await capture('webgl'),direct=await capture('webgl',true),cpu=await capture('cpu');
  expect(direct).toHaveLength(gpu.length);
  expect(direct.reduce((sum,value,i)=>sum+Math.abs(value-gpu[i]),0)/gpu.length).toBeLessThan(1);
  expect(gpu.length).toBe(cpu.length);expect(gpu.length).toBeGreaterThan(1000);
  const chromatic=(pixels:number[])=>{let count=0;for(let i=0;i<pixels.length;i+=3)if(Math.max(pixels[i],pixels[i+1],pixels[i+2])-Math.min(pixels[i],pixels[i+1],pixels[i+2])>50)count++;return count;};
  expect(chromatic(gpu)).toBeGreaterThan(100);expect(chromatic(cpu)).toBeGreaterThan(100);
  const mean=gpu.reduce((sum,value,i)=>sum+Math.abs(value-cpu[i]),0)/gpu.length;
  expect(mean).toBeLessThan(3);
 });
});


test('Color Domains remaps persistent ownership by source, not compacted history index', async () => {
 const {remapDomainOwners}=await import('../src/lib/wave-interference/domain-owners');
 const a={},b={},c={},d={};
 expect([...remapDomainOwners([a,b,c],[b,c,d])]).toEqual([-1,0,1]);
 expect([...remapDomainOwners([b,c],[b,c,d])]).toEqual([0,1]);
 expect([...remapDomainOwners([b,c],[d])]).toEqual([-1,-1]);
});


test('released sources cannot emit phantom pressure at high exposure', async () => {
  const {emittedWaveGain, exposedOnsetAmplitude} = await import('../src/lib/wave-onset');
  const exposure = (60-25)/54;
  for (const smooth of [true,false]) {
    const emitted = emittedWaveGain(true,smooth,2);
    const released = emittedWaveGain(false,smooth,2);
    expect(emitted).toBe(1);
    expect(released).toBe(0);
    expect(exposedOnsetAmplitude(.4,emitted,exposure)).toBe(1);
    expect(exposedOnsetAmplitude(0,released,exposure)).toBe(0);
  }
  expect(emittedWaveGain(true,true,.25)).toBe(.25);
  expect(emittedWaveGain(true,false,.25)).toBe(1);
});

test('adaptive plane resolution follows display demand and sustained headroom, not single hitches',async()=>{
 const {AdaptivePlaneResolution,displayPlaneResolution}=await import('../src/lib/plane-resolution');
 expect(displayPlaneResolution(390)).toBe(540);
 expect(displayPlaneResolution(1800)).toBe(2160);
 expect(displayPlaneResolution(1800,720)).toBe(720);
 const gpu=new AdaptivePlaneResolution(2160,720,1000/60,true);
 expect(gpu.select(2000,0)).toBe(720);
 // Three consecutive good two-second windows upgrade one rung.
 for(let now=20;now<=8000;now+=20)gpu.observe(gpu.resolution,now,3,16.7);
 expect(gpu.resolution).toBe(1080);
 // A single stutter does not lower the raster.
 gpu.observe(gpu.resolution,8020,3,200);
 for(let now=8040;now<=10500;now+=20)gpu.observe(gpu.resolution,now,3,16.7);
 expect(gpu.resolution).toBe(1080);
 // Sustained missed deadlines do lower it and prevent an immediate upgrade.
 for(let now=10540;now<=13300;now+=40)gpu.observe(gpu.resolution,now,3,40);
 expect(gpu.resolution).toBe(720);
 for(let now=13320;now<=21500;now+=20)gpu.observe(gpu.resolution,now,3,16.7);
 expect(gpu.resolution).toBe(720);
 expect(gpu.select(380,21600)).toBe(540);
 expect(gpu.reject(21610)).toBe(true);
 expect(gpu.select(2000,21620)).toBe(360);
 expect(gpu.reject(21630)).toBe(false);
 const cpu=new AdaptivePlaneResolution(720,360,1000/60,false);
 expect(cpu.select(1000,0)).toBe(360);
 // DSP CPU mode intentionally renders below display frequency: submission cost, not its cadence, controls Auto.
 for(let now=50;now<=8000;now+=50)cpu.observe(cpu.resolution,now,3,50);
 expect(cpu.resolution).toBe(540);
});


test('maximum Wave benchmark URL initializes the complete fixture without a click',async({page})=>{
 await page.routeWebSocket('wss://rf.postoccupancy.com',()=>{});
 await page.goto('/instruments/wave-interference/diagnostics?renderer=cpu&resolution=360&benchmark=1&load=maximum&snapshot=1');
 const canvas=page.getByLabel('Synthetic wave visualization');
 await expect(canvas).toHaveAttribute('data-plane-retained-layers','8',{timeout:15000});
 await expect(canvas).toHaveAttribute('data-pressure-composition','colorEdge');
 await expect(canvas).toHaveAttribute('data-wave-front-mode','precise');
 await expect(page.getByLabel('Test',{exact:true})).toHaveValue('continuous');
});
