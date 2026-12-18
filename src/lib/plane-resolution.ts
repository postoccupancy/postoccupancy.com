/** Raster pixels per side; 0 requests display-aware adaptive sizing. */
export const planeResolutions = [360,540,720,1080,1440,2160] as const;
export const cpuPlaneResolutionLimit = 720;
export function validatePlaneResolution(value: unknown): number {
  return typeof value === 'number' && planeResolutions.some(size => size === value) ? value : 0;
}
/** Explicit GPU stress-test rungs; not persisted or offered by the normal resolution selector. */
export const benchmarkPlaneResolutions = [2880, 3840, 4320] as const;
export function queryPlaneResolution(query: URLSearchParams): number {
  const size = Number(query.get('resolution'));
  if (query.get('benchmark') === '1' && query.get('renderer') === 'webgl'
    && benchmarkPlaneResolutions.some(raster => raster === size)) return size;
  return validatePlaneResolution(size);
}
export function cpuPlaneResolution(value: number): number {
  return Math.min(value || 360, cpuPlaneResolutionLimit);
}

/** Smallest supported square covering the physical display pixels, capped by the backend. */
export function displayPlaneResolution(pixels:number,maximum=2160):number {
 const sizes=planeResolutions.filter(size=>size<=maximum);
 return sizes.find(size=>size>=pixels)??sizes.at(-1)??360;
}

/** Adaptive raster controller. Performance is sampled over windows, not individual hitches.
 * CPU submission time alone is insufficient for WebGL; callers also supply presentation gaps.
 * Fixed-resolution mode never feeds the controller. */
export class AdaptivePlaneResolution {
 private current=0;
 private ceiling=0;
 private failedCeiling=Infinity;
 private start=0;
 private last=0;
 private settleUntil=0;
 private upgradeAfter=0;
 private samples=0;
 private slow=0;
 private clear=0;
 private goodWindows=0;
 constructor(private maximum:number,private initial:number,private budgetMs:number,private trackIntervals:boolean){}
 get resolution(){return this.current;}
 private clearWindow(now:number){this.start=now;this.samples=this.slow=this.clear=0;}
 reset(){this.current=this.ceiling=this.start=this.last=this.settleUntil=this.upgradeAfter=this.goodWindows=0;this.failedCeiling=Infinity;this.samples=this.slow=this.clear=0;}
 select(displayPixels:number,now:number){
  const ceiling=displayPlaneResolution(displayPixels,Math.min(this.maximum,this.failedCeiling));
  if(!this.current){this.current=Math.min(ceiling,this.initial);this.ceiling=ceiling;this.settleUntil=now+1000;this.clearWindow(now);}
  else if(ceiling!==this.ceiling){
   this.ceiling=ceiling;this.current=Math.min(this.current,ceiling);this.goodWindows=0;this.settleUntil=now+1000;this.clearWindow(now);
  }
  return this.current;
 }
 /** An allocation error at an adaptive size is retried at a smaller rung before giving up on the backend. */
 reject(now:number){
  const index=planeResolutions.findIndex(size=>size===this.current);
  if(index<=0)return false;
  this.current=planeResolutions[index-1];this.failedCeiling=this.current;this.ceiling=Math.min(this.ceiling,this.current);
  this.goodWindows=0;this.settleUntil=now+1000;this.clearWindow(now);return true;
 }
 observe(actual:number,now:number,renderMs:number,intervalMs:number){
  if(!this.current||actual!==this.current||!Number.isFinite(renderMs))return;
  if(this.last&&now-this.last>1000){this.goodWindows=0;this.settleUntil=now+1000;this.clearWindow(now);}
  this.last=now;
  if(now<this.settleUntil)return;
  if(!this.samples)this.start=now;
  const late=this.trackIntervals&&intervalMs>this.budgetMs*1.5;
  const slow=late||renderMs>this.budgetMs*.95;
  const clear=(!this.trackIntervals||intervalMs<=this.budgetMs*1.25)&&renderMs<this.budgetMs*.55;
  this.samples++;if(slow)this.slow++;if(clear)this.clear++;
  if(now-this.start<2000||this.samples<4)return;
  const index=planeResolutions.findIndex(size=>size===this.current);
  if(this.slow/this.samples>=.15){
   if(index>0){this.current=planeResolutions[index-1];this.settleUntil=now+1000;this.upgradeAfter=now+15000;}
   this.goodWindows=0;
  }else if(this.clear/this.samples>=.9){
   this.goodWindows++;
   const next=planeResolutions[index+1];
   if(this.goodWindows>=3&&now>=this.upgradeAfter&&next&&next<=this.ceiling){
    this.current=next;this.goodWindows=0;this.settleUntil=now+1000;
   }
  }else this.goodWindows=0;
  this.clearWindow(now);
 }
}
