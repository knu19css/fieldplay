// Requires Playwright. Always run against a local build when using real data.
const assert = require("node:assert/strict");
const {chromium} = require("playwright");
const path = require("node:path");
const fs = require("node:fs/promises");
const {pathToFileURL} = require("node:url");

async function main() {
  const url = process.env.TEST_URL || pathToFileURL(path.resolve(__dirname,"../docs/index.html")).href;
  const folder = process.argv[2];
  if (folder) assert.equal(new URL(url).protocol,"file:", "Use a local build for real data");
  const browser = await chromium.launch({channel:"chrome",headless:true});
  try {
    const page = await browser.newPage({viewport:{width:1440,height:900}});
    const errors = [], network = [];
    page.setDefaultTimeout(12000);
    page.on("pageerror",err=>errors.push(err.message));
    page.on("console",msg=>{ if(msg.type()==="error") errors.push(msg.text().slice(0,200)); });
    page.on("request",req=>{ if(/^https?:/.test(req.url())) network.push(req.url()); });
    await page.goto(url);
    const click = selector => page.locator(selector).first().click();
    const text = selector => page.locator(selector).textContent();
    const frame = n => page.waitForSelector('body[data-frame="'+n+'"]');
    const source = kind=>page.waitForSelector("body[data-source="+kind+"]");
    page.on("pageerror",err=>console.error(err.message));
    await page.waitForSelector("#dropArea");
    assert.equal(await page.locator(".tile").count(),0);
    assert.equal(await text("#dropArea strong"),"파일 넣기");
    assert.ok(await page.isDisabled("#playPause"));
    // Choose two images via the central button. They have different dimensions and reversed names.
    const picker=page.waitForEvent("filechooser");
    await click("#dropArea");
    const files=await picker;
    assert.ok(files.isMultiple());
    await files.setFiles(["icon-512.png","icon-192.png"].map(n=>path.resolve(__dirname,"../docs",n)));
    await source("images");
    assert.equal(await text("#datasetName"),"icon-192.png");
    assert.equal(await text("#ready"),"192 × 192");
    await click("#stepNext");await frame(2);
    assert.equal(await text("#ready"),"512 × 512");
    await click("#histOpen2");
    assert.ok((await text("#histStats")).includes("262,144"));
    await click("#closeHist");
    await click("#clear");await source("empty");
    await page.setInputFiles("#images",{name:"bad.png",mimeType:"image/png",buffer:Buffer.from("bad")});
    await page.waitForSelector("#problem:not([hidden])");
    await source("empty");
    await click("#problem button");
    // Drop a generated PNG and compare the actual displayed RGB bytes.
    await page.evaluate(async()=>{
      const c=document.createElement("canvas");
      c.width=3;c.height=2;
      const ctx=c.getContext("2d");
      ctx.fillStyle="rgb(20, 90, 160)";ctx.fillRect(0,0,3,2);
      const dt=new DataTransfer();
      dt.items.add(new File([await new Promise(done=>c.toBlob(done))],"drop.png",{type:"image/png"}));
      document.getElementById("dropArea").dispatchEvent(new DragEvent("drop",{dataTransfer:dt,bubbles:true}));
    });
    await source("images");
    assert.ok(await page.isDisabled("#playPause"));
    assert.deepEqual(await page.locator(".tile canvas").evaluate(c=>[...c.getContext("2d").getImageData(0,0,1,1).data]),[20,90,160,255]);
    // Two uncompressed 16-bit grayscale pixels, stored in a little-endian TIFF.
    const tiff=Buffer.alloc(126);
    tiff.write("II");tiff.writeUInt16LE(42,2);tiff.writeUInt32LE(8,4);
    const entries=[[256,2],[257,1],[258,16],[259,1],[262,1],[273,122],[277,1],[278,1],[279,4]];
    tiff.writeUInt16LE(entries.length,8);
    for(const [i,[tag,value]] of entries.entries()){
      const off=10+12*i;
      tiff.writeUInt16LE(tag,off);
      tiff.writeUInt16LE(tag===273?4:3,off+2);
      tiff.writeUInt32LE(1,off+4);tiff.writeUInt32LE(value,off+8);
    }
    tiff.writeUInt16LE(65535,124);
    await page.setInputFiles("#images",{name:"gray.tif",mimeType:"image/tiff",buffer:tiff});
    await page.waitForFunction(()=>document.querySelector("#datasetName").textContent==="gray.tif");
    assert.deepEqual(await page.locator(".tile canvas").evaluate(c=>[...c.getContext("2d").getImageData(0,0,2,1).data]),[0,0,0,255,255,255,255,255]);
    const picker2=page.waitForEvent("filechooser");
    await click("#openImages");
    await (await picker2).setFiles(path.resolve(__dirname,"../docs/icon-192.png"));
    await page.waitForFunction(()=>document.querySelector("#datasetName").textContent==="icon-192.png");
    await click("#clear");await source("empty");
    await click("#help");await click("#demo");await source("demo");
    console.log("Empty launch, image pickers, multiple images, drag/drop, RGB, 16-bit TIFF and invalid input passed");
    assert.equal(await page.locator(".tile").count(),20);
    if (process.env.SCREENSHOT) await page.screenshot({path:process.env.SCREENSHOT});
    if (folder) {
      await page.setInputFiles("#folder",path.resolve(folder));
      await page.waitForSelector("body[data-source=folder], #problem:not([hidden])");
      assert.equal(await page.locator("#problem").isVisible(),false,await text("#problem"));
      assert.equal(await page.locator("#media").isVisible(),true);
      await click("#media");
      await page.getByText("DIC 합본 MP4",{exact:true}).click();
      await page.waitForFunction(()=>document.getElementById('player').videoWidth>0);
      await page.keyboard.press("Escape");
    }
    await click("#stepNext"); await frame(2);
    await page.keyboard.press("Comma"); await frame(1);
    await page.keyboard.press("k");
    await page.waitForFunction(()=>Number(document.body.dataset.frame)>1);
    await page.keyboard.press("k");
    assert.equal(await page.getAttribute("#playPause","aria-pressed"),"false");
    await click(".tile");
    await page.waitForSelector("#zoom:not([hidden])");
    assert.equal(await text("#afterLabel"),"형광만");
    assert.equal(await page.locator("#afterView").getAttribute("width"),folder?"1360":"340");
    await page.keyboard.press("ArrowLeft");
    await page.waitForFunction(()=>document.querySelector("#zoomTitle").textContent.startsWith("시야 20"));
    await page.locator("#scrub").focus();
    await page.keyboard.press("End"); await frame(30);
    await click("#histOpen0");
    assert.ok((await text("#histStats")).includes(folder?"1,392,640":"87,040"));
    await click("#dialogNormal");
    await click("#closeHist");
    await click("#closeZoom");
    await page.waitForSelector("#grid:not([hidden])");
    await click("[data-mode=wipe]");
    await page.waitForSelector("#splitGroup:not([hidden])");
    await page.keyboard.down("Space");
    await page.waitForSelector('[data-mode=before][aria-pressed=true]');
    await page.keyboard.up("Space");
    await click("#dic");
    await click("#on1");
    await page.fill("#v0_0","34");
    await page.keyboard.press("Enter");
    const downloaded = page.waitForEvent("download");
    await click("#save");
    const settings = await downloaded;
    const parsed = JSON.parse(await fs.readFile(await settings.path(),"utf8"));
    assert.equal(parsed.frame,"T0030");assert.equal(parsed.dic,false);assert.equal(parsed.visible.Red,false);
    assert.equal(parsed.ranges[2][0],34);
    await click("#resetRaw");
    assert.equal(await page.inputValue("#v0_0"),"0");
    await page.setInputFiles("#upload",await settings.path());
    await page.waitForFunction(()=>document.querySelector("#v0_0").value==="34");
    await click("#help"); await click("#demo"); await frame(1);
    await page.keyboard.press("Period"); await frame(2);
    assert.equal(await page.locator(".tile").count(),20);
    for(const width of [320,390,768,1024,1440]) {
      await page.setViewportSize({width,height:820});
      await page.waitForTimeout(120);
      assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true, String(width));
      assert.equal(await page.locator("#kind").isVisible(),true);
    }
    if (url.startsWith("http")) {
      await page.evaluate(async()=>{await navigator.serviceWorker.ready});
      const cached = await page.evaluate(async()=> (await (await caches.open((await caches.keys())[0])).keys()).length);
      assert.ok(cached>=15);
      await page.context().setOffline(true);
      await page.reload(); await page.waitForSelector("#dropArea"); await click("#help"); await click("#demo"); await frame(1); await click("#stepNext"); await frame(2);
      console.log("Offline launch passed,",cached,"cached assets");
    } else assert.deepEqual(network,[]);
    assert.deepEqual(errors,[]);
    console.log(folder?"Local dataset and media":"Demo","passed playback, zoom, histogram, settings, source switching and layout");
  } finally { await browser.close(); }
}
main().catch(err=>{console.error(err);process.exitCode=1});
