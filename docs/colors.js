"use strict";

// NumPy의 round-to-nearest-even 규칙을 사용해 imagej_movies.merge와 일치시킨다.
function ramp(pair,on){
  const a=new Uint8Array(256);if(!on)return a;
  const [lo,hi]=pair,span=hi-lo;
  for(let j=lo+1;j<hi;j++){
    const num=(j-lo)*255,base=Math.floor(num/span),twice=2*(num%span);
    a[j]=base+Number(twice>span||(twice===span&&(base&1)===1));
  }
  a.fill(255,hi);return a;
}
function channelMaps(ranges,enabled,lut){
  const [g,r,h]=ranges.map((pair,c)=>ramp(pair,enabled[c]));
  const [hr,hg,hb]=[0,1,2].map(c=>Uint8Array.from(h,v=>lut[v][c]));
  return {g,r,hr,hg,hb};
}
function colorize(src,m,withDic,out){
  const {r,g,hr,hg,hb}=m;
  const n=out.length/4, hn=2*n,dn=3*n;
  const useD=withDic&&src.length===4*n;
  // Uint8ClampedArray 처리로 Red, Green, Hoechst LUT 및 DIC 합을 255에서 제한한다.
  for(let k=0,p=0;k<n;k++,p+=4){
    const b=src[k+hn],d=useD?src[k+dn]:0;
    out[p]=r[src[k+n]]+hr[b]+d;
    out[p+1]=g[src[k]]+hg[b]+d;
    out[p+2]=hb[b]+d;
    out[p+3]=255;
  }
}
