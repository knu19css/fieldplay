// node tests/data.cjs [path to a local playback folder]  (Node 22+)
const assert = require("node:assert/strict");
const fs = require("node:fs/promises");
const path = require("node:path");
const vm = require("node:vm");
const {createHash} = require("node:crypto");
const digest = bytes => createHash("sha256").update(bytes).digest("hex");

async function main(root) {
  const web = path.join(__dirname, "../docs");
  const api = {window:{DecompressionStream},Blob,DecompressionStream,atob,Uint8Array};
  vm.createContext(api);
  for(const script of ["source.js","colors.js","demo.js"]) {
    vm.runInContext(await fs.readFile(path.join(web,script),"utf8"),api);
  }
  assert.throws(() => api.assignment('const dataset={};alert(1);',"dataset"));
  await assert.rejects(() => api.unpack('loadFirstFrame(9,"bad");','loadFirstFrame(1,"',1));
  assert.equal(api.validRanges([[12,12],[0,255],[3,5]]),false);
  const sample = api.demoSource();
  const grid = await sample.load(0,-1);
  assert.deepEqual(grid.slice(0,340*256*4), await sample.load(0,0));
  for(const bins of sample.timeline.times[0].hist) assert.equal(bins.reduce((n,v)=>n+v,0),20*340*256);
  console.log("Sample frames, histogram counts and input checks passed");
  if (!root) return;
  const paths = [];
  for(const dir of ["time_frames","first_frames"]) {
    for(const file of await fs.readdir(path.join(root,dir))) paths.push(dir+"/"+file);
  }
  const source=await api.fromFolder({paths,text:file => fs.readFile(path.join(root,file),"utf8")});
  const {fields,width,height,lut,ranges}=source.dataset;
  const maps=api.channelMaps(ranges,[true,true,true],lut);
  const rgba=new Uint8ClampedArray(width*height*4), rgb=Buffer.alloc(width*height*3);
  const times=source.timeline.times;
  for(let t=0;t<times.length;t++) {
    const row=times[t];
    assert.equal(digest(await source.load(t,-1)),row.grid);
    const bins=Array.from({length:3},()=>new Uint32Array(256));
    for(let i=0;i<fields.length;i++) {
      const bytes=await source.load(t,i);
      assert.equal(digest(bytes),row.full[i].planes);
      api.colorize(bytes,maps,false,rgba);
      for(let p=0,k=0;p<rgba.length;p+=4) {
        rgb[k++]=rgba[p]; rgb[k++]=rgba[p+1]; rgb[k++]=rgba[p+2];
      }
      assert.equal(digest(rgb),row.full[i].rgb);
      for(let c=0;c<3;c++) {
        const counts=bins[c];
        for(let k=c*width*height,end=k+width*height;k<end;k++) counts[bytes[k]]++;
      }
    }
    for(let c=0;c<3;c++) assert.deepEqual([...bins[c]],[...row.hist[c]]);
    if((t+1)%5===0) console.log("Time points checked",t+1);
  }
  console.log("Verified",times.length,"grids and histograms,",times.length*fields.length,"full planes and RGB frames");
}
main(process.argv[2]).catch(error=>{console.error(error);process.exitCode=1});
