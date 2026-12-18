import { remapDomainOwners } from '../rendering/webgl-field';
const clamp = (value: number) => Math.max(0, Math.min(1, value));

const frequencyPalette=['#FF4938','#FF8A00','#E83E8C','#8B5CF6','#00C2FF','#2455FF'];
const rgb=(hex:string)=>[1,3,5].map(offset=>parseInt(hex.slice(offset,offset+2),16));
const frequencyRgb=frequencyPalette.map(rgb),FREQUENCY_COLOR_STEPS=1023,frequencyColorLut=Uint32Array.from({length:FREQUENCY_COLOR_STEPS+1},(_,index)=>{const scaled=index/FREQUENCY_COLOR_STEPS*(frequencyRgb.length-1),left=Math.min(frequencyRgb.length-2,Math.floor(scaled)),fraction=scaled-left,a=frequencyRgb[left],b=frequencyRgb[left+1],r=Math.round(a[0]+(b[0]-a[0])*fraction),g=Math.round(a[1]+(b[1]-a[1])*fraction),blue=Math.round(a[2]+(b[2]-a[2])*fraction);return(r<<16)|(g<<8)|blue;});
export const emissionFrequencyColorLut=frequencyColorLut;
export function emissionFrequencyColorIndex(hz:number){return Math.round(clamp(Math.log(Math.max(60,hz)/60)/Math.log(100))*FREQUENCY_COLOR_STEPS);}
export function emissionFrequencyColor(hz: number) { return frequencyColorLut[emissionFrequencyColorIndex(hz)]; }

export function zeroCrossingCoverage(value: number, gradient: number) {
  const unit = gradient === 0 ? Number(value >= 0) : clamp(.5 + value/gradient);
  return unit * unit * (3-2*unit);
}

export class PressureDomains {
  private size = 0;
  private keys: string[] = [];
  private owners = new Int32Array(0);
  private colors = new Uint32Array(0);
  private phases = new Float32Array(0);
  private previous = new Int32Array(0);
  private finalColors = new Uint32Array(0);
  private finalPhases = new Float32Array(0);

  begin(size: number, keys: readonly string[]) {
    if (this.size !== size) {
      this.size = size;
      const count = size * size;
      this.owners = new Int32Array(count);
      this.colors = new Uint32Array(count);
      this.phases = new Float32Array(count);
      this.previous = new Int32Array(count);
      this.finalColors = new Uint32Array(count);
      this.finalPhases = new Float32Array(count);
      this.keys = [];
      this.previous.fill(-1);
    }
    if (keys.length !== this.keys.length || keys.some((key,index)=>key!==this.keys[index])) {
      const map=remapDomainOwners(this.keys,keys);
      for(let i=0;i<this.previous.length;i++) this.previous[i]=map[this.previous[i]]??-1;
      this.keys=[...keys];
    }
  }

  choose(pixel: number, scores: Float64Array, colors: Uint32Array, phases: Float64Array, persistence: number) {
    let owner = -1;
    let best = 0;
    for (let layer = 0; layer < scores.length; layer++) {
      if (scores[layer] > best) {
        owner = layer;
        best = scores[layer];
      }
    }
    const previous = this.previous[pixel];
    if (persistence > 0 && previous >= 0 && scores[previous] > 0 && scores[previous] >= best * (1-persistence)) owner = previous;
    this.owners[pixel] = owner;
    this.colors[pixel] = owner >= 0 ? colors[owner] : 0x050919;
    this.phases[pixel] = owner >= 0 ? phases[owner] : -1;
  }

  render(pixels: Uint8ClampedArray, cleanup: boolean, softening: number, hard: boolean) {
    const {size, owners, colors, phases, previous, finalColors, finalPhases} = this;
    const neighbors = new Int32Array(5);
    const readNeighbors = (index: number, x: number, y: number) => {
      neighbors[0] = index;
      neighbors[1] = x > 0 ? index-1 : index;
      neighbors[2] = x+1 < size ? index+1 : index;
      neighbors[3] = y > 0 ? index-size : index;
      neighbors[4] = y+1 < size ? index+size : index;
    };
    for (let y=0;y<size;y++) for (let x=0;x<size;x++) {
      const index = y*size+x;
      let sample = index;
      if (cleanup) {
        readNeighbors(index,x,y);
        const center = owners[index];
        const centerCount = 1 + Number(owners[neighbors[1]] === center) + Number(owners[neighbors[2]] === center)
          + Number(owners[neighbors[3]] === center) + Number(owners[neighbors[4]] === center);
        // A center majority already wins, including ties under the current rule.
        if (centerCount < 3) {
          let best = centerCount;
          for (let candidate=1;candidate<5;candidate++) {
            const owner = owners[neighbors[candidate]];
            if (owner === center) continue;
            let count = 0;
            for (let neighbor=1;neighbor<5;neighbor++) count += Number(owners[neighbors[neighbor]] === owner);
            if (count > best) { best = count; sample = neighbors[candidate]; }
          }
        }
        if (owners[sample] !== owners[index]) {
          const owner = owners[sample];
          // Match the gallery pass's top-left-first search for replacement color and phase.
          outer: for (let dy=-1;dy<=1;dy++) for (let dx=-1;dx<=1;dx++) {
            const nearby = Math.max(0,Math.min(size-1,y+dy))*size + Math.max(0,Math.min(size-1,x+dx));
            if (owners[nearby] === owner) { sample = nearby; break outer; }
          }
        }
      }
      previous[index] = owners[sample];
      finalColors[index] = colors[sample];
      finalPhases[index] = phases[sample];
    }
    for (let y=0;y<size;y++) for (let x=0;x<size;x++) {
      const index = y*size+x, owner = previous[index], color = finalColors[index], phase = finalPhases[index];
      readNeighbors(index,x,y);
      let count = 0, red = 0, green = 0, blue = 0;
      if (softening && owner >= 0) for (let n=1;n<5;n++) {
        const sample = neighbors[n];
        if (previous[sample] < 0 || previous[sample] === owner) continue;
        const adjacent = finalColors[sample];
        red += adjacent>>16; green += (adjacent>>8)&255; blue += adjacent&255; count++;
      }
      const mix = count * softening / 4;
      let coverage = 0;
      if (owner >= 0) {
        if (hard) {
          const left = neighbors[1], right = neighbors[2], top = neighbors[3], bottom = neighbors[4];
          const dx = (previous[right] === owner ? finalPhases[right] : phase)
            - (previous[left] === owner ? finalPhases[left] : phase);
          const dy = (previous[bottom] === owner ? finalPhases[bottom] : phase)
            - (previous[top] === owner ? finalPhases[top] : phase);
          coverage = zeroCrossingCoverage(phase,(Math.abs(dx)+Math.abs(dy))*.35);
        } else {
          coverage = clamp(phase);
        }
      }
      const offset = index*4;
      pixels[offset] = Math.round(5 + ((color>>16)*(1-mix) + (count ? red/count*mix : 0)-5)*coverage);
      pixels[offset+1] = Math.round(9 + (((color>>8)&255)*(1-mix) + (count ? green/count*mix : 0)-9)*coverage);
      pixels[offset+2] = Math.round(25 + ((color&255)*(1-mix) + (count ? blue/count*mix : 0)-25)*coverage);
      pixels[offset+3] = 255;
    }
  }
}
