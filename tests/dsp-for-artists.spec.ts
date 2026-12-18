import {pressureMotionPresets, pressureVisualFrequency, pressureWavelength} from '../src/lib/dsp-for-artists/pressure-motion';
import {PressureHistory, emissionAmplitude} from '../src/lib/dsp-for-artists/pressure-history';
import {modelOscillatorPower} from '../src/lib/dsp-for-artists/modeled-spectrum';
import { relativeSpectrum } from '../src/lib/relative-spectrum';
import {expect,test,type Page,type WebSocketRoute} from '@playwright/test';import {baseParameters,decodeSketch,encodeSketch,lessons,oscillator,migrateLegacyMicrophone} from '../src/lib/dsp-for-artists/course';import {colorAt} from '../src/components/dsp-for-artists/canvas';import {oscillatorsFromParameters} from '../src/lib/dsp-for-artists/engine';import {resampleSpectrumDisplay,combineSpectrumIntensities,compositeSeparatedPressureColors,directionalDistanceMeters,modeledOscillatorPressureAtListener,monochromeSourceLuminance,oscillatorPressure,physicalWavelength,pressureLayerSignal,separatedPressureColor,travelingWaveTime,virtualListenerDistanceMeters,visualSources,layerOrigin,layerDirectionDegrees} from '../src/lib/dsp-for-artists/renderer';
test.beforeEach(async({page})=>{await page.routeWebSocket('wss://rf.postoccupancy.com',()=>{})});
async function installAudioMock(page:Page,blockFirstMicRequest=false){await page.addInitScript(blockFirst=>{let micAttempts=0;const metrics={contexts:0,closed:0,oscillators:0,microphones:0,connections:0,disconnects:0,starts:0,stops:0,trackStops:0,analyses:0};class Param{value=0;setTargetAtTime(value:number){this.value=value}}class Node{connect(){metrics.connections++;return this}disconnect(){metrics.disconnects++;return this}}class Oscillator extends Node{frequency=new Param();type:OscillatorType='sine';start(){metrics.starts++}stop(){metrics.stops++}}class Filter extends Node{frequency=new Param();Q=new Param();type:BiquadFilterType='lowpass'}class Gain extends Node{gain=new Param()}class Analyser extends Node{private size=2048;smoothingTimeConstant=0;minDecibels=-120;maxDecibels=0;get fftSize(){return this.size}set fftSize(value){this.size=value}get frequencyBinCount(){return this.size/2}getFloatFrequencyData(values:Float32Array){metrics.analyses++;values.fill(-100);values[5+Math.floor(performance.now()/80)%4]=-18;values[20]=-28}getFloatTimeDomainData(values:Float32Array){for(let i=0;i<values.length;i++)values[i]=.12*Math.sin(i*.12+performance.now()/180)}}class Context{state:AudioContextState='suspended';sampleRate=48000;currentTime=0;destination=new Node();constructor(){metrics.contexts++}createGain(){return new Gain()}createOscillator(){metrics.oscillators++;return new Oscillator()}createBiquadFilter(){return new Filter()}createAnalyser(){return new Analyser()}createMediaStreamSource(){metrics.microphones++;return new Node()}async resume(){this.state='running'}async suspend(){this.state='suspended'}async close(){this.state='closed';metrics.closed++}}Object.defineProperty(window,'AudioContext',{value:Context});Object.defineProperty(navigator,'mediaDevices',{value:{getUserMedia:async()=>{if(blockFirst&&++micAttempts===1)throw new DOMException('Permission denied','NotAllowedError');return{getTracks:()=>[{stop(){metrics.trackStops++}}]}}}});Object.defineProperty(window,'__dspMetrics',{value:metrics})},blockFirstMicRequest)}
const metrics=(page:Page)=>page.evaluate(()=>(window as typeof window&{__dspMetrics:Record<string,number>}).__dspMetrics);
async function expand(page:Page,name:string){const section=page.locator(`[data-control-section="${name}"]`);if(await section.locator('.MuiAccordionDetails-root').isHidden())await section.getByRole('button').first().click();return section}
async function selectSegment(page:Page,label:string){await page.getByRole('button',{name:label,exact:true}).click()}
async function setOscillatorCount(page:Page,count:number){await page.getByRole('combobox',{name:'Oscillator count'}).click();await page.getByRole('option',{name:String(count),exact:true}).click()}
async function selectMicSlot(page:Page,index:number,connect=true){
  await expect(page.locator(`[data-control-section=oscillator-${index}]`)).toBeVisible();
  const panel=await expand(page,`oscillator-${index}`);
  await panel.getByRole('button',{name:'Source: Mic',exact:true}).click();
  const button=panel.getByRole('button',{name:'Connect microphone',exact:true});
  if(connect && await button.isVisible()) await button.click();
  return panel;
}
async function planeStats(page:Page){return page.locator('canvas').evaluate(node=>{const canvas=node as HTMLCanvasElement,ctx=canvas.getContext('2d')!,bounds=(canvas.dataset.visualBounds??'0,0,1,1').split(',').map(Number),scale=canvas.width/canvas.getBoundingClientRect().width,x=Math.round((bounds[0]+bounds[2]*.1)*scale),y=Math.round((bounds[1]+bounds[3]*.1)*scale),width=Math.max(1,Math.round(bounds[2]*.8*scale)),height=Math.max(1,Math.round(bounds[3]*.8*scale)),data=ctx.getImageData(x,y,width,height).data;let minimum=255,maximum=0,sum=0,count=0;for(let index=0;index<data.length;index+=16){const value=(data[index]+data[index+1]+data[index+2])/3;minimum=Math.min(minimum,value);maximum=Math.max(maximum,value);sum+=value;count++;}return{minimum,maximum,mean:sum/count,overlays:Number(canvas.dataset.planeOverlays??0),pressureRange:(canvas.dataset.planePressureRange??'0,0').split(',').map(Number)};})}

test('lesson metadata and oscillator-array sketch links round trip safely',()=>{expect(lessons.map(({slug})=>slug)).toEqual(['audio-processing','interference-patterns','make-some-art']);const changed={...baseParameters,mode:'pressure' as const,oscillators:[{...oscillator('alpha',220),levelDb:-17}]};expect(decodeSketch(encodeSketch(changed))).toMatchObject({mode:'pressure',oscillators:[{id:'alpha',frequency:220,levelDb:-17}]});expect(decodeSketch(encodeSketch({...changed,oscillators:[]}))).toMatchObject({oscillators:[]});expect(decodeSketch(encodeSketch({...changed,oscillators:[{...oscillator('legacy',330),visible:false} as ReturnType<typeof oscillator>&{visible:boolean}]}))).toMatchObject({oscillators:[{id:'legacy',playing:false}]});expect(decodeSketch(encodeSketch({...changed,waveGeometry:'radial',layerRotation:'fixed'}))).toMatchObject({waveGeometry:'radial',layerRotation:'fixed'});expect(decodeSketch(btoa(encodeURIComponent(JSON.stringify({mode:'rings',angleDistribution:'even'}))))).toMatchObject({mode:'stripes',waveGeometry:'radial',layerRotation:'even'});expect(decodeSketch('not-valid')).toEqual({})});

test('legacy Pressure sketches migrate composition into Source Edges',()=>{const encoded=(value:unknown)=>btoa(encodeURIComponent(JSON.stringify(value)));expect(decodeSketch(encoded({mode:'crest',layerSource:'separate'}))).toMatchObject({mode:'pressure',layerSource:'separate',pressureComposition:'separated'});expect(decodeSketch(encoded({mode:'crest',layerSource:'combined'}))).toMatchObject({mode:'pressure',layerSource:'separate',pressureComposition:'combined'});expect(decodeSketch(encoded({mode:'pressure'}))).toMatchObject({mode:'pressure',layerSource:'separate',pressureComposition:'combined'});expect(decodeSketch(encodeSketch({...baseParameters,mode:'pressure',layerSource:'combined',pressureComposition:'organic',amplitudeBlend:'add',rgbBlend:'screen'}))).toMatchObject({mode:'pressure',layerSource:'combined',pressureComposition:'organic',amplitudeBlend:'add',rgbBlend:'screen'})});

test('physical plane-wave helpers preserve wavelength, waveform shape, direction, and phase superposition',()=>{expect(physicalWavelength(110)).toBeCloseTo(3.118,2);expect(physicalWavelength(220)).toBeCloseTo(physicalWavelength(110)/2,8);const times=[0,.25,.5,.75].map(part=>part/100),sine=times.map(time=>oscillatorPressure('sine',100,time)),square=times.map(time=>oscillatorPressure('square',100,time)),saw=times.map(time=>oscillatorPressure('sawtooth',100,time)),triangle=times.map(time=>oscillatorPressure('triangle',100,time));expect(new Set(square)).toEqual(new Set([1,-1]));expect(saw).not.toEqual(sine);expect(triangle).not.toEqual(sine);for(const time of times)expect(oscillatorPressure('sine',110,time)+oscillatorPressure('sine',110,time,Math.PI)).toBeCloseTo(0,8);const left=directionalDistanceMeters(-.5,0,0,12),right=directionalDistanceMeters(.5,0,0,12);expect(right).toBeGreaterThan(left);expect(travelingWaveTime(1+.01,right+343*.01)).toBeCloseTo(travelingWaveTime(1,right),10);expect(virtualListenerDistanceMeters(0)).not.toBeCloseTo(virtualListenerDistanceMeters(180));const directed={...oscillator('direction',110),waveform:'sine' as const};expect(modeledOscillatorPressureAtListener(directed,.5)).not.toBeCloseTo(modeledOscillatorPressureAtListener({...directed,direction:180},.5));const source={...oscillator('a',110),direction:0},before=oscillatorsFromParameters({...baseParameters,oscillators:[source]}),after=oscillatorsFromParameters({...baseParameters,oscillators:[{...source,direction:180}]});expect(after).toEqual(before)});
test('Pressure layer source selects individual or mixed signals at each layer delay',()=>{const sources=[{frequency:100,phase:0,amplitude:.4},{frequency:170,phase:.3,amplitude:.25}],signal=(source:(typeof sources)[number],time:number)=>source.amplitude*oscillatorPressure('sine',source.frequency,time,source.phase),firstTime=.013,secondTime=.021;expect(pressureLayerSignal(sources,0,firstTime,'separate',signal)).toBeCloseTo(signal(sources[0],firstTime));expect(pressureLayerSignal(sources,1,secondTime,'separate',signal)).toBeCloseTo(signal(sources[1],secondTime));expect(pressureLayerSignal(sources,0,firstTime,'combined',signal)).toBeCloseTo(signal(sources[0],firstTime)+signal(sources[1],firstTime));expect(pressureLayerSignal(sources,1,secondTime,'combined',signal)).toBeCloseTo(signal(sources[0],secondTime)+signal(sources[1],secondTime));const samples=Array.from({length:200},(_,index)=>pressureLayerSignal(sources,0,index/2000,'combined',signal));expect(samples).not.toEqual(Array.from({length:200},(_,index)=>signal(sources[0],index/2000)));expect(samples).not.toEqual(Array.from({length:200},(_,index)=>signal(sources[1],index/2000)))});
test('Pressure mixed signal preserves phase cancellation and adds microphone PCM once',()=>{const opposed=[{phase:0},{phase:Math.PI}],cancelSignal=(source:(typeof opposed)[number],time:number)=>oscillatorPressure('sine',110,time,source.phase);for(const time of[.001,.007,.019])expect(pressureLayerSignal(opposed,0,time,'combined',cancelSignal)).toBeCloseTo(0,8);const sources=[{kind:'oscillator'},{kind:'microphone'}] as const,signal=(source:(typeof sources)[number])=>source.kind==='oscillator'?.3:.2;expect(pressureLayerSignal(sources,0,.1,'combined',signal)).toBeCloseTo(.5);expect(pressureLayerSignal(sources,1,.2,'combined',signal)).toBeCloseTo(.5)});
test('Separated grayscale maps the complete signed pressure range',()=>{for(const[pressure,expected]of[[-1,0],[-.5,63.75],[0,127.5],[.5,191.25],[1,255]])expect(separatedPressureColor(pressure,[20,80,160],true)).toEqual([expected,expected,expected])});
test('Separated pressure exposure expands both halves around midpoint and clips extremes',()=>{const colors=(gain:number)=>[-.25,.25].map(pressure=>separatedPressureColor(Math.max(-1,Math.min(1,pressure*gain)),[0,0,0],true)[0]),normal=colors(1),strong=colors(2),clipped=colors(10);expect(normal[0]).toBeLessThan(127.5);expect(normal[1]).toBeGreaterThan(127.5);expect(strong[0]).toBeLessThan(normal[0]);expect(strong[1]).toBeGreaterThan(normal[1]);expect(clipped).toEqual([0,255])});
test('Separated RGB compositing uses component-wise Multiply and Screen',()=>{const first=[128,64,200],second=[32,192,100],multiply=first.map((value,index)=>value*second[index]/255),screen=first.map((value,index)=>255-(255-value)*(255-second[index])/255);expect(compositeSeparatedPressureColors([first,second],'multiply')).toEqual(multiply);expect(compositeSeparatedPressureColors([first,second],'screen')).toEqual(screen);expect(compositeSeparatedPressureColors([first],'multiply')).toEqual(first);expect(compositeSeparatedPressureColors([first],'screen')).toEqual(first);const midpoint=separatedPressureColor(0,[0,0,0],true);expect(compositeSeparatedPressureColors([midpoint,midpoint],'multiply')).toEqual(midpoint.map(value=>value*value/255));expect(compositeSeparatedPressureColors([midpoint,midpoint],'screen')).toEqual(midpoint.map(value=>255-(255-value)*(255-value)/255))});
test('Separated source colors preserve identity across negative and positive pressure',()=>{const warm=[200,70,40],cool=[40,100,210],warmNegative=separatedPressureColor(-.5,warm,false),warmZero=separatedPressureColor(0,warm,false),warmPositive=separatedPressureColor(.5,warm,false),coolNegative=separatedPressureColor(-.5,cool,false),coolPositive=separatedPressureColor(.5,cool,false);expect(warmZero).toEqual(warm);expect(warmNegative).not.toEqual(warmPositive);expect(warmNegative).not.toEqual(coolNegative);expect(warmPositive).not.toEqual(coolPositive);expect(warmNegative.every((value,index)=>value<=warmZero[index])).toBe(true);expect(warmPositive.every((value,index)=>value>=warmZero[index])).toBe(true)});
test('Spectrum amplitude blends share the optional quiet-value exclusion', () => {
  const values = [.6, .00009, .0001, 0];
  expect(baseParameters.excludeQuietSpectrumValues).toBe(false);
  expect(combineSpectrumIntensities(values, 'add', .5)).toBeCloseTo(.60019 / 4, 8);
  expect(combineSpectrumIntensities(values, 'multiply', .5)).toBe(0);
  const added = (.6 + .0001) / 2;
  const multiplied = Math.sqrt(.6 * .0001);
  expect(combineSpectrumIntensities(values, 'add', .5, true)).toBeCloseTo(added, 8);
  expect(combineSpectrumIntensities(values, 'multiply', .5, true)).toBeCloseTo(multiplied, 8);
  expect(combineSpectrumIntensities(values, 'blend', .25, true)).toBeCloseTo(added * .75 + multiplied * .25, 8);
  expect(combineSpectrumIntensities(values, 'maximum', .5, true)).toBe(.6);
  expect(combineSpectrumIntensities([0, .00009], 'add', .5, true)).toBe(0);
  expect(decodeSketch(encodeSketch({...baseParameters, excludeQuietSpectrumValues:true}))).toMatchObject({excludeQuietSpectrumValues:true});
});
test('palette lookup survives non-finite and incomplete values',()=>{expect(colorAt([[5,9,25],[255,225,135]],Number.NaN)).toEqual([5,9,25]);expect(colorAt([],Infinity)).toEqual([0,0,0])});
test('grayscale source luminance is stable and distinguishes oscillator identities',()=>{expect(monochromeSourceLuminance('oscillator-1')).toBe(monochromeSourceLuminance('oscillator-1'));expect(monochromeSourceLuminance('oscillator-1')).not.toBe(monochromeSourceLuminance('oscillator-2'));expect(monochromeSourceLuminance('stream:a')).not.toBe(monochromeSourceLuminance('stream:b'))});
test('oscillator and layer defaults keep source direction independent from placement and rotation',()=>{expect(oscillator('new',220)).toMatchObject({waveform:'sine',direction:0});expect(baseParameters.harmonicMarkers).toBe(false);expect(lessons.flatMap(lesson=>(lesson.defaults.oscillators??[]).map(item=>[item.waveform,item.direction]))).toEqual([['sine',0],['sine',0],['sine',0],['sine',0],['sine',0],['sine',0]]);const source=oscillator('source',110,37),parameters={...baseParameters,layerLayout:'circle' as const,layerRotation:'fixed' as const,angleStep:45,angleOffset:10};expect(layerOrigin(1,4,parameters).x).toBeCloseTo(400*Math.cos(55*Math.PI/180),8);expect(layerOrigin(1,4,parameters).y).toBeCloseTo(400*Math.sin(55*Math.PI/180),8);expect(layerDirectionDegrees(source.direction,1,4,parameters)).toBe(55);expect(source.direction).toBe(37);expect(layerDirectionDegrees(source.direction,2,4,{...parameters,layerRotation:'none'})).toBe(10);expect(layerDirectionDegrees(source.direction,2,4,{...parameters,layerRotation:'even'})).toBe(190);expect(layerDirectionDegrees(source.direction,2,4,{...parameters,layerLayout:'line',layerRotation:'even'})).toBe(47)});

test('one engine and canvas persist across visualization and lesson changes',async({page})=>{await installAudioMock(page);await page.goto('/lab/dsp-for-artists/audio-processing');const canvas=page.locator('canvas');await expect(canvas).toBeVisible();await canvas.evaluate(node=>{(node as HTMLCanvasElement&{token?:string}).token='persistent'});await page.getByRole('button',{name:'Unmute audio'}).click();await expect.poll(async()=>(await metrics(page)).contexts).toBe(1);await expand(page,'spectrum');await selectSegment(page,'Visualization: Time');await expect(page.locator('canvas[aria-label="spectrogram audio visualization"]')).toBeVisible();await page.getByRole('link',{name:'Next'}).click();await expect(page).toHaveURL(/interference-patterns/);expect(await page.locator('canvas').evaluate(node=>(node as HTMLCanvasElement&{token?:string}).token)).toBe('persistent');expect((await metrics(page)).contexts).toBe(1)});

test('lesson sketches retain independent oscillator arrays across navigation refresh and reset',async({page})=>{await page.goto('/lab/dsp-for-artists/audio-processing');await expect(page.getByRole('combobox',{name:'Oscillator count'})).toHaveText('1');let first=await expand(page,'oscillator-1');await first.getByLabel('Frequency precise value').fill('210');await page.getByRole('link',{name:'Next'}).click();await expect(page).toHaveURL(/interference-patterns/);await expect(page.getByRole('combobox',{name:'Oscillator count'})).toHaveText('2');first=await expand(page,'oscillator-1');await first.getByLabel('Frequency precise value').fill('310');await setOscillatorCount(page,3);await expect(page.locator('[data-control-section^=oscillator-]')).toHaveCount(3);await page.getByRole('link',{name:'Previous'}).click();await expect(page.getByRole('combobox',{name:'Oscillator count'})).toHaveText('1');first=await expand(page,'oscillator-1');await expect(first.getByLabel('Frequency precise value')).toHaveValue('210');await page.reload();await expect(page.getByRole('combobox',{name:'Oscillator count'})).toHaveText('1');first=await expand(page,'oscillator-1');await expect(first.getByLabel('Frequency precise value')).toHaveValue('210');await page.getByRole('link',{name:'Next'}).click();await expect(page.getByRole('combobox',{name:'Oscillator count'})).toHaveText('3');first=await expand(page,'oscillator-1');await expect(first.getByLabel('Frequency precise value')).toHaveValue('310');await page.getByRole('button',{name:'Restore lesson defaults'}).click();await expect(page.getByRole('combobox',{name:'Oscillator count'})).toHaveText('2');await page.getByRole('link',{name:'Previous'}).click();first=await expand(page,'oscillator-1');await expect(first.getByLabel('Frequency precise value')).toHaveValue('210')});

test('oscillator count preserves remaining settings and reset all lesson sketches is explicit',async({page})=>{await page.goto('/lab/dsp-for-artists/make-some-art');await expect(page.getByRole('combobox',{name:'Oscillator count'})).toHaveText('3');await setOscillatorCount(page,5);let third=await expand(page,'oscillator-3');await third.getByLabel('Frequency precise value').fill('333');await setOscillatorCount(page,3);await expect(page.locator('[data-control-section^=oscillator-]')).toHaveCount(3);third=await expand(page,'oscillator-3');await expect(third.getByLabel('Frequency precise value')).toHaveValue('333');await page.getByRole('button',{name:'Reset all lesson sketches'}).click();await expect(page.getByRole('combobox',{name:'Oscillator count'})).toHaveText('3');await page.getByRole('link',{name:'Previous'}).click();await expect(page.getByRole('combobox',{name:'Oscillator count'})).toHaveText('2');await page.getByRole('link',{name:'Previous'}).click();await expect(page.getByRole('combobox',{name:'Oscillator count'})).toHaveText('1')});

test('shared sketch parameters apply only to the addressed lesson',async({page})=>{const audio={...baseParameters,oscillators:[{...oscillator('oscillator-1',123)}]},interference={...baseParameters,...lessons[1].defaults,oscillators:[{...oscillator('oscillator-1',234)},{...oscillator('oscillator-2',345)}]},shared={...interference,oscillators:[{...oscillator('oscillator-1',777)},{...oscillator('oscillator-2',888)}]},encoded=encodeSketch(shared);await page.addInitScript(({audio,interference})=>sessionStorage.setItem('dsp-for-artists:v3:lessons',JSON.stringify({'audio-processing':audio,'interference-patterns':interference})),{audio,interference});await page.goto(`/lab/dsp-for-artists/interference-patterns?sketch=${encoded}`);let first=await expand(page,'oscillator-1');await expect(first.getByLabel('Frequency precise value')).toHaveValue('777');await page.getByRole('link',{name:'Previous'}).click();first=await expand(page,'oscillator-1');await expect(first.getByLabel('Frequency precise value')).toHaveValue('123')});

test('pause removes an oscillator from generation and every visual source',async({page})=>{const first={...oscillator('oscillator-1',220),playing:true},second={...oscillator('oscillator-2',330),playing:false},parameters={...baseParameters,mode:'pressure' as const,oscillators:[first,second]};expect(visualSources(parameters).map(source=>source.frequency)).toEqual([220]);expect(visualSources({...parameters,mode:'crest',oscillators:[{...first,playing:false},second]})).toHaveLength(0);await installAudioMock(page);await page.goto('/lab/dsp-for-artists/interference-patterns');await page.getByRole('button',{name:'Unmute audio'}).click();await expect.poll(async()=>(await metrics(page)).oscillators).toBe(1);const firstPanel=await expand(page,'oscillator-1'),secondPanel=await expand(page,'oscillator-2');await expect(firstPanel.getByRole('button',{name:'Pause'})).toBeVisible();await expect(secondPanel.getByRole('button',{name:'Play'})).toBeVisible();await firstPanel.getByRole('button',{name:'Pause'}).click();await expect(firstPanel.getByRole('button',{name:'Play'})).toBeVisible();await expect.poll(async()=>(await metrics(page)).stops).toBeGreaterThan(0);await firstPanel.getByRole('button',{name:'Play'}).click();await expect(firstPanel.getByRole('button',{name:'Pause'})).toBeVisible()});
test('microphone and oscillators analyze together while global mute leaves frames running',async({page})=>{await installAudioMock(page);await page.goto('/lab/dsp-for-artists/audio-processing');await setOscillatorCount(page,2);const microphone=await selectMicSlot(page,2);await expect(microphone.getByRole('button',{name:'Pause'})).toBeVisible();await expect.poll(async()=>(await metrics(page)).connections).toBeGreaterThan(5);expect(await metrics(page)).toMatchObject({contexts:1,microphones:1});await page.getByRole('button',{name:'Unmute audio'}).click();await page.getByRole('button',{name:'Mute audio'}).click();const before=(await metrics(page)).analyses;await expect.poll(async()=>(await metrics(page)).analyses).toBeGreaterThan(before);expect((await metrics(page)).stops).toBeLessThan((await metrics(page)).starts)});

test('plane microphone influence controls Pressure without accumulating input delay',async({page})=>{await installAudioMock(page);await page.goto('/lab/dsp-for-artists/interference-patterns');await setOscillatorCount(page,1);const microphone=await selectMicSlot(page,1),canvas=page.locator('canvas');const influence=microphone.getByLabel('Influence precise value');await expect(influence).toHaveValue('1.5');await influence.fill('0');await expect.poll(async()=>{const [minimum,maximum]=(await planeStats(page)).pressureRange;return maximum-minimum}).toBeLessThan(1e-6);await influence.fill('4');await expect.poll(async()=>{const [minimum,maximum]=(await planeStats(page)).pressureRange;return maximum-minimum}).toBeGreaterThan(.1);await expect.poll(async()=>Number(await canvas.getAttribute('data-plane-microphone-lag-samples'))).toBeLessThanOrEqual(2)});

test('three visualization choices follow FFT or CWT without replacing the canvas',async({page})=>{await page.goto('/lab/dsp-for-artists/audio-processing');const canvas=page.locator('canvas');await canvas.evaluate(node=>{(node as HTMLCanvasElement&{token?:string}).token='same'});const spectrum=await expand(page,'spectrum');for(const[label,aria]of[['Visualization: Spectrum','spectrum'],['Visualization: Pressure','pressure']]as const){await selectSegment(page,label);await expect(page.locator(`canvas[aria-label="${aria} audio visualization"]`)).toBeVisible()}await expect(page.getByRole('button',{name:'Visualization: Crest'})).toHaveCount(0);await selectSegment(page,'Visualization: Time');await expect(page.locator('canvas[aria-label="spectrogram audio visualization"]')).toBeVisible();await selectSegment(page,'Analysis: CWT');await expect(page.locator('canvas[aria-label="scalogram audio visualization"]')).toBeVisible();expect(await canvas.evaluate(node=>(node as HTMLCanvasElement&{token?:string}).token)).toBe('same');await expect(spectrum.getByText('CWT cycles')).toBeVisible()});

test('one spatial waveform path overlays every active source in every mode',async({page})=>{await installAudioMock(page);await page.goto('/lab/dsp-for-artists/audio-processing');await page.getByRole('button',{name:'Unmute audio'}).click();const canvas=page.locator('canvas');for(const mode of['Spectrum','Time','Pressure']){await selectSegment(page,`Visualization: ${mode}`);await expect.poll(async()=>await canvas.getAttribute('data-waveform-window')).toBe('12m');await expect.poll(async()=>await canvas.getAttribute('data-waveform-sources')).toBe('1')}await setOscillatorCount(page,2);const microphone=await selectMicSlot(page,2);await expect.poll(async()=>await canvas.getAttribute('data-waveform-sources')).toBe('2');const oscillatorPanel=await expand(page,'oscillator-1');await oscillatorPanel.getByRole('button',{name:'Pause'}).click();await expect.poll(async()=>await canvas.getAttribute('data-waveform-sources')).toBe('1');await microphone.getByRole('button',{name:'Pause'}).click();await expect.poll(async()=>await canvas.getAttribute('data-waveform-sources')).toBe('0')});

test('Separate Spectrum tracks a live analyzer for every active source',async({page})=>{await installAudioMock(page);await page.goto('/lab/dsp-for-artists/audio-processing');await page.getByRole('button',{name:'Unmute audio'}).click();const canvas=page.locator('canvas');await expect.poll(()=>canvas.getAttribute('data-spectrum-source-analyzers')).toBe('oscillator-1');await setOscillatorCount(page,2);await expect.poll(()=>canvas.getAttribute('data-spectrum-source-analyzers')).toBe('oscillator-1,oscillator-2');const first=await expand(page,'oscillator-1');await first.getByRole('button',{name:'Pause'}).click();await expect.poll(()=>canvas.getAttribute('data-spectrum-source-analyzers')).toBe('oscillator-2');await selectMicSlot(page,1);await expect.poll(()=>canvas.getAttribute('data-spectrum-source-analyzers')).toBe('oscillator-1,oscillator-2')});

test('layer source and radial geometry update Spectrum without remounting the shared waveform',async({page})=>{await installAudioMock(page);await page.goto('/lab/dsp-for-artists/audio-processing');await page.getByRole('button',{name:'Unmute audio'}).click();const canvas=page.locator('canvas');await canvas.evaluate(node=>{(node as HTMLCanvasElement&{token?:string}).token='composition'});const oscillatorPanel=await expand(page,'oscillator-1');await oscillatorPanel.getByRole('button',{name:'Band: low'}).click();const separateImage=await canvas.evaluate(node=>(node as HTMLCanvasElement).toDataURL()),expression=await expand(page,'expression');await expect(expression.getByRole('button',{name:'Layer source: Separate sources'})).toHaveAttribute('aria-pressed','true');await selectSegment(page,'Layer source: Combined output');await page.waitForTimeout(100);expect(await canvas.evaluate(node=>(node as HTMLCanvasElement).toDataURL())).not.toBe(separateImage);await expect(expression.getByRole('button',{name:'Layer source: Combined output'})).toHaveAttribute('aria-pressed','true');const layers=await expand(page,'layers');await selectSegment(page,'Wave geometry: Radial');expect(await canvas.evaluate(node=>(node as HTMLCanvasElement&{token?:string}).token)).toBe('composition');await expect(canvas).toHaveAttribute('data-waveform-window','12m')});

test('plane wave geometry, arrangement, and rotation are independent controls',async({page})=>{
  await installAudioMock(page);
  await page.goto('/lab/dsp-for-artists/interference-patterns');
  await page.getByRole('button',{name:'Unmute audio'}).click();
  const canvas=page.locator('canvas'),layers=await expand(page,'layers'),layout=layers.getByRole('combobox',{name:'Layer arrangement'});
  await expect.poll(async()=>(await metrics(page)).contexts).toBe(1);
  await page.setViewportSize({width:1300,height:700});
  await canvas.evaluate(node=>{(node as HTMLCanvasElement&{token?:string}).token='plane-controls'});
  await expect(layers.getByText('Layer rotation')).toHaveCount(0);await expect(layers.getByText('Layout radius')).toHaveCount(0);
  const second=await expand(page,'oscillator-2');await second.getByRole('button',{name:'Play'}).click();
  await expect.poll(async()=>await canvas.getAttribute('data-layer-directions')).toBe('0,0');
  await layout.click();await page.getByRole('option',{name:'Circle'}).click();
  await expect(layout).toHaveText(/Circle/);await expect(layers.getByText('Layout radius')).toBeVisible();await expect(layers.getByText('Layer rotation')).toBeVisible();
  await expect.poll(async()=>await canvas.getAttribute('data-layer-directions')).toBe('0,0');await expect.poll(async()=>await canvas.getAttribute('data-layer-origins')).toBe('400.00:0.00,400.00:0.00');
  await selectSegment(page,'Layer rotation: Evenly spaced');await expect.poll(async()=>await canvas.getAttribute('data-layer-directions')).toBe('0,180');await expect.poll(async()=>await canvas.getAttribute('data-layer-origins')).toBe('400.00:0.00,-400.00:0.00');
  await selectSegment(page,'Wave geometry: Radial');
  await selectSegment(page,'Layer rotation: Fixed step');
  await expect(second.getByLabel('Direction precise value')).toHaveValue('0');
  await expect(layers.getByText('Angle step')).toBeVisible();const step=layers.getByRole('slider',{name:'Angle step'});await step.fill('75');await expect.poll(async()=>await canvas.getAttribute('data-layer-directions')).toBe('0,75');await expect.poll(async()=>await canvas.getAttribute('data-layer-origins')).toBe('400.00:0.00,103.53:386.37');
  const first=await expand(page,'oscillator-1');
  await first.getByRole('button',{name:'Band: Low'}).click();
  await expect(first.getByRole('button',{name:'Band: Low'})).toHaveAttribute('aria-pressed','true');
  const spectrum=await expand(page,'spectrum');
  await selectSegment(page,'Analysis: CWT');
  await expect(page.getByRole('button',{name:'Analysis: CWT'})).toHaveAttribute('aria-pressed','true');
  expect(await canvas.evaluate(node=>(node as HTMLCanvasElement&{token?:string}).token)).toBe('plane-controls');
  await expect(spectrum.getByText('Diffusion')).toHaveCount(0);
  await expect(spectrum.getByText('Axis')).toHaveCount(0);
});

test('Pressure responds to waveform and switches layer signal sources without changing Source Edges',async({page})=>{await installAudioMock(page);await page.goto('/lab/dsp-for-artists/interference-patterns');await page.getByRole('button',{name:'Unmute audio'}).click();const canvas=page.locator('canvas'),first=await expand(page,'oscillator-1'),waveform=first.getByRole('combobox',{name:'Waveform'}),expression=await expand(page,'expression');await expect.poll(async()=>(await planeStats(page)).maximum-(await planeStats(page)).minimum).toBeGreaterThan(25);await expect(page.getByRole('button',{name:'Source edges: Combined'})).toHaveAttribute('aria-pressed','true');const separate=await canvas.evaluate(node=>(node as HTMLCanvasElement).toDataURL());await selectSegment(page,'Layer source: Combined output');await page.waitForTimeout(100);const combined=await canvas.evaluate(node=>(node as HTMLCanvasElement).toDataURL());expect(combined).not.toBe(separate);await expect(page.getByRole('button',{name:'Source edges: Combined'})).toHaveAttribute('aria-pressed','true');await waveform.click();await page.getByRole('option',{name:'Square'}).click();await page.waitForTimeout(100);expect(await canvas.evaluate(node=>(node as HTMLCanvasElement).toDataURL())).not.toBe(combined);await expect(expression.getByText('Layer source')).toBeVisible()});
test('Separated edges render under Separate Sources and Combined Output',async({page})=>{await installAudioMock(page);await page.goto('/lab/dsp-for-artists/interference-patterns');await page.getByRole('button',{name:'Unmute audio'}).click();await expand(page,'expression');await selectSegment(page,'Source edges: Separate');const second=await expand(page,'oscillator-2');await second.getByRole('button',{name:'Play'}).click();const canvas=page.locator('canvas');await page.waitForTimeout(100);const individual=await canvas.evaluate(node=>(node as HTMLCanvasElement).toDataURL());await selectSegment(page,'Layer source: Combined output');await page.waitForTimeout(100);const mixed=await canvas.evaluate(node=>(node as HTMLCanvasElement).toDataURL());expect(mixed).not.toBe(individual);await expect(page.getByRole('button',{name:'Source edges: Separate'})).toHaveAttribute('aria-pressed','true')});

test('Separate Pressure uses exposure across its continuous signed gradient',async({page})=>{await installAudioMock(page);await page.goto('/lab/dsp-for-artists/interference-patterns');await page.getByRole('button',{name:'Unmute audio'}).click();const expression=await expand(page,'expression'),exposure=expression.getByRole('slider',{name:'Exposure'});await selectSegment(page,'Source edges: Separate');await exposure.fill('40');await page.waitForTimeout(100);const strong=await planeStats(page);await exposure.fill('-20');await page.waitForTimeout(100);const soft=await planeStats(page);expect(strong.maximum-strong.minimum).toBeGreaterThan(soft.maximum-soft.minimum);expect(soft.maximum-soft.minimum).toBeGreaterThan(0)});

test('Separate Pressure can round its shared contour while retaining source colors',async({page})=>{await installAudioMock(page);await page.goto('/lab/dsp-for-artists/interference-patterns');await page.getByRole('button',{name:'Unmute audio'}).click();await expand(page,'expression');await selectSegment(page,'Source edges: Separate');await setOscillatorCount(page,2);const second=await expand(page,'oscillator-2');await second.getByRole('button',{name:'Play'}).click();const canvas=page.locator('canvas'),full=await canvas.evaluate(node=>(node as HTMLCanvasElement).toDataURL());await selectSegment(page,'Source edges: Masked');await page.waitForTimeout(100);const organic=await canvas.evaluate(node=>(node as HTMLCanvasElement).toDataURL()),chromatic=await canvas.evaluate(node=>{const data=(node as HTMLCanvasElement).getContext('2d')!.getImageData(0,0,(node as HTMLCanvasElement).width,(node as HTMLCanvasElement).height).data;for(let index=0;index<data.length;index+=16)if(Math.max(data[index],data[index+1],data[index+2])-Math.min(data[index],data[index+1],data[index+2])>8)return true;return false});expect(organic).not.toBe(full);expect(chromatic).toBe(true);await expect(page.getByRole('button',{name:'Source edges: Masked'})).toHaveAttribute('aria-pressed','true')});

test('Separate Pressure preserves source identity in grayscale',async({page})=>{await installAudioMock(page);await page.goto('/lab/dsp-for-artists/interference-patterns');await page.getByRole('button',{name:'Unmute audio'}).click();await expand(page,'expression');await selectSegment(page,'Source edges: Separate');const second=await expand(page,'oscillator-2');await second.getByRole('button',{name:'Play'}).click();const canvas=page.locator('canvas'),maximumChroma=()=>canvas.evaluate(node=>{const canvas=node as HTMLCanvasElement,ctx=canvas.getContext('2d')!,bounds=(canvas.dataset.visualBounds??`0,0,${canvas.width},${canvas.height}`).split(',').map(Number),data=ctx.getImageData(bounds[0],bounds[1],bounds[2],bounds[3]).data;let maximum=0;for(let index=0;index<data.length;index+=16)maximum=Math.max(maximum,Math.max(data[index],data[index+1],data[index+2])-Math.min(data[index],data[index+1],data[index+2]));return maximum});expect(await maximumChroma()).toBeGreaterThan(8);await selectSegment(page,'Color: Grayscale');await page.waitForTimeout(100);expect(await maximumChroma()).toBeLessThan(2);await selectSegment(page,'Source edges: Masked');await page.waitForTimeout(100);expect(await maximumChroma()).toBeLessThan(2)});

test('Combined Pressure keeps continuous palette mapping and hides RGB Blend',async({page})=>{await installAudioMock(page);await page.goto('/lab/dsp-for-artists/interference-patterns');await page.getByRole('button',{name:'Unmute audio'}).click();await expand(page,'expression');const layers=await expand(page,'layers'),canvas=page.locator('canvas'),maximumChroma=()=>canvas.evaluate(node=>{const canvas=node as HTMLCanvasElement,ctx=canvas.getContext('2d')!,bounds=(canvas.dataset.visualBounds??`0,0,${canvas.width},${canvas.height}`).split(',').map(Number),data=ctx.getImageData(bounds[0],bounds[1],bounds[2],bounds[3]).data;let maximum=0;for(let index=0;index<data.length;index+=16)maximum=Math.max(maximum,Math.max(data[index],data[index+1],data[index+2])-Math.min(data[index],data[index+1],data[index+2]));return maximum});await expect(layers.getByRole('combobox',{name:'RGB Blend'})).toHaveCount(0);expect(await maximumChroma()).toBeGreaterThan(8);await selectSegment(page,'Color: Grayscale');await page.waitForTimeout(100);expect(await maximumChroma()).toBeLessThan(2);await selectSegment(page,'Color: Different colors');await page.waitForTimeout(100);expect(await maximumChroma()).toBeGreaterThan(8)});

test('microphone sample blocks enter the plane field and disappear when disabled',async({page})=>{await installAudioMock(page);await page.goto('/lab/dsp-for-artists/interference-patterns');await setOscillatorCount(page,1);const microphone=await selectMicSlot(page,1);await expect.poll(async()=>{const [minimum,maximum]=(await planeStats(page)).pressureRange;return maximum-minimum}).toBeGreaterThan(.05);expect((await planeStats(page)).overlays).toBe(0);await microphone.getByRole('button',{name:'Pause'}).click();await expect.poll(async()=>{const stats=await planeStats(page);return{overlays:stats.overlays,range:stats.pressureRange}}).toEqual({overlays:0,range:[0,0]})});

test('opposite-phase sources cancel in the signed pressure composite',async({page})=>{const parameters={...baseParameters,mode:'pressure' as const,xSpacing:0,ySpacing:0,oscillators:[{...oscillator('a',110),waveform:'sine' as const,phase:0},{...oscillator('b',110),waveform:'sine' as const,phase:180}]};await installAudioMock(page);await page.goto(`/lab/dsp-for-artists/interference-patterns?sketch=${encodeSketch(parameters)}`);await page.getByRole('button',{name:'Unmute audio'}).click();await expect.poll(async()=>{const [minimum,maximum]=(await planeStats(page)).pressureRange;return Math.max(Math.abs(minimum),Math.abs(maximum))}).toBeLessThan(1e-6);const [minimum,maximum]=(await planeStats(page)).pressureRange;expect(Math.max(Math.abs(minimum),Math.abs(maximum))).toBeLessThan(1e-6)});

test('time-frequency history honors frequency axis and scrolls without remounting',async({page})=>{await installAudioMock(page);await page.goto('/lab/dsp-for-artists/audio-processing');await page.getByRole('button',{name:'Unmute audio'}).click();await expand(page,'spectrum');await selectSegment(page,'Visualization: Time');const canvas=page.locator('canvas');await canvas.evaluate(node=>{(node as HTMLCanvasElement&{token?:string}).token='history'});await page.waitForTimeout(180);const first=await canvas.evaluate(node=>(node as HTMLCanvasElement).toDataURL());await page.waitForTimeout(180);const scrolled=await canvas.evaluate(node=>(node as HTMLCanvasElement).toDataURL());expect(scrolled).not.toBe(first);await selectSegment(page,'Axis: Linear');await page.waitForTimeout(100);const linear=await canvas.evaluate(node=>(node as HTMLCanvasElement).toDataURL());expect(linear).not.toBe(scrolled);expect(await canvas.evaluate(node=>(node as HTMLCanvasElement&{token?:string}).token)).toBe('history')});

test('conditional controls and independent accordions behave declaratively',async({page})=>{await page.goto('/lab/dsp-for-artists/audio-processing');const mic=page.locator('[data-control-section=microphone]'),osc=page.locator('[data-control-section=oscillator-1]'),spectrum=page.locator('[data-control-section=spectrum]');await expect(mic).toHaveCount(0);await expect(osc.locator('.MuiAccordionDetails-root')).toBeVisible();await spectrum.getByRole('button').click();await expect(osc.locator('.MuiAccordionDetails-root')).toBeVisible();await expect(spectrum.locator('.MuiAccordionDetails-root')).toBeVisible();await expect(spectrum.getByText('FFT window')).toBeVisible();await selectSegment(page,'Analysis: CWT');await expect(spectrum.getByText('FFT window')).toHaveCount(0);await expect(spectrum.getByText('CWT cycles')).toBeVisible();await selectSegment(page,'Visualization: Pressure');await expect(page.locator('[data-control-section=expression]')).toBeVisible();await expand(page,'expression');await expect(page.getByText('Spatial scale')).toHaveCount(0);await expect(page.getByText('Propagation speed')).toHaveCount(0);await expect(page.getByText('Layer source')).toBeVisible();await expect(page.getByText('Pulse depth')).toHaveCount(0);await selectSegment(page,'RMS pulse: Thickness');await expect(page.getByText('Pulse depth')).toBeVisible()});
test('Pressure edge choices remain independent of layer source and view-specific blends persist',async({page})=>{
 await page.goto('/lab/dsp-for-artists/audio-processing');
 const layers=await expand(page,'layers'),amplitude=layers.getByRole('combobox',{name:'Amplitude Blend'});
 await amplitude.click();await page.getByRole('option',{name:'Add'}).click();
 await selectSegment(page,'Visualization: Pressure');await expand(page,'expression');
 for(const source of['Separate sources','Combined output']){
  await selectSegment(page,`Layer source: ${source}`);
  for(const edge of['Separate','Masked','Combined']){
   await selectSegment(page,`Source edges: ${edge}`);
   await expect(page.getByRole('button',{name:`Source edges: ${edge}`})).toHaveAttribute('aria-pressed','true');
  }
 }
 await selectSegment(page,'Source edges: Masked');
 const rgb=layers.getByRole('combobox',{name:'RGB Blend'});await rgb.click();await page.getByRole('option',{name:'Screen'}).click();
 await selectSegment(page,'Visualization: Spectrum');await expect(layers.getByRole('combobox',{name:'Amplitude Blend'})).toHaveText(/Add/);
 await selectSegment(page,'Visualization: Pressure');await expect(layers.getByRole('combobox',{name:'RGB Blend'})).toHaveText(/Screen/);
 await expect(page.getByRole('button',{name:'Source edges: Masked'})).toHaveAttribute('aria-pressed','true');
});



test('Sandbox paints its initial canvas before any control interaction',async({page})=>{await page.goto('/lab/dsp-for-artists/make-some-art');const canvas=page.locator('canvas');await expect(canvas).toBeVisible();await expect.poll(async()=>await canvas.getAttribute('data-visual-bounds')).not.toBeNull();const result=await canvas.evaluate(node=>{const canvas=node as HTMLCanvasElement,rect=canvas.getBoundingClientRect(),data=canvas.getContext('2d')!.getImageData(0,0,canvas.width,canvas.height).data;let nonzero=0;for(let index=0;index<data.length;index+=64)if(data[index]||data[index+1]||data[index+2])nonzero++;return{width:canvas.width,height:canvas.height,cssWidth:rect.width,cssHeight:rect.height,nonzero}});expect(result.width).toBeGreaterThan(1);expect(result.height).toBeGreaterThan(1);expect(result.cssWidth).toBeGreaterThan(1);expect(result.cssHeight).toBeGreaterThan(1);expect(result.nonzero).toBeGreaterThan(0)});

test('Pressure RGB Blend changes display after preserving the same signed sum',async({page})=>{await installAudioMock(page);await page.goto('/lab/dsp-for-artists/interference-patterns');await page.getByRole('button',{name:'Unmute audio'}).click();await expand(page,'expression');await selectSegment(page,'Source edges: Separate');const canvas=page.locator('canvas'),layers=await expand(page,'layers'),blend=layers.getByRole('combobox',{name:'RGB Blend'});await expect.poll(async()=>await canvas.getAttribute('data-plane-pressure-range')).not.toBeNull();const before=await planeStats(page),multiply=await canvas.evaluate(node=>(node as HTMLCanvasElement).toDataURL());await blend.click();await page.getByRole('option',{name:'Screen'}).click();await page.waitForTimeout(120);const after=await planeStats(page),screen=await canvas.evaluate(node=>(node as HTMLCanvasElement).toDataURL());expect(screen).not.toBe(multiply);expect(before.pressureRange[1]-before.pressureRange[0]).toBeGreaterThan(0);expect(after.pressureRange[1]-after.pressureRange[0]).toBeGreaterThan(0)});
test('canvas survives responsive navigation changes and legacy controls never mount',async({page})=>{await page.setViewportSize({width:1280,height:800});await page.goto('/lab/dsp-for-artists/audio-processing');const canvas=page.locator('canvas');await canvas.evaluate(node=>{(node as HTMLCanvasElement&{token?:string}).token='layout'});const navToggle=page.getByRole('button',{name:/collapse navigation|expand navigation/i});if(await navToggle.count()){await navToggle.click();expect(await canvas.evaluate(node=>(node as HTMLCanvasElement&{token?:string}).token)).toBe('layout')}await expect(page.locator('iframe')).toHaveCount(0);await expect(page.locator('input[type=color]')).toHaveCount(0)});

test('presentation receives oscillator state and live analysis',async({page})=>{await installAudioMock(page);await page.goto('/lab/dsp-for-artists/make-some-art');await page.getByRole('button',{name:'Unmute audio'}).click();const popupPromise=page.waitForEvent('popup');await page.getByRole('button',{name:'More tutorial actions'}).click();await page.getByRole('menuitem',{name:'Open Presentation Window'}).click();const presentation=await popupPromise;await expect(presentation.locator('canvas[aria-label="spectrum audio visualization"]')).toBeVisible();await expect(presentation.getByText('Waiting for the tutorial window…')).toHaveCount(0);await presentation.close()});

test('invalid persisted controls cannot crash the renderer',async({page})=>{const errors:string[]=[];page.on('pageerror',error=>errors.push(error.message));await page.addInitScript(()=>sessionStorage.setItem('dsp-for-artists:v3:lessons',JSON.stringify({'audio-processing':{oscillators:[{id:'bad',frequency:NaN}],palette:'missing'}})));await page.goto('/lab/dsp-for-artists/audio-processing');await expect(page.locator('canvas')).toBeVisible();await page.waitForTimeout(200);expect(errors).toEqual([])});

test('mic slots share capture and retain independent settings across source changes',async({page})=>{
  await installAudioMock(page);
  await page.goto('/lab/dsp-for-artists/audio-processing');
  await setOscillatorCount(page,2);
  const first=await expand(page,'oscillator-1');
  await first.getByLabel('Frequency precise value').fill('222');
  await selectMicSlot(page,1);
  await first.getByLabel('Gain precise value').fill('12');
  const second=await selectMicSlot(page,2);
  await expect(second.getByLabel('Gain precise value')).toHaveValue('0');
  await expect.poll(async()=>(await metrics(page)).microphones).toBe(1);
  await expect(page.locator('canvas')).toHaveAttribute('data-spectrum-source-analyzers','oscillator-1,oscillator-2');
  await first.getByRole('button',{name:'Source: Oscillator'}).click();
  await expect(first.getByLabel('Frequency precise value')).toHaveValue('222');
  await selectMicSlot(page,1);
  await expect(first.getByLabel('Gain precise value')).toHaveValue('12');
  await first.getByRole('button',{name:'Pause'}).click();
  expect((await metrics(page)).trackStops).toBe(0);
  await second.getByRole('button',{name:'Pause'}).click();
  await expect.poll(async()=>(await metrics(page)).trackStops).toBe(1);
});

test('Connect microphone reports blocked permission and retries',async({page})=>{
  await installAudioMock(page,true);
  await page.goto('/lab/dsp-for-artists/audio-processing');
  const panel=await selectMicSlot(page,1,false);
  await panel.getByRole('button',{name:'Connect microphone'}).click();
  await expect(panel.getByRole('alert')).toContainText('Microphone access was blocked');
  await panel.getByRole('button',{name:'Connect microphone'}).click();
  await expect(panel.getByRole('alert')).toHaveCount(0);
  await expect(panel.getByRole('button',{name:'Connect microphone'})).toHaveCount(0);
  await expect.poll(async()=>(await metrics(page)).microphones).toBe(1);
});

test('a paused Mic slot can connect directly in the Interference lesson',async({page})=>{
  await installAudioMock(page);
  await page.goto('/lab/dsp-for-artists/interference-patterns');
  const panel=await selectMicSlot(page,2,false);
  const connect=panel.getByRole('button',{name:'Connect microphone'});
  await expect(connect).toBeEnabled();
  expect((await metrics(page)).microphones).toBe(0);
  await connect.click();
  await expect(panel.getByRole('status')).toHaveText('Microphone connected');
  await expect.poll(async()=>(await metrics(page)).microphones).toBe(1);
  await expect(page.locator('canvas')).toHaveAttribute('data-waveform-sources','2');
});

test('legacy microphone sketches preserve their oscillator and mic settings',()=>{
  const legacy={...baseParameters,microphone:{...baseParameters.microphone,enabled:true,gainDb:12,direction:75}};
  const current=migrateLegacyMicrophone({...baseParameters,...decodeSketch(encodeSketch(legacy))});
  expect(current.oscillators[0]).toEqual(legacy.oscillators[0]);
  expect(current.oscillators[1]).toMatchObject({source:'mic',mic:{gainDb:12,direction:75}});
  expect(current.microphone.enabled).toBe(false);
  expect(migrateLegacyMicrophone(current)).toEqual(current);
  expect(decodeSketch(encodeSketch(current)).oscillators).toEqual(current.oscillators);
});
test('time view hides visual-only controls and keeps the expression panel',async({page})=>{
  await page.goto('/lab/dsp-for-artists/interference-patterns');await selectSegment(page,'Visualization: Time');
  await expect(page.locator('[data-control-section=layers]')).toHaveCount(0);
  const oscillatorPanel=await expand(page,'oscillator-1'),expression=await expand(page,'expression');
  await expect(oscillatorPanel.getByRole('button',{name:'Show/Hide'})).toHaveCount(0);
  await expect(oscillatorPanel.getByText('Direction')).toHaveCount(0);
  await expect(oscillatorPanel.getByText('Phase')).toHaveCount(0);
  await expect(oscillatorPanel.getByText('Band')).toHaveCount(0);
  await expect(expression.getByText('Exposure')).toBeVisible();await expect(expression.getByText('Diffusion')).toBeVisible();
});

test('canvas backing store follows device pixels and navigation opener clears the title',async({page})=>{
  await page.setViewportSize({width:1280,height:800});await page.goto('/lab/dsp-for-artists/audio-processing');
  const canvas=page.locator('canvas');await expect(canvas).toBeVisible();await expect.poll(()=>canvas.evaluate(node=>{const canvas=node as HTMLCanvasElement,rect=canvas.getBoundingClientRect();return canvas.width===Math.round(rect.width*devicePixelRatio)&&canvas.height===Math.round(rect.height*devicePixelRatio)&&rect.width>0&&rect.height>0})).toBe(true);
  await page.getByRole('button',{name:'Collapse navigation'}).click();const opener=page.getByRole('button',{name:'Open navigation'}),title=page.getByRole('heading',{name:'Harmonics'});await expect(opener).toBeVisible();const[openerBox,titleBox]=await Promise.all([opener.boundingBox(),title.boundingBox()]);expect(titleBox!.y).toBeGreaterThanOrEqual(openerBox!.y+openerBox!.height);
});

test('lesson defaults set activation, visualization, orientation, and accordion expansion',async({page})=>{
  await page.goto('/lab/dsp-for-artists/audio-processing');
  await expect(page.getByRole('button',{name:'Visualization: Spectrum'})).toHaveAttribute('aria-pressed','true');
  await expect(page.locator('[data-control-section=microphone]')).toHaveCount(0);
  const harmonic=page.locator('[data-control-section=oscillator-1]');await expect(harmonic.locator('.MuiAccordionDetails-root')).toBeVisible();await expect(harmonic.getByRole('button',{name:'Pause'})).toBeVisible();await expect(harmonic.getByLabel('Direction precise value')).toHaveValue('0');await expect(harmonic.getByRole('combobox',{name:'Waveform'})).toHaveText(/sine/i);
  await page.getByRole('link',{name:'Next'}).click();await expect(page.getByRole('button',{name:'Visualization: Pressure'})).toHaveAttribute('aria-pressed','true');
  const first=page.locator('[data-control-section=oscillator-1]'),second=page.locator('[data-control-section=oscillator-2]');await expect(first.locator('.MuiAccordionDetails-root')).toBeVisible();await expect(second.locator('.MuiAccordionDetails-root')).toBeVisible();await expect(first.getByRole('button',{name:'Pause'})).toBeVisible();await expect(second.getByRole('button',{name:'Play'})).toBeVisible();
  await first.getByLabel('Frequency precise value').fill('310');await page.getByRole('link',{name:'Previous'}).click();await page.getByRole('link',{name:'Next'}).click();await expect(first.getByLabel('Frequency precise value')).toHaveValue('310');
  await page.getByRole('button',{name:'Restore lesson defaults'}).click();await expect(first.getByLabel('Frequency precise value')).toHaveValue('110');await expect(second.getByRole('button',{name:'Play'})).toBeVisible();
  await page.getByRole('link',{name:'Next'}).click();await expect(page.getByRole('button',{name:'Visualization: Spectrum'})).toHaveAttribute('aria-pressed','true');await expand(page,'layers');await expect(page.getByRole('button',{name:'Wave geometry: Radial'})).toHaveAttribute('aria-pressed','true');await expect(page.getByRole('combobox',{name:'Oscillator count'})).toHaveText('3');
});

test('zero oscillators leaves a valid microphone-independent canvas',async({page})=>{
  await installAudioMock(page);await page.goto('/lab/dsp-for-artists/audio-processing');await page.getByRole('button',{name:'Unmute audio'}).click();
  await setOscillatorCount(page,0);await expect(page.getByRole('combobox',{name:'Oscillator count'})).toHaveText('0');await expect(page.locator('[data-control-section^=oscillator-]')).toHaveCount(0);await expect(page.locator('canvas')).toBeVisible();
  await expect.poll(async()=>(await metrics(page)).stops).toBeGreaterThan(0);
  await setOscillatorCount(page,1);await selectMicSlot(page,1);await expect.poll(async()=>(await metrics(page)).microphones).toBe(1);await expect(page.locator('canvas')).toBeVisible();
});

test('wide and narrow canvases contain complete visual fields below the waveform',async({page})=>{
  await installAudioMock(page);await page.setViewportSize({width:1440,height:900});await page.goto('/lab/dsp-for-artists/audio-processing');await page.getByRole('button',{name:'Unmute audio'}).click();
  for(const viewport of[{width:1440,height:900},{width:390,height:844}]){
    await page.setViewportSize(viewport);if(viewport.width<1200)await page.getByRole('button',{name:'Controls'}).click();
    const canvas=page.locator('canvas');await expect.poll(async()=>await canvas.getAttribute('data-visual-bounds')).not.toBeNull();
    for(const mode of['Spectrum','Time'] as const){await selectSegment(page,`Visualization: ${mode}`);await expect.poll(async()=>await canvas.getAttribute('data-visual-bounds')).not.toBeNull();const result=await canvas.evaluate(node=>{const canvas=node as HTMLCanvasElement,rect=canvas.getBoundingClientRect(),values=(canvas.dataset.visualBounds??'').split(',').map(Number),pixel=canvas.getContext('2d')!.getImageData(Math.max(0,Math.floor(canvas.width-1)),Math.max(0,Math.floor(canvas.height/2)),1,1).data;return{rect:{width:rect.width,height:rect.height},x:values[0],y:values[1],side:values[2],right:values[0]+values[2],bottom:values[1]+values[3],edgeAlpha:pixel[3]}});expect(result.x).toBeGreaterThanOrEqual(0);expect(result.y).toBeGreaterThan(0);expect(result.right).toBeLessThanOrEqual(result.rect.width+.01);expect(result.bottom).toBeLessThanOrEqual(result.rect.height+.01);expect(result.side).toBeCloseTo(Math.min(result.rect.width,result.rect.height-result.y),0);expect(result.edgeAlpha).toBe(255)}
  }
});

test('DSP rendering caps its internal raster and reuses cached spectrum geometry',async({page})=>{
  await installAudioMock(page);await page.setViewportSize({width:1440,height:900});await page.goto('/lab/dsp-for-artists/audio-processing');await page.getByRole('button',{name:'Unmute audio'}).click();const canvas=page.locator('canvas');
  await expect.poll(()=>canvas.getAttribute('data-internal-raster')).toBe('480x480');await expect.poll(async()=>Number(await canvas.getAttribute('data-spectrum-geometry-builds'))).toBeGreaterThan(0);const builds=Number(await canvas.getAttribute('data-spectrum-geometry-builds'));await page.waitForTimeout(180);expect(Number(await canvas.getAttribute('data-spectrum-geometry-builds'))).toBe(builds);
  await expand(page,'layers');await selectSegment(page,'Wave geometry: Radial');await expect.poll(async()=>Number(await canvas.getAttribute('data-spectrum-geometry-builds'))).toBeGreaterThan(builds);await expect(canvas).toHaveAttribute('data-internal-raster','480x480');
});

test('Electric Sea input combines stream snapshots, limits voices, restores manual state, and cleans up',async({page})=>{
  let socket!:WebSocketRoute;const commands:Array<Record<string,unknown>>=[];
  await page.routeWebSocket('wss://rf.postoccupancy.com',ws=>{socket=ws;ws.onMessage(raw=>commands.push(JSON.parse(String(raw))))});
  await installAudioMock(page);
  await page.goto('/lab/dsp-for-artists/audio-processing');
  const input=page.locator('[data-control-section=input]');
  await expect(page.getByRole('button',{name:'Unmute audio'})).toBeVisible();
  await setOscillatorCount(page,2);
  await input.getByRole('button',{name:'Input: Electric Sea'}).click();
  socket.send(JSON.stringify({type:'resident_voices',device:'osc/indoor-sky/temperature',ready:true,voices:[{id:1,active:true,frequencyHz:.05,confidence:.8}]}));
  socket.send(JSON.stringify({type:'resident_voices',device:'osc/electric-sky/rms',ready:true,voices:[{id:1,active:true,frequencyHz:.1,confidence:.7}]}));
  await expect(input.getByRole('status')).toContainText('Connected · 2 available · 2 allocated');
  await expect(page.getByRole('button',{name:'Unmute audio'})).toBeVisible();
  await input.getByRole('combobox',{name:'Device / stream'}).click();
  await expect(page.getByRole('option',{name:'osc/indoor-sky/temperature'})).toBeVisible();
  await expect(page.getByRole('option',{name:'osc/electric-sky/rms'})).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(input.getByRole('slider',{name:'Maximum Voices'})).toHaveCount(0);
  await setOscillatorCount(page,1);
  await expect(input.getByRole('status')).toContainText('2 available · 1 allocated');
  socket.send(JSON.stringify({type:'resident_voices',device:'osc/indoor-sky/temperature',ready:false,voices:[]}));
  await expect(input.getByRole('status')).toContainText('1 available · 1 allocated');
  await input.getByRole('button',{name:'Input: Manual Oscillators'}).click();
  await expect(page.getByRole('combobox',{name:'Oscillator count'})).toHaveText('1');
  await expect(page.getByLabel('Frequency precise value')).toHaveValue('110');
  await page.getByRole('navigation').getByRole('link',{name:'Electric Sea',exact:true}).click();
  await expect.poll(()=>commands.some(command=>command.type==='resident_subscribe'&&command.enabled===false)).toBe(true);
});

test('Electric Sea Mic substitution keeps other slot assignments and reserves the original voice',async({page})=>{
  let socket!:WebSocketRoute;
  await page.routeWebSocket('wss://rf.postoccupancy.com',ws=>{socket=ws});
  await installAudioMock(page);
  await page.goto('/lab/dsp-for-artists/audio-processing');
  await setOscillatorCount(page,3);
  await selectSegment(page,'Input: Electric Sea');
  const send=(confidence:number)=>socket.send(JSON.stringify({type:'resident_voices',device:'stream-a',ready:true,voices:[
    {id:11,active:true,frequencyHz:confidence===1?.05:.08,confidence},
    {id:22,active:true,frequencyHz:.1,confidence:.7},
    {id:33,active:true,frequencyHz:.2,confidence:.6},
  ]}));
  send(1);
  const first=await expand(page,'oscillator-1'),third=await expand(page,'oscillator-3');
  await expect(first.getByText('stream-a::11')).toBeVisible();
  await expect(first.getByLabel('Level precise value')).toHaveValue('-9');
  await expect(first.getByRole('slider',{name:'Frequency',exact:true})).toBeDisabled();
  await expect(first.getByRole('slider',{name:'Confidence',exact:true})).toBeDisabled();
  await expect(first.getByLabel('Confidence precise value')).toHaveValue('100');
  await expect(first.getByRole('slider',{name:'Level',exact:true})).toBeDisabled();
  await expect(first.getByLabel('Level precise value')).toHaveAttribute('readonly','');
  const levelPosition=await first.getByRole('slider',{name:'Level',exact:true}).inputValue();
  const frequencyPosition=await first.getByRole('slider',{name:'Frequency',exact:true}).inputValue();
  const frequencyValue=await first.getByLabel('Frequency precise value').inputValue();
  await expect(third.getByText('stream-a::33')).toBeVisible();

  const second=await selectMicSlot(page,2);
  await expect(second.getByText('Microphone connected')).toBeVisible();
  await expect(page.getByText('stream-a::22')).toHaveCount(0);
  send(.5);
  await expect(first.getByLabel('Confidence precise value')).toHaveValue('50');
  await expect(first.getByRole('slider',{name:'Confidence',exact:true})).toHaveValue('50');
  await expect(first.getByLabel('Level precise value')).toHaveValue('-15.02');
  await expect(first.getByRole('slider',{name:'Level',exact:true})).not.toHaveValue(levelPosition);
  await expect(first.getByRole('slider',{name:'Frequency',exact:true})).not.toHaveValue(frequencyPosition);
  await expect(first.getByLabel('Frequency precise value')).not.toHaveValue(frequencyValue);
  await expect(first.getByText('stream-a::11')).toBeVisible();
  await expect(third.getByText('stream-a::33')).toBeVisible();
  await second.getByRole('button',{name:'Source: Voice'}).click();
  await expect(second.getByText('stream-a::22')).toBeVisible();
  await expect.poll(async()=>(await metrics(page)).trackStops).toBe(1);
});

test('Relative spectrum uses the median of powers and handles silent bands', () => {
  expect([...relativeSpectrum([-40, -40], [100, 110])]).toEqual([0, 0]);
  expect([...relativeSpectrum([NaN, -120], [100, 110])]).toEqual([0, 0]);
  expect([...relativeSpectrum([-40, 0, -40], [100, 110, 120])]).toEqual([0, 1, 0]);
  const result = relativeSpectrum([0, -10, 0, -10, -10], [100, 110, 400, 410, 420]);
  expect(result[0]).toBeCloseTo(Math.log2(1 / .55) / Math.log2(10));
  expect(result[2]).toBe(1);
});

test('Spectrum display bands preserve native samples and narrow peaks', () => {
  const values = new Float32Array([0, 1, 0, .5, 0]);
  expect(resampleSpectrumDisplay(values, values.length)).toBe(values);
  expect([...resampleSpectrumDisplay(values, 2)]).toEqual([1, .5]);
  expect([...resampleSpectrumDisplay(new Float32Array([0, 1]), 3)]).toEqual([0, .5, 1]);
  expect(baseParameters.spectrumDisplayBands).toBe(256);
  expect(decodeSketch(encodeSketch({...baseParameters, spectrumDisplayBands:2}))).toMatchObject({spectrumDisplayBands:2});
});

async function selectDisplayBands(page: Page, count: number) {
  const control = page.getByRole('combobox', {name: 'Display bands'});
  await control.click();
  await page.getByRole('option', {name: String(count), exact: true}).click();
  await expect(control).toHaveText(String(count));
}

test('Spectrum display bands update the canvas and survive a sketch link', async ({page, context}) => {
  await installAudioMock(page);
  await page.addInitScript(() => {
    Object.defineProperty(navigator, 'clipboard', {
      value: {writeText: async (url: string) => { document.documentElement.dataset.copiedSketch = url; }},
    });
  });
  await page.goto('/lab/dsp-for-artists/audio-processing');
  await page.getByRole('button', {name: 'Unmute audio'}).click();
  const spectrum = await expand(page, 'spectrum');
  const control = spectrum.getByRole('combobox', {name: 'Display bands'});
  const canvas = page.locator('canvas[aria-label="spectrum audio visualization"]');
  await expect(control).toHaveText('256');
  await expect(canvas).toHaveAttribute('data-spectrum-geometry-builds', /^[1-9]/);
  await canvas.evaluate(node => { (node as HTMLCanvasElement).dataset.testIdentity = 'original'; });

  for (const mode of ['Raw', 'Relative']) {
    await selectSegment(page, `Spectrum: ${mode}`);
    for (const count of [2, 16, 512, 256]) {
      const previous = Number(await canvas.getAttribute('data-spectrum-geometry-builds'));
      await selectDisplayBands(page, count);
      await expect.poll(async () => Number(await canvas.getAttribute('data-spectrum-geometry-builds'))).toBeGreaterThan(previous);
      await expect(canvas).toHaveAttribute('data-test-identity', 'original');
      await expect(spectrum.getByRole('combobox', {name: 'FFT window'})).toHaveText('2048');
    }
  }

  await selectDisplayBands(page, 512);
  for (const mode of ['Time', 'Pressure']) {
    await selectSegment(page, `Visualization: ${mode}`);
    await expect(control).toHaveCount(0);
  }
  await selectSegment(page, 'Visualization: Spectrum');
  await expect(control).toHaveText('512');
  await page.getByRole('button', {name: 'More tutorial actions'}).click();
  await page.getByRole('menuitem', {name: 'Copy Sketch Link'}).click();
  await expect(page.locator('html')).toHaveAttribute('data-copied-sketch', /[?&]sketch=/);
  const shared = await context.newPage();
  await shared.goto((await page.locator('html').getAttribute('data-copied-sketch'))!);
  await expand(shared, 'spectrum');
  await expect(shared.getByRole('combobox', {name: 'Display bands'})).toHaveText('512');
});

test('Spectrum display bands nine-layer benchmark', async ({page}, testInfo) => {
  const benchmarkCwt = process.env.DSP_SPECTRUM_BENCHMARK === 'cwt';
  test.skip(!benchmarkCwt && process.env.DSP_SPECTRUM_BENCHMARK !== '1', 'Opt-in timing benchmark');
  test.setTimeout(120_000);
  await page.setViewportSize({width: 1440, height: 900});
  await installAudioMock(page);
  await page.addInitScript(() => {
    const request = window.requestAnimationFrame.bind(window);
    const put = CanvasRenderingContext2D.prototype.putImageData;
    const frames: {start: number; duration: number}[] = [];
    let frameUploaded = false;
    CanvasRenderingContext2D.prototype.putImageData = function (...args: [ImageData, number, number] | [ImageData, number, number, number, number, number, number]) {
      const result = Reflect.apply(put, this, args);
      if (args[0].width === args[0].height && this.canvas.width === args[0].width) frameUploaded = true;
      return result;
    };
    window.requestAnimationFrame = callback => request(timestamp => {
      frameUploaded = false;
      const start = performance.now();
      callback(timestamp);
      if (frameUploaded) frames.push({start, duration: performance.now() - start});
    });
    Object.defineProperty(window, '__spectrumFrames', {value: frames});
  });

  await page.goto('/lab/dsp-for-artists/audio-processing');
  await page.getByRole('button', {name: 'Unmute audio'}).click();
  await setOscillatorCount(page, 9);
  await selectMicSlot(page,9);
  await expand(page, 'spectrum');
  const canvas = page.locator('canvas[aria-label="spectrum audio visualization"]');
  await expect.poll(async () => (await canvas.getAttribute('data-spectrum-source-analyzers'))?.split(',').length).toBe(9);
  await expect(canvas).toHaveAttribute('data-spectrum-source-analyzers', /oscillator-9/);

  if (benchmarkCwt) {
    await selectSegment(page, 'Analysis: CWT');
    await expand(page, 'expression');
  }
  const results = [];
  for (const count of [256, 512, 256]) {
    const source = count === 512 ? 'Separate sources' : 'Combined output';
    await selectDisplayBands(page, benchmarkCwt ? 256 : count);
    if (benchmarkCwt) {
      await selectSegment(page, `Layer source: ${source}`);
      await expect.poll(async () => {
        const ids = await canvas.getAttribute('data-spectrum-source-analyzers');
        return ids ? ids.split(',').length : 0;
      }).toBe(source === 'Separate sources' ? 9 : 0);
    }
    const result = await page.evaluate(async () => {
      const {__spectrumFrames: frames} = window as unknown as {
        __spectrumFrames: {start: number; duration: number}[];
      };
      const wait = (ms: number) => new Promise<void>(resolve => setTimeout(resolve, ms));
      await wait(2000);
      const start = performance.now();
      await wait(10_000);
      const elapsed = performance.now() - start;
      const measured = frames.filter(frame => frame.start >= start);
      const gaps = measured.slice(1).map((frame, index) => frame.start - measured[index].start);
      const summarize = (values: number[]) => {
        const sorted = [...values].sort((a, b) => a - b);
        const percentile = (q: number) => sorted[Math.ceil(sorted.length * q) - 1] ?? null;
        return {median: percentile(.5), p95: percentile(.95)};
      };
      return {
        elapsedMs: elapsed, frames: measured.length, updatesPerSecond: measured.length / elapsed * 1000,
        renderCallbackMs: summarize(measured.map(frame => frame.duration)),
        canvasUpdateGapMs: summarize(gaps),
        gapsOver75Ms: gaps.filter(gap => gap > 75).length,
      };
    });
    expect(result.frames).toBeGreaterThan(2);
    results.push({bands: benchmarkCwt ? 256 : count, ...(benchmarkCwt ? {source} : {}), raster: await canvas.getAttribute('data-internal-raster'), ...result});
  }
  expect(results[0].raster).toMatch(/^\d+x\d+$/);
  expect(new Set(results.map(result => result.raster)).size).toBe(1);
  const report = JSON.stringify(results, null, 2);
  await testInfo.attach(benchmarkCwt ? 'spectrum-measured-cwt-timing' : 'spectrum-display-bands-timing', {body: report, contentType: 'application/json'});
  console.log(report);
});

test('modeled spectra reflect harmonics, cutoff, and CWT cycles', () => {
  const source = oscillator('modeled', 110);
  const sine = modelOscillatorPower(source, 'fft', 6, 48000);
  const saw = modelOscillatorPower({...source, waveform: 'sawtooth'}, 'fft', 6, 48000);
  const filtered = modelOscillatorPower({...source, waveform: 'sawtooth', cutoff: 100}, 'fft', 6, 48000);
  const secondHarmonic = Math.round(255 * Math.log(220 / 60) / Math.log(100));
  expect(saw[secondHarmonic]).toBeGreaterThan(sine[secondHarmonic] * 10);
  expect(filtered[secondHarmonic]).toBeLessThan(saw[secondHarmonic]);
  const wide = modelOscillatorPower(source, 'cwt', 3, 48000);
  const narrow = modelOscillatorPower(source, 'cwt', 9, 48000);
  const nearby = Math.round(255 * Math.log(130 / 60) / Math.log(100));
  expect(wide[nearby]).toBeGreaterThan(narrow[nearby]);
  expect(decodeSketch(encodeSketch({...baseParameters, spectrumSource:'modeled'}))).toMatchObject({spectrumSource:'modeled'});
});

test('Spectrum oscillator model switches with a live microphone without restarting audio', async ({page}) => {
  await installAudioMock(page);
  await page.goto('/lab/dsp-for-artists/audio-processing');
  await page.getByRole('button', {name:'Unmute audio'}).click();
  await setOscillatorCount(page,2);
  await selectMicSlot(page,2);
  await expand(page, 'spectrum');
  await expect(page.getByRole('button', {name:'Oscillator spectra: Measured'})).toHaveAttribute('aria-pressed', 'true');
  const before = await metrics(page);
  await selectSegment(page, 'Oscillator spectra: Modeled');
  await selectSegment(page, 'Analysis: CWT');
  await expect.poll(async () => (await metrics(page)).analyses).toBeGreaterThan(before.analyses);
  await expand(page, 'expression');
  await selectSegment(page, 'Layer source: Combined output');
  await expect(page.locator('canvas[aria-label="spectrum audio visualization"]')).toBeVisible();
  expect((await metrics(page)).contexts).toBe(before.contexts);
  expect((await metrics(page)).starts).toBe(before.starts);
  await selectSegment(page, 'Oscillator spectra: Measured');
  await selectSegment(page, 'Layer source: Separate sources');
  await expect(page.locator('canvas')).toHaveAttribute('data-spectrum-source-analyzers', 'oscillator-1,oscillator-2');
});

test('measured Separate sources CWT resolves different oscillator frequencies', async ({page}) => {
  await page.addInitScript(() => {
    const post = BroadcastChannel.prototype.postMessage;
    BroadcastChannel.prototype.postMessage = function (message) {
      if (message.type === 'analysis') {
        const bands = message.frame.sourceCwtBandsDb as Record<string, Float32Array> | undefined;
        if (bands) {
          const peaks = Object.fromEntries(Object.entries(bands).map(([id, values]) => {
            let index = 0;
            for (let band = 1; band < values.length; band++) if (values[band] > values[index]) index = band;
            return [id, 60 * 100 ** (index / (values.length - 1))];
          }));
          document.documentElement.dataset.sourceCwtPeaks = JSON.stringify(peaks);
        }
      }
      return post.call(this, message);
    };
    window.open = () => null;
  });
  const sketch = encodeSketch({
    ...baseParameters, analysis: 'cwt', cwtAverage: 0,
    oscillators: [oscillator('oscillator-1', 110), oscillator('oscillator-2', 440)],
  });
  await page.goto(`/lab/dsp-for-artists/audio-processing?sketch=${sketch}`);
  await page.getByRole('button', {name: 'Unmute audio'}).click();
  await page.getByRole('button', {name: 'More tutorial actions'}).click();
  await page.getByRole('menuitem', {name: 'Open Presentation Window'}).click();
  const peakError = async (id: string, hz: number) => {
    const text = await page.locator('html').getAttribute('data-source-cwt-peaks');
    const peak = text ? JSON.parse(text)[id] : undefined;
    return peak === undefined ? Infinity : Math.abs(peak / hz - 1);
  };
  await expect.poll(() => peakError('oscillator-1', 110)).toBeLessThan(.06);
  await expect.poll(() => peakError('oscillator-2', 440)).toBeLessThan(.06);
  const first = await expand(page, 'oscillator-1');
  await first.getByRole('button', {name: 'Pause'}).click();
  await expect(page.locator('canvas')).toHaveAttribute('data-spectrum-source-analyzers', 'oscillator-2');
});

test('Pressure propagation retains emitted frequency and phase through a pitch change and mute', () => {
  const history = new PressureHistory();
  history.record(0, 110, .5, 'sine', 0);
  history.record(.012, 220, .75, 'sine', 0);
  history.record(.018, 220, 0, 'sine', 0);
  expect(history.at(-.001)).toBeUndefined();
  expect(history.at(.011)).toMatchObject({frequency:110, amplitude:.5});
  expect(history.at(.013)).toMatchObject({frequency:220, amplitude:.75});
  expect(history.at(.012).phase).toBeCloseTo(2 * Math.PI * 110 * .012);
  expect(history.at(.018).amplitude).toBe(0);
  history.prune(.014);
  expect(history.at(.014).frequency).toBe(220);
  expect(history.at(.011)).toBeUndefined();
  expect(baseParameters.pressurePropagation).toBe('current');
  expect(decodeSketch(encodeSketch({...baseParameters, pressurePropagation:'historical'}))).toMatchObject({pressurePropagation:'historical'});
});

test('Historical Pressure keeps emitted waves after a source is paused', async ({page}) => {
  await installAudioMock(page);
  const sketch = encodeSketch({...baseParameters, mode:'pressure', pressureComposition:'combined'});
  await page.goto(`/lab/dsp-for-artists/audio-processing?sketch=${sketch}`);
  await page.getByRole('button', {name:'Unmute audio'}).click();
  await expand(page, 'expression');
  await expect(page.getByRole('button', {name:'Propagation: Current'})).toHaveAttribute('aria-pressed', 'true');
  await selectSegment(page, 'Propagation: Historical');
  const pressureSpan = async () => {
    const [min, max] = (await planeStats(page)).pressureRange;
    return max - min;
  };
  await expect.poll(pressureSpan).toBeGreaterThan(.05);
  const oscillator = await expand(page, 'oscillator-1');
  await oscillator.getByRole('button', {name:'Pause'}).click();
  expect(await pressureSpan()).toBeGreaterThan(.05);
  await expect.poll(pressureSpan, {timeout:6000}).toBe(0);
  await selectSegment(page, 'Visualization: Spectrum');
  await expect(page.getByRole('button', {name:'Propagation: Historical'})).toHaveCount(0);
});

test('Pressure motion presets derive phase rate from independent wavelength and speed', () => {
  const acoustic = pressureMotionPresets.acoustic;
  expect(pressureWavelength(110, acoustic)).toBeCloseTo(343 / 110);
  expect(pressureVisualFrequency(110, acoustic)).toBeCloseTo(110);
  const slow = {...acoustic, pressureSpeed: 1};
  expect(pressureWavelength(110, slow)).toBeCloseTo(343 / 110);
  expect(pressureVisualFrequency(110, slow) * pressureWavelength(110, slow)).toBeCloseTo(3.43);
  expect(pressureWavelength(110, {...slow, pressureFieldWidth:48})).toBeCloseTo(343 / 110);
  const gallery = pressureMotionPresets.gallery;
  expect(pressureWavelength(60, gallery)).toBeCloseTo(12 / 3);
  expect(pressureWavelength(6000, gallery)).toBeCloseTo(12 / 36);
  expect(pressureVisualFrequency(6000, gallery)).toBeCloseTo(36 / 15);
  expect(decodeSketch(encodeSketch({...baseParameters, ...acoustic}))).toMatchObject({
    pressureScale:'calibrated', pressureSpeed:100,
  });
});

test('Acoustic Pressure calibration preserves crest spacing when the projection widens', async ({page}) => {
  await page.goto('/lab/dsp-for-artists/presentation?session=pressure-calibration-test');
  await page.evaluate(parameters => {
    const channel = new BroadcastChannel('dsp-for-artists:pressure-calibration-test');
    channel.onmessage = () => channel.postMessage({type:'state', parameters});
    const connect = setInterval(() => channel.postMessage({type:'state', parameters}), 100);
    setTimeout(() => {clearInterval(connect); channel.close();}, 2000);
  }, {...baseParameters, ...pressureMotionPresets.acoustic, mode:'pressure',
    pressureComposition:'combined', pressureLayerColor:'mono'});
  await page.getByRole('button', {name:/Calibrate physical scale/}).click();
  // The line is 600 CSS pixels at the default viewport. A 6 m measurement yields 100 CSS px/m.
  await page.getByRole('spinbutton', {name:'Measured length (m)'}).fill('6');
  await page.getByRole('button', {name:'Save scale'}).click();
  const canvas = page.locator('canvas');
  const spacing = async () => canvas.evaluate(node => {
    const canvas = node as HTMLCanvasElement;
    const {width,height} = canvas;
    const data = canvas.getContext('2d')!.getImageData(0, Math.floor(height / 2), width, 1).data;
    const crossings: number[] = [];
    for (let x=1; x<width; x++) if (data[4*(x-1)] < 128 && data[4*x] >= 128) crossings.push(x);
    return crossings.length > 1 ? (crossings.at(-1)! - crossings[0]) / (crossings.length - 1) / devicePixelRatio : 0;
  });
  for (const width of [1000, 1440]) {
    await page.setViewportSize({width, height:720});
    await expect.poll(() => canvas.getAttribute('data-visual-bounds')).toMatch(new RegExp(`,${width}\\.00,`));
    await expect.poll(spacing).toBeGreaterThan(300);
    expect(await spacing()).toBeLessThan(324);
  }
});

test('visual onset ramp follows emission time, not pitch changes or renderer frames', () => {
  const history = new PressureHistory();
  history.record(0, 110, .8, 'sine', 0, 110, .01);
  expect(emissionAmplitude(history.at(.005),.005)).toBeCloseTo(.4);
  history.record(.006, 220, .8, 'sine', 0, 220, .01);
  expect(emissionAmplitude(history.at(.007),.007)).toBeCloseTo(.56);
  expect(emissionAmplitude(history.at(.011),.011)).toBeCloseTo(.8);
  history.record(.02, 220, 0, 'sine', 0);
  history.record(.03, 220, .8, 'sine', 0, 220, .01);
  expect(emissionAmplitude(history.at(.035),.035)).toBeCloseTo(.4);
  history.record(.05, 220, 0, 'sine', 0);
  history.record(.06, 220, .8, 'sine', 0, 220, 0);
  expect(emissionAmplitude(history.at(.06),.06)).toBeCloseTo(.8);
});

test('Waveform panel offers a default-on gradual onset switch', async ({page}) => {
  await installAudioMock(page);
  await page.goto('/lab/dsp-for-artists/interference-patterns');
  const waveform = await expand(page,'waveform');
  const onset = waveform.getByLabel('Gradual onset');
  await expect(onset).toBeChecked();
  await onset.uncheck();
  await expect(onset).not.toBeChecked();
  await onset.check();
  await expect(onset).toBeChecked();
});

test('Pressure resolution selector changes the actual field raster',async({page})=>{
 await installAudioMock(page);
 await page.goto('/lab/dsp-for-artists/interference-patterns');
 await page.getByRole('button',{name:'Unmute audio'}).click();
 const waveform=await expand(page,'waveform');
 const canvas=page.locator('canvas');
 await waveform.getByRole('combobox',{name:'Resolution',exact:true}).click();
 await page.getByRole('option',{name:'540 × 540',exact:true}).click();
 await expect(canvas).toHaveAttribute('data-internal-raster','540x540');
 await waveform.getByRole('combobox',{name:'Resolution',exact:true}).click();
 await page.getByRole('option',{name:'360 × 360',exact:true}).click();
 await expect(canvas).toHaveAttribute('data-internal-raster','360x360');
});

test('DSP domain ownership follows the surviving identity after index changes',async()=>{
 const {PressureDomains}=await import('../src/lib/dsp-for-artists/pressure-domains');
 const domains=new PressureDomains(),pixels=new Uint8ClampedArray(4);
 domains.begin(1,['a','b']);
 domains.choose(0,new Float64Array([.3,1]),new Uint32Array([0xff0000,0x00ff00]),new Float64Array([1,1]),.2);
 domains.render(pixels,false,0,false);
 expect(Array.from(pixels)).toEqual([0,255,0,255]);
 domains.begin(1,['b','c']);
 domains.choose(0,new Float64Array([.85,1]),new Uint32Array([0x00ff00,0x0000ff]),new Float64Array([1,1]),.2);
 domains.render(pixels,false,0,false);
 expect(Array.from(pixels)).toEqual([0,255,0,255]);
 domains.begin(1,['c']);
 domains.choose(0,new Float64Array([1]),new Uint32Array([0x0000ff]),new Float64Array([1]),.2);
 domains.render(pixels,false,0,false);
 expect(Array.from(pixels)).toEqual([0,0,255,255]);
});

test('DSP GPU renders all pressure compositions and supports a high raster',async({page})=>{
 const support=await page.evaluate(()=>{const gl=document.createElement('canvas').getContext('webgl2');const float=!!(gl?.getExtension('EXT_color_buffer_float')||gl?.getExtension('EXT_color_buffer_half_float'));gl?.getExtension('WEBGL_lose_context')?.loseContext();return {webgl:!!gl,float};});
 test.skip(!support.webgl,'WebGL2 unavailable in this browser');
 await installAudioMock(page);
 const settings={...baseParameters,mode:'pressure' as const,rasterResolution:360,oscillators:[{...oscillator('oscillator-1',220),waveform:'triangle' as const}, {...oscillator('oscillator-2',330,90),waveform:'sawtooth' as const}]};
 await page.goto('/lab/dsp-for-artists/interference-patterns?renderer=webgl&sketch='+encodeSketch(settings));
 await page.getByRole('button',{name:'Unmute audio'}).click();
 const canvas=page.locator('canvas');
 await expect(canvas).toHaveAttribute('data-plane-backend','webgl');
 const expression=await expand(page,'expression');
 await expect(expression).toBeVisible();
 for(const [label,composition] of [['Separate','separated'],['Masked','organic'],['Combined','combined']] as const){
  await selectSegment(page,'Source edges: '+label);
  await expect(canvas).toHaveAttribute('data-pressure-composition',composition);
  await expect(canvas).toHaveAttribute('data-plane-backend','webgl');
 }
 await selectSegment(page,'Color: Grayscale');await selectSegment(page,'Pressure tone: Zero crossing');
 await expect(canvas).toHaveAttribute('data-plane-backend','webgl');
 if(support.float){
  await page.getByRole('button',{name:'Color Domains preset'}).click();
  await expect(canvas).toHaveAttribute('data-plane-domain-backend','webgl-three-pass');
  await selectSegment(page,'Propagation: Historical');
  await expect(canvas).toHaveAttribute('data-plane-backend','webgl');
 }
 const waveform=await expand(page,'waveform');
 await waveform.getByRole('combobox',{name:'Resolution',exact:true}).click();
 await page.getByRole('option',{name:'1080 × 1080',exact:true}).click();
 await expect(canvas).toHaveAttribute('data-internal-raster','1080x1080');
 await expect(canvas).toHaveAttribute('data-plane-backend','webgl');
});

test('DSP explicit CPU reference caps the raster without changing saved selection',async({page})=>{
 await installAudioMock(page);
 const settings={...baseParameters,mode:'pressure' as const,rasterResolution:1080};
 await page.goto('/lab/dsp-for-artists/interference-patterns?renderer=cpu&sketch='+encodeSketch(settings));
 const canvas=page.locator('canvas');
 await expect(canvas).toHaveAttribute('data-plane-backend','cpu');
 await expect(canvas).toHaveAttribute('data-internal-raster','720x720');
 const waveform=await expand(page,'waveform');
 await expect(waveform.getByRole('combobox',{name:'Resolution',exact:true})).toContainText('1080');
});


test('DSP waveform timing experiments preserve the field and expose separate counters',async({page})=>{
 await installAudioMock(page);
 const settings={...baseParameters,mode:'pressure' as const,rasterResolution:360,waveformInterval:50,waveformInSketch:true};
 for(const mode of ['display','freeze'] as const){
  await page.goto('/lab/dsp-for-artists/interference-patterns?renderer=webgl&waveform='+mode+'&sketch='+encodeSketch(settings));
  const canvas=page.locator('canvas');
  await expect(canvas).toHaveAttribute('data-waveform-mode',mode);
  await expect.poll(async()=>Number(await canvas.getAttribute('data-waveform-count'))).toBeGreaterThan(0);
  await page.waitForTimeout(300);
  const start=Number(await canvas.getAttribute('data-waveform-count'));
  const field=Number(await canvas.getAttribute('data-render-count'));
  await expect.poll(async()=>Number(await canvas.getAttribute('data-render-count'))).toBeGreaterThan(field+3);
  if(mode==='display')await expect.poll(async()=>Number(await canvas.getAttribute('data-waveform-count'))).toBeGreaterThan(start);
  else expect(Number(await canvas.getAttribute('data-waveform-count'))).toBe(start);
 }
});


test('DSP defaults to display-synchronized waveform timing without changing explicit slower intervals',()=>{
 expect(baseParameters.waveformInterval).toBe(16);
 expect({...baseParameters,...decodeSketch(encodeSketch({...baseParameters,waveformInterval:50}))}.waveformInterval).toBe(50);
 expect({...baseParameters,...decodeSketch(encodeSketch(baseParameters))}.waveformInterval).toBe(16);
});

test('DSP maximum benchmark fixture loads nine oscillators without persisting lesson changes',async({page})=>{
 await installAudioMock(page);
 await page.goto('/lab/dsp-for-artists/interference-patterns?renderer=cpu&resolution=360&benchmark=1&load=maximum');
 await expect(page.getByRole('combobox',{name:'Oscillator count'})).toHaveText('9');
 await expect(page.locator('canvas')).toHaveAttribute('data-pressure-composition','domains');
 await expect(page.getByRole('button',{name:'Run 60s benchmark'})).toBeVisible();
 expect(await page.evaluate(()=>sessionStorage.getItem('dsp-for-artists:v6:lessons'))).toBeNull();
});


test('DSP domain shader starts with two real GLSL directive lines',async()=>{
 const {pressureDomainFragmentSource}=await import('../src/lib/dsp-for-artists/pressure-gpu');
 expect(pressureDomainFragmentSource().split('\n').slice(0,2)).toEqual(['#version 300 es','#define DOMAINS']);
});

test.describe('DSP maximum GPU fixture',()=>{
 test.use({launchOptions:{args:['--enable-unsafe-swiftshader']}});
 test('nine-source Color Domains initializes without a CPU fallback',async({page})=>{
  const supported=await page.evaluate(()=>{
   const gl=document.createElement('canvas').getContext('webgl2');
   if(!gl)return false;
   const supported=Boolean(gl.getExtension('EXT_color_buffer_float')||gl.getExtension('EXT_color_buffer_half_float'));
   gl.getExtension('WEBGL_lose_context')?.loseContext();return supported;
  });
  test.skip(!supported,'WebGL2 renderable half-float textures unavailable');
  await installAudioMock(page);
  await page.goto('/lab/dsp-for-artists/interference-patterns?renderer=webgl&resolution=360&benchmark=1&load=maximum');
  const canvas=page.locator('canvas');
  await expect(canvas).toHaveAttribute('data-plane-retained-layers','9',{timeout:15000});
  await expect(canvas).toHaveAttribute('data-plane-domain-backend','webgl-three-pass',{timeout:15000});
  await expect(canvas).toHaveAttribute('data-plane-backend','webgl');
  await expect(canvas).toHaveAttribute('data-internal-raster','360x360');
 });
});
