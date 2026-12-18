// Run against the actual display/GPU on the machine running this command.
// Keep the headed Chrome window foreground; only one renderer runs at a time.
import { chromium } from '@playwright/test';
import { writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const base=process.env.GPU_BENCHMARK_URL || 'http://localhost:3001';
const sizes=[2160,2880,3840,4320];
const results=[];
const reportPath=join(tmpdir(),'postoccupancy-gpu-benchmark-'+Date.now()+'.json');
// Fail once, before opening Chrome, if the requested local server is unavailable.
try {
 const response=await fetch(base+'/instruments/wave-interference/diagnostics',{signal:AbortSignal.timeout(90000)});
 if(!response.ok)throw Error('HTTP '+response.status);
 await response.body?.cancel();
}catch(error){
 console.error('Benchmark server unavailable at '+base+'. Start npm run dev in a separate terminal. '+String(error));
 process.exit(1);
}
const browser=await chromium.launch({channel:'chrome',headless:false,args:['--start-maximized']});
const context=await browser.newContext({viewport:null});
await context.routeWebSocket('wss://rf.postoccupancy.com',()=>{});
const page=await context.newPage();
await page.bringToFront();
const gpu=await page.evaluate(()=>{
 const gl=document.createElement('canvas').getContext('webgl2');
 if(!gl)return {renderer:'WebGL2 unavailable'};
 const debug=gl.getExtension('WEBGL_debug_renderer_info');
 const info={renderer:debug?gl.getParameter(debug.UNMASKED_RENDERER_WEBGL):gl.getParameter(gl.RENDERER),vendor:debug?gl.getParameter(debug.UNMASKED_VENDOR_WEBGL):gl.getParameter(gl.VENDOR),maxTextureSize:gl.getParameter(gl.MAX_TEXTURE_SIZE)};
 gl.getExtension('WEBGL_lose_context')?.loseContext();
 return info;
});
console.log('GPU:',gpu);
async function run(instrument,resolution,seconds=12,propagation='historical'){
 const wave=instrument==='Wave Interference';
 const path=wave?'/instruments/wave-interference/diagnostics':'/lab/dsp-for-artists/interference-patterns';
 const q=new URLSearchParams({benchmark:'1',renderer:'webgl',geometry:'shader',frames:'60',resolution:String(resolution),benchmarkSeconds:String(seconds),load:'maximum',propagation});
 const label={instrument,requested:resolution,propagation:wave?'continuous':propagation,secondsRequested:seconds};
 let entry;
 try{
  await page.goto(base+path+'?'+q,{waitUntil:'domcontentloaded',timeout:90000});
  await page.bringToFront();
  // Both maximum-load fixtures initialize from the URL, after hydration.
  if(!wave)await page.locator('canvas').click({timeout:45000});
  const canvas=page.locator('canvas');
  await page.waitForFunction(({layers,composition})=>{const d=document.querySelector('canvas')?.dataset;return d?.planeRetainedLayers===String(layers)&&d.pressureComposition===composition&&Number(d.renderCount)>1},{layers:wave?8:9,composition:wave?'colorEdge':'domains'},{timeout:45000});
  await page.waitForTimeout(5000);
  const state=await canvas.evaluate(c=>({backend:c.dataset.planeBackend,raster:c.dataset.internalRaster,gpuError:c.dataset.planeGpuError,layers:c.dataset.planeRetainedLayers,domains:c.dataset.planeDomainBackend}));
  if(state.backend!=='webgl'||state.raster!==resolution+'x'+resolution||state.domains!=='webgl-three-pass'){
   entry={...label,...state,passed:false,reason:'GPU fallback or wrong raster before timing'};
  }else{
   await page.getByRole('button',{name:'Run 60s benchmark',exact:true}).click({timeout:15000});
   const report=page.getByTestId('benchmark-report');
   await page.waitForFunction(()=>document.querySelector('[data-testid="benchmark-report"]')?.textContent?.startsWith('{'),null,{timeout:(seconds+60)*1000});
   const data=JSON.parse(await report.innerText());
   const passed=data.valid&&data.backend==='webgl'&&data.domains==='webgl-three-pass'&&String(data.layers)===String(wave?8:9)&&data.raster===resolution+'x'+resolution&&!(data.backendChanges??[]).some(x=>x.backend!=='webgl')&&data.fps>=59&&data.p99<=20&&data.over50===0;
   entry={...label,...data,passed};
  }
 }catch(error){
  const diagnostics=await page.locator('canvas').evaluate(c=>({...c.dataset}),undefined,{timeout:3000}).catch(()=>({}));
  entry={...label,passed:false,reason:String(error),diagnostics};
 }
 results.push(entry);
 const {events,...summary}=entry;
 console.log(JSON.stringify(summary));
 await writeFile(reportPath,JSON.stringify({gpu,results},null,2));
 await page.goto('about:blank');
 return entry;
}
try{
 for(const instrument of ['Wave Interference','DSP for Artists']){
  let best=0;
  for(const size of sizes){
   const result=await run(instrument,size);
   if(!result.passed){
    if(!best&&instrument==='DSP for Artists'){
     console.log('DSP baseline failed; checking historical and current propagation at 360.');
     await run(instrument,360);
     await run(instrument,360,12,'current');
    }
    break;
   }
   best=size;
  }
  if(best){
   console.log('Confirming '+instrument+' at '+best+' with 60 seconds.');
   await run(instrument,best,60);
  }
 }
}finally{
 await browser.close();
 console.log('Full report: '+reportPath);
}
