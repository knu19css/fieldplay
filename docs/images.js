"use strict";

// Image files use the viewer's G/R/third-plane layout, with a pure blue LUT.
// These are 8-bit display values, not measurements of fluorescence channels.
function imageSource(list) {
  const files = [...list].sort((a,b)=>a.name.localeCompare(b.name,"ko",{numeric:true}));
  const empty = !files.length;
  const dataset = {
    width:1, height:1, fields:[{id:1,dic:false}],
    ranges:[[0,255],[0,255],[0,255]],
    lut:Array.from({length:256},(_,i)=>[0,0,i])
  };
  const timeline = {preview:[1,1],fps:3,times:files.map(file=>({name:file.name}))};
  return {
    empty, images:true, dataset, timeline, media:[], name:files[0]?.name || "",
    async load(t) {
      const file=files[t], meta=timeline.times[t];
      try {
        const {width,height,data}=await imagePixels(file);
        const n=width*height;
        const planes=new Uint8Array(3*n);
        const hist=Array.from({length:3},()=>new Uint32Array(256));
        for(let i=0,p=0;i<n;i++,p+=4) {
          const r=data[p],g=data[p+1],b=data[p+2];
          planes[i]=g;planes[i+n]=r;planes[i+2*n]=b;
          hist[0][g]++;hist[1][r]++;hist[2][b]++;
        }
        Object.assign(meta,{width,height,hist,ms:[0]});
        return planes;
      } catch (error) {
        throw Error(file.name+" · "+(error instanceof RangeError ? error.message :
          "열 수 없는 이미지입니다. PNG, JPEG, TIFF, WebP, BMP 파일을 선택하세요."));
      }
    }
  };
}

function checkImageSize(w,h) {
  if (!w || !h || w>16384 || h>16384 || w*h>16777216)
    throw RangeError("한 장에 최대 16,777,216픽셀까지 표시할 수 있습니다.");
}

async function imagePixels(file) {
  if (file.size>256*1024*1024) throw RangeError("한 파일의 크기는 256MB까지 지원합니다.");
  if (!/\.(png|jpe?g|tiff?|webp|bmp)$/i.test(file.name)) throw Error();
  const url=URL.createObjectURL(file);
  try {
    const image=new Image();
    image.src=url;
    try { await image.decode(); }
    catch(error) {
      // Browsers without a native TIFF decoder can open common single-plane TIFFs.
      if (/\.tiff?$/i.test(file.name)) return tiffPixels(await file.arrayBuffer());
      throw error;
    }
    const w=image.naturalWidth,h=image.naturalHeight;
    checkImageSize(w,h);
    const canvas=document.createElement("canvas");
    canvas.width=w;canvas.height=h;
    const ctx=canvas.getContext("2d",{alpha:false});
    ctx.drawImage(image,0,0);
    const pixels=ctx.getImageData(0,0,w,h);
    canvas.width=canvas.height=1;
    return pixels;
  } finally { URL.revokeObjectURL(url); }
}

// First IFD of baseline, uncompressed, chunky grayscale/RGB TIFF (8 or 16 bit).
// Reject unsupported encodings instead of interpreting them as raw pixels.
function tiffPixels(buffer) {
  const view=new DataView(buffer), order=view.getUint16(0), le=order===0x4949;
  const u16=p=>view.getUint16(p,le), u32=p=>view.getUint32(p,le);
  if ((!le && order!==0x4d4d) || u16(2)!==42) throw Error();
  const dir=u32(4), tags=new Map(), count=u16(dir);
  if(count>4096)throw Error();
  for(let i=0;i<count;i++) {
    const p=dir+2+12*i;
    tags.set(u16(p),p);
  }
  function values(tag, fallback) {
    const p=tags.get(tag);
    if(p===undefined) return [fallback];
    const type=u16(p+2), n=u32(p+4);
    if((type!==3 && type!==4)||!n||n>16384)throw Error();
    const size=type===3?2:4, base=n*size<=4?p+8:u32(p+8);
    return Array.from({length:n},(_,i)=>size===2?u16(base+i*size):u32(base+i*size));
  }
  const tag=(id,init)=>values(id,init)[0];
  const w=tag(256),h=tag(257),samples=tag(277,1),photo=tag(262);
  checkImageSize(w,h);
  const bits=values(258,1), bytes=bits[0]/8;
  const rows=tag(278,h), offsets=values(273), sizes=values(279);
  if(![1,2].includes(bytes) || !bits.every(b=>b===bits[0]) ||
      !(samples===1 && [0,1].includes(photo) || samples===3 && photo===2) ||
      tag(259,1)!==1 || tag(274,1)!==1 || tag(284,1)!==1 || tag(317,1)!==1 ||
      !values(339,1).every(v=>v===1) || !rows || offsets.length!==Math.ceil(h/rows) ||
      sizes.length!==offsets.length) throw RangeError("이 TIFF 형식은 이 브라우저에서 지원하지 않습니다. macOS 앱에서 열어 보세요.");
  const data=new Uint8ClampedArray(w*h*4);
  for(let s=0;s<offsets.length;s++) {
    let pos=offsets[s];
    const length=w*Math.min(rows,h-s*rows);
    const needed=length*samples*bytes;
    if(!Number.isInteger(pos)||sizes[s]!==needed||pos+needed>buffer.byteLength)throw Error();
    const read=()=>{const v=bytes===1?view.getUint8(pos):Math.round(u16(pos)/257);pos+=bytes;return v};
    for(let i=0,p=s*rows*w*4;i<length;i++,p+=4) {
      const r=read();
      data[p]=photo===0?255-r:r;
      data[p+1]=samples===1?data[p]:read();
      data[p+2]=samples===1?data[p]:read();
      data[p+3]=255;
    }
  }
  return {width:w,height:h,data};
}
