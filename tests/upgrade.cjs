// Run with node tests/upgrade.cjs /path/to/1.0.0/FieldPlay-Web
// Serve both releases from the same loopback origin, without changing the user's browser.
const assert = require("node:assert/strict");
const fs = require("node:fs");
const http = require("node:http");
const path = require("node:path");
const {chromium} = require("playwright");

const previous = process.argv[2];
const current = path.resolve(__dirname,"../docs");
const version = fs.readFileSync(path.join(current,"sw.js"),"utf8").match(/const version = "([\d.]+)"/)[1];
const types = {js:"text/javascript",css:"text/css",html:"text/html",webmanifest:"application/manifest+json",
  png:"image/png",svg:"image/svg+xml"};
const headers = {"Cache-Control":"max-age=600"};
let directory = previous;
const server = http.createServer((request,response)=>{
  const pathname = new URL(request.url,"http://localhost").pathname;
  const match = pathname.match(/^\/fieldplay\/([\w-]+\.(?:js|css|html|webmanifest|png|svg))?$/);
  if (!match) {response.writeHead(404).end();return;}
  const file = match[1] || "index.html";
  const location = path.join(directory,file);
  if (!fs.existsSync(location)) {response.writeHead(404).end();return;}
  response.writeHead(200,{...headers,"Content-Type":types[path.extname(file).slice(1)]});
  response.end(fs.readFileSync(location));
});

async function check(browser,start,mode) {
  const context=await browser.newContext();
  try {
    directory=previous;
    const oldTab=await context.newPage();
    await oldTab.goto(start);
    await oldTab.waitForFunction(()=>!!navigator.serviceWorker.controller);
    assert.equal(await oldTab.locator(".tile").count(),20);
    // Keep the legacy tab open, as an installed PWA or a second tab could be.
    directory=current;
    const page=await context.newPage();
    const link=start+"?v="+version;
    await page.goto(mode==="direct"?link:start);
    const empty=async()=>{
      await page.waitForSelector("#dropArea",{timeout:5000});
      assert.equal(await page.locator(".tile").count(),0);
      assert.equal(await page.locator("#dropArea strong").textContent(),"파일 넣기");
    };
    if(mode==="direct") await empty();
    await page.evaluate(async v=>{
      const reg=await navigator.serviceWorker.ready;
      await reg.update();
      for(let i=0;i<100;i++){
        const keys=await caches.keys();
        if(keys.length===1 && keys[0].endsWith(":"+v) &&
           navigator.serviceWorker.controller?.state==="activated" &&
           !reg.installing && !reg.waiting) return;
        await new Promise(resolve=>setTimeout(resolve,75));
      }
      throw Error("The new offline cache did not activate");
    },version);
    await page.reload(); await empty();
    assert.equal(await oldTab.locator(".tile").count(),20,"Do not reload another active tab");
    await context.setOffline(true);
    for(const target of [start,link,start+"index.html"]) {await page.goto(target);await empty();}
    console.log(mode,"passed update with legacy tab open and offline restart");
  } finally {await context.close();}
}
async function main(){
  assert.ok(previous && fs.existsSync(path.join(previous,"sw.js")),"Pass an extracted 1.0.0 web directory");
  await new Promise(ok=>server.listen(0,"127.0.0.1",ok));
  const start="http://127.0.0.1:"+server.address().port+"/fieldplay/";
  const browser=await chromium.launch({channel:"chrome",headless:true});
  try {for (const mode of ["direct","reload"]) await check(browser,start,mode);}
  finally {await browser.close();}
}
main().catch(err=>{console.error(err);process.exitCode=1}).finally(()=>server.close());
