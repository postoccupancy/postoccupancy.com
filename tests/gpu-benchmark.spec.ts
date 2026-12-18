import {test,expect} from '@playwright/test';
import {createSuite,advanceSuite,suiteCaseUrl,suiteResult} from '../src/lib/rendering/browser-benchmark';

test('browser suite covers adaptive and fixed loads and confirms only the best passing rung',()=>{
 let suite=createSuite('device',{});
 expect(suite.pending[0]).toMatchObject({instrument:'Wave Interference',kind:'auto',resolution:0,secondsRequested:60});
 expect(suiteCaseUrl(suite.pending[0])).toContain('resolution=0');
 suite=advanceSuite(suite,{passed:true,valid:true,fps:60});
 expect(suite.pending[0].resolution).toBe(360);
 suite=advanceSuite(suite,{passed:true,valid:true,fps:60});
 expect(suite.pending[0].resolution).toBe(540);
 suite=advanceSuite(suite,{passed:false,valid:true,fps:30});
 expect(suite.pending[0]).toMatchObject({kind:'confirm',resolution:360,secondsRequested:60});
 suite=advanceSuite(suite,{passed:true,valid:true,fps:60});
 expect(suite.pending[0]).toMatchObject({instrument:'DSP for Artists',kind:'auto'});
});
test('suite pass criteria distinguish actual GPU, fixed raster and adaptive mode',()=>{
 const step=createSuite('device',{}).pending[1];
 const report={valid:true,backend:'webgl',domains:'webgl-three-pass',layers:'8',raster:'360x360',fps:59.9,p99:16.8,over50:0,seconds:12.01};
 expect(suiteResult(step,report).passed).toBe(true);
 expect(suiteResult(step,{...report,backend:'cpu'}).passed).toBe(false);
 expect(suiteResult(step,{...report,raster:'540x540'}).passed).toBe(false);
 expect(suiteResult(step,{...report,over50:1}).passed).toBe(false);
 expect(suiteResult(step,{...report,backendChanges:[{backend:'cpu'}]}).passed).toBe(false);
 expect(suiteResult(step,{...report,valid:false}).passed).toBe(false);
});
test('browser benchmark entry starts the real fixture with no router connection',async({page})=>{
 let connections=0;
 await page.routeWebSocket('wss://rf.postoccupancy.com',()=>{connections++});
 await page.goto('/lab/gpu-benchmark');
 await page.getByRole('button',{name:'Run display and mobile suite'}).click();
 await expect(page).toHaveURL(/gpuSuite=1/);
 await expect(page.getByLabel('Synthetic wave visualization')).toHaveAttribute('data-plane-retained-layers','8',{timeout:15000});
 await expect(page.getByRole('button',{name:'Stop suite'})).toBeVisible();
 expect(connections).toBe(0);
 await page.getByRole('button',{name:'Stop suite'}).click();
 await expect(page).toHaveURL(/\/lab\/gpu-benchmark$/);
 await expect(page.getByText('Report · stopped · 0 tests')).toBeVisible();
});
