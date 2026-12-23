"use strict";

// Procedural fluorescence demo. No experimental images or measured distributions.
function demoSource() {
  const w = 340, h = 256, area = w*h, count = 20;
  const dataset = {
    width:w, height:h, fields:Array.from({length:count}, (_,i) => ({id:i+1,dic:true})),
    ranges:[[16,195],[10,170],[20,220]],
    lut:Array.from({length:256}, (_,x) => [Math.round(x*.21),Math.round(x*.71),x])
  };
  const timeline = {
    times:Array.from({length:30}, (_,t) => ({ms:Array(count).fill(t*10000)})),
    preview:[w,h], fps:3
  };
  let seed = 23;
  function rand() {
    seed = (Math.imul(1664525, seed) + 1013904223) >>> 0;
    return seed / 4294967296;
  }

  // Build irregular, layered cells once. Each frame moves their four planes together.
  function cell(r) {
    const half = Math.ceil(r * 1.4), side = 2*half, size = side**2;
    const stamp = new Uint8ClampedArray(4*size);
    const phase = rand()*6.28, offset = rand()*.4-.2;
    const green = 42 + 113*rand(), blue = 65 + rand()*140;
    const red = 14+rand()*64, stretch = .7+rand()*.34;
    for (let y=-half; y<half; y++) for (let x=-half; x<half; x++) {
      const k=(y+half)*side+x+half, u=x/r, v=y/(r*stretch);
      const a=Math.atan2(v,u);
      const d=Math.hypot(u,v)+.089*Math.sin(3*a+phase)+.055*Math.sin(5*a-phase);
      const edge=Math.max(0,Math.min(1,(1.04-d)*9));
      const core=Math.hypot(u-offset,v+.13)+.07*Math.sin(3*a-phase);
      const grain=rand()*.5+.75;
      stamp[k]=green*edge*grain*(.22+.45*d+.47*Math.exp(-((d-.9)**2)*225));
      stamp[k+size]=red*edge*rand();
      stamp[k+2*size]=blue*grain*Math.max(0,Math.min(1,(.58-core)*8));
      stamp[k+3*size]=(50+30*u)*Math.exp(-((d-1)**2)*135)+edge*rand()*12;
    }
    for (let dot=0; dot<r*2; dot++) {
      const a=rand()*6.28, d=(.39+rand()*.46)*r;
      const x=half+Math.round(Math.sin(a)*d), y=half+Math.round(Math.cos(a)*d*stretch);
      const channel=rand()<.72 ? size : 0;
      for(let j=-2;j<=2;j++) for(let i=-2;i<=2;i++) {
        stamp[channel+(y+j)*side+x+i]+=175*Math.exp(-.6*(i*i+j*j));
      }
    }
    return {side,size,stamp,phase,x:rand()*w-half,y:rand()*h-half};
  }
  const cells=dataset.fields.map(() => Array.from({length:15+Math.floor(rand()*10)}, (_,i) =>
    cell(i===0 ? 34+rand()*23 : 7+rand()*14)));
  const texture=Uint8Array.from({length:area}, () => 3+rand()*14);
  function field(t, i, out) {
    const time=t*Math.PI/15;
    out.set(texture,area*3);
    for(const {side,size,stamp,phase,x,y} of cells[i]) {
      const left=Math.round(x+8*Math.cos(phase+time)), top=Math.round(y+6*Math.sin(phase+time));
      for(let j=Math.max(0,-top);j<Math.min(side,h-top);j++) {
        for(let k=Math.max(0,-left);k<Math.min(side,w-left);k++) {
          const src=j*side+k, dest=(j+top)*w+left+k;
          for (let c=0;c<4;c++) {
            const p=dest+c*area;
            out[p]=Math.max(out[p],stamp[src+c*size]);
          }
        }
      }
    }
    return out;
  }
  return {
    dataset,timeline,name:"형광 시계열",demo:true,media:[],
    async load(t,i) {
      if (i>=0) return field(t,i,new Uint8Array(4*area));
      const out = new Uint8Array(4*area*count);
      const hist = Array.from({length:3}, () => new Uint32Array(256));
      for(let f=0;f<count;f++) {
        const raw=field(t,f,out.subarray(f*4*area,(f+1)*4*area));
        for(let c=0;c<3;c++) for(let p=0;p<area;p++) hist[c][raw[p+c*area]]++;
      }
      timeline.times[t].hist=hist;
      return out;
    }
  };
}
