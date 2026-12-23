"use strict";

function mountViewer(source, first) {
  const {dataset,timeline}=source;
  const controller=new AbortController(), observers=[];
  const listen=(target,type,callback)=>target.addEventListener(type,callback,{signal:controller.signal});
  function observe(element,callback){
    const observer=new ResizeObserver(callback);
    observer.observe(element);
    observers.push(observer);
  }
  byId("workspace").replaceChildren(byId("viewer").content.cloneNode(true));
  const W=dataset.width,H=dataset.height,N=W*H;
  const channels=["Green","Red",source.images?"Blue":"Hoechst"];
  let displayW=W,displayH=H;
  const rawRanges=channels.map(()=>[0,255]);
  const videoRanges=dataset.ranges;
  const fields=dataset.fields;
  const state={ranges:videoRanges.map(pair=>pair.slice()),enabled:[true,true,true],
    dic:!source.images,mode:"after",reference:"raw",split:50,holding:false,zoom:-1};
  const stage=byId("stage"),grid=byId("grid"),zoom=byId("zoom");
  const enc=n=>String(n).padStart(2,"0");
  const fmt=n=>Number(n).toFixed(2)+"%";
  const baseRanges=()=>state.reference==="raw"?rawRanges:videoRanges;
  const colors=["#62e3a2","#ff797e","#48d6f3"];
  const frames=new Array(fields.length);
  const tiles=[];
  let raf=0,priorMode="after";
  const [thumbW,thumbH]=timeline.preview;
  const fullImage=new ImageData(W,H);
  let previewImage=new ImageData(thumbW,thumbH);
  for(const name of ["beforeView","afterView"]){
    const c=byId(name);c.width=W;c.height=H;
  }
  const cdfs=channels.map(()=>new Float64Array(256));
  const dicCount=fields.filter(f=>f.dic).length;
  const total=timeline.times.length;
  const movie={index:-1,requested:0,playing:false,focus:-1,version:0,timer:0,target:0,waiting:false};
  const intensityHistogram=createHistogram({images:source.images,state,movie,frames,fields,channels,colors,cdfs,N,enc,adjust,observe});
  function makeControls(){
    channels.forEach((name,i)=>{
      const box=document.createElement("div");
      box.className="channel";box.id="ch"+i;box.style.setProperty("--c",colors[i]);
      box.innerHTML='<div class="row"><label class="main"><input type="checkbox" checked id="on'+i+
        '" style="accent-color:var(--c)"><strong>'+name+'</strong></label><span class="limits">기존　<b>'+
        videoRanges[i].join(" – ")+'</b></span></div>';
      intensityHistogram.mount(box,i);
      const controls=document.createElement("div");
      controls.className="rangePair";
      box.appendChild(controls);
      ["하한","상한"].forEach((lab,k)=>{
        const line=document.createElement("div"),key=i+"_"+k;
        line.className="item";
        line.innerHTML='<label for="s'+key+'">'+lab+'</label><input id="s'+key+'" type="range" min="0" max="255" step="1" aria-label="'+name+" "+lab+
          '"><input type="number" id="v'+key+'" min="0" max="255" step="1" aria-label="'+name+" "+lab+' 입력">';
        controls.appendChild(line);
      });
      const trim=document.createElement("div");trim.className="trim";
      trim.innerHTML='<span>하한 이하　<b id="lo'+i+'"></b></span><span>상한 이상　<b id="hi'+i+'"></b></span>';
      box.appendChild(trim);byId("channels").appendChild(box);
      byId("on"+i).onchange=e=>{state.enabled[i]=e.target.checked;syncControls();schedule()};
      for(let k=0;k<2;k++){
        const s=byId("s"+i+"_"+k),v=byId("v"+i+"_"+k);
        s.oninput=()=>adjust(i,k,s.valueAsNumber);
        v.onchange=()=>adjust(i,k,v.valueAsNumber);
        v.onkeydown=e=>{if(e.key==="Enter")v.blur()};
      }
    });
    intensityHistogram.connect();
    syncControls();
  }
  function adjust(i,k,n){
    const pair=state.ranges[i];
    if(Number.isFinite(n)){
      pair[k]=k===0?Math.max(0,Math.min(Math.round(n),pair[1]-1)):
                    Math.max(pair[0]+1,Math.min(Math.round(n),255));
      if(state.mode==="before")state.mode="after";
    }
    syncControls();schedule();
  }
  function syncControls(){
    state.ranges.forEach(([a,b],i)=>{
      const enabled=state.enabled[i];
      byId("on"+i).checked=enabled;
      byId("ch"+i).classList.toggle("off",!enabled);
      for(let k=0;k<2;k++){
        for(const prefix of ["s","v"]){
          const el=byId(prefix+i+"_"+k);
          el.value=k===0?a:b;el.disabled=!enabled;
        }
      }
    });
    syncPercentages();
  }
  function syncPercentages(){
    if(movie.index<0)return;
    const displayed=intensityHistogram.currentCounts();
    state.ranges.forEach(([a,b],i)=>{
      const cnt=displayed[i];
      byId("lo"+i).textContent=fmt(100*cnt[a]/cnt[255]);
      byId("hi"+i).textContent=fmt(100*(cnt[255]-cnt[b-1])/cnt[255]);
    });
    intensityHistogram.draw();
  }
  function layout(){
    const w=stage.clientWidth,h=stage.clientHeight,gap=5;
    if(w<5||h<5)return;
    let best=0,cols=5;
    for(let c=1;c<=Math.min(12,fields.length);c++){
      const r=Math.ceil(fields.length/c);
      const size=Math.min((w-gap*(c-1))/c,(h-gap*(r-1))/r*displayW/displayH);
      if(size>best){best=size;cols=c}
    }
    grid.style.gridTemplateColumns="repeat("+cols+","+Math.max(1,Math.floor(best))+"px)";
    grid.style.gridAutoRows=Math.max(1,Math.floor(best*displayH/displayW))+"px";
  }
  function createGrid(){
    fields.forEach((f,i)=>{
      const tile=document.createElement("button");
      tile.className="tile"+(f.dic?" hasDic":"");
      tile.setAttribute("aria-label","시야 "+f.id+" 확대");
      tile.innerHTML='<canvas></canvas><span>'+enc(f.id)+'</span>';
      tile.firstChild.width=thumbW;tile.firstChild.height=thumbH;
      if(source.images){
        tile.tabIndex=-1;tile.setAttribute("role","img");tile.setAttribute("aria-label","현재 이미지");
      } else tile.onclick=()=>openZoom(i);
      grid.appendChild(tile);
      const canvas=tile.firstChild;
      tiles.push({tile,canvas,ctx:canvas.getContext("2d",{alpha:false})});
    });
    layout();observe(stage,layout);
  }
  const maps = ranges => channelMaps(ranges,state.enabled,dataset.lut);
  function onStage(){
    const mode=state.holding?"before":state.mode,detail=state.zoom>=0;
    const wipe=mode==="wipe",paired=mode==="paired";
    byId("compareDic").hidden=!fields[state.zoom]?.dic;
    byId("compareDic").setAttribute("aria-pressed",String(paired));
    const ref=byId("reference").selectedOptions[0].text;
    for(const btn of document.querySelectorAll("[data-mode]"))btn.setAttribute("aria-pressed",String(btn.dataset.mode===mode));
    byId("splitGroup").hidden=!wipe||detail;
    byId("hold").classList.toggle("active",state.holding);
    stage.classList.toggle("wipe",wipe&&!detail);
    stage.style.setProperty("--split",state.split+"%");
    byId("modeText").textContent=wipe?("왼쪽 "+ref+"　/　오른쪽 조절값"):mode==="before"?ref:"조절값";
    zoom.hidden=!detail;grid.hidden=detail;
    if(detail){
      const f=fields[state.zoom];
      byId("zoomTitle").textContent="시야 "+enc(f.id)+(paired?"":state.dic?(f.dic?" · DIC 포함":" · DIC 없음"):"");
      byId("beforeLabel").textContent=paired?"DIC 포함":ref;
      byId("afterLabel").textContent=paired?"형광만":"조절값";
      if(paired)byId("modeText").textContent="왼쪽 DIC 포함　/　오른쪽 형광만";
      zoom.classList.toggle("single",mode==="after");
      zoom.classList.toggle("onlyBefore",mode==="before");
      byId("statusHelp").textContent="← → 시야 이동　·　Esc 전체 보기";
    }else{
      byId("statusHelp").textContent=source.images ? (total>1?"파일명 순서　·　K 재생 / 정지":"") :
        "시야를 클릭하면 확대합니다.　·　K 재생 / 정지";
    }
    return mode;
  }
  function paintDetail(i,mode,before,after){
    const f=frames[i];if(!f)return;
    if(mode!=="after"){
      colorize(f.raw,mode==="paired"?after:before,mode==="paired"||state.dic,fullImage.data);
      byId("beforeView").getContext("2d").putImageData(fullImage,0,0);
    }
    if(mode!=="before"){
      colorize(f.raw,after,mode!=="paired"&&state.dic,fullImage.data);
      byId("afterView").getContext("2d").putImageData(fullImage,0,0);
    }
  }
  function paintTile(i,mode,before,after){
    const {ctx,canvas}=tiles[i];
    const ratio=mode==="before"?1:mode==="after"?0:state.split/100;
    const boundary=Math.round(canvas.width*ratio);
    function layer(map,x,width){
      if(!width)return;
      colorize(frames[i].small,map,state.dic,previewImage.data);
      ctx.putImageData(previewImage,0,0,x,0,width,canvas.height);
    }
    layer(before,0,boundary);layer(after,boundary,canvas.width-boundary);
  }
  function schedule(){
    cancelAnimationFrame(raf);
    raf=requestAnimationFrame(showMovieFrame);
  }
  function openZoom(i){
    if(!frames[i])return;
    if(state.zoom===-1){priorMode=state.mode;state.mode=state.dic&&fields[i].dic?"paired":"wipe"}
    if(state.mode==="paired"&&!fields[i].dic)state.mode="wipe";
    state.zoom=i;state.holding=false;
    focusMovie();

  }
  function closeZoom(){
    if(state.zoom<0)return;
    state.zoom=-1;state.mode=priorMode;state.holding=false;
    focusMovie();

  }
  function reset(ranges){
    state.ranges=ranges.map(pair=>pair.slice());
    state.enabled=[true,true,true];
    if(state.mode==="before")state.mode="after";
    syncControls();schedule();
  }
  function toggleHold(on){
    if(state.holding===on)return;
    state.holding=on;schedule();
  }
  function actions(){
    document.querySelectorAll("[data-mode]").forEach(b=>b.onclick=()=>{
      state.mode=b.dataset.mode;state.holding=false;schedule();
    });
    byId("reference").onchange=e=>{state.reference=e.target.value;if(state.mode==="after"||state.mode==="paired")state.mode="wipe";schedule()};
    byId("split").oninput=e=>{state.split=e.target.valueAsNumber;schedule()};
    byId("compareDic").onclick=()=>{state.mode=state.mode==="paired"?"wipe":"paired";state.holding=false;schedule()};
    byId("dic").onchange=e=>{state.dic=e.target.checked;if(state.mode==="paired")state.mode="after";schedule()};
    byId("resetRaw").onclick=()=>reset(rawRanges);
    byId("resetVideo").onclick=()=>reset(videoRanges);
    byId("prev").onclick=()=>openZoom((state.zoom+fields.length-1)%fields.length);
    byId("next").onclick=()=>openZoom((state.zoom+1)%fields.length);
    byId("closeZoom").onclick=closeZoom;
    const hold=byId("hold");
    hold.onpointerdown=e=>{e.preventDefault();hold.setPointerCapture(e.pointerId);toggleHold(true)};
    hold.onpointerup=hold.onpointercancel=hold.onlostpointercapture=()=>toggleHold(false);
    listen(window,"blur",()=>toggleHold(false));
    listen(window,"keydown",e=>{
      if(document.querySelector("dialog[open]"))return;
      if(e.key==="Escape"){closeZoom();return}
      if(e.ctrlKey||e.metaKey||e.altKey||e.target.matches("input[type=number],select"))return;
      if(e.code==="Space"&&e.target.matches("input[type=checkbox]:focus-visible"))return;
      if(e.code==="Space"){e.preventDefault();toggleHold(true);return}
      if(state.zoom>=0&&!e.target.matches("input[type=range]")&&["ArrowLeft","ArrowRight"].includes(e.key)){
        e.preventDefault();openZoom((state.zoom+(e.key==="ArrowLeft"?fields.length-1:1))%fields.length);
      }
    });
    listen(window,"keyup",e=>{if(e.code==="Space")toggleHold(false)});
    byId("save").onclick=()=>{
      const config={frame:movieLabel(),ranges:Object.fromEntries(state.ranges.map((pair,i)=>[i+2,pair])),
        visible:Object.fromEntries(channels.map((n,i)=>[n,state.enabled[i]])),dic:state.dic,
        reference:state.reference,original_lut:source.images?"RGB":source.demo?"synthetic":"C0004_cellSens.lut"};
      saveSettings(config);
    };
    byId("restore").onclick=()=>byId("upload").click();
    byId("upload").onchange=async e=>{
      const file=e.target.files[0];if(!file)return;
      try{
        if(file.size>65536)throw new Error();
        const config=JSON.parse(await file.text());
        if(controller.signal.aborted)return;
        const ranges=channels.map((_,i)=>config.ranges[i+2]);
        const visibility=channels.map(name=>config.visible[name]);
        if(!validRanges(ranges)||!visibility.every(v=>typeof v==="boolean")||
          typeof config.dic!=="boolean"||!["raw","video"].includes(config.reference))throw new Error();
        state.ranges=ranges;state.enabled=visibility;
        byId("dic").checked=state.dic=config.dic;
        byId("reference").value=state.reference=config.reference;
        if(state.mode==="before"||state.mode==="paired")state.mode="after";
        syncControls();schedule();notify("저장한 표시 설정을 불러왔습니다.");
      }catch{notify("이 화면에서 저장한 JSON 설정 파일을 선택해 주세요.")}
      e.target.value="";
    };
    byId("copy").onclick=async()=>{
      const str=movieLabel()+"  "+channels.map((name,i)=>name+" "+state.ranges[i].join("–")+(state.enabled[i]?"":" (숨김)")).join(", ")+", DIC "+(state.dic?"ON":"OFF");
      try{if(bridge)await bridge.postMessage({action:"copy",text:str});else await navigator.clipboard.writeText(str);notify("표시 설정을 복사했습니다.")}
      catch{notify(str)}
    };
  }

  const movieLabel=()=>"T"+String(movie.index+1).padStart(4,"0");
  const period=()=>1000/Number(byId("speed").value);
  const clockText=ms=>{
    const sec=Math.round(ms/1000);
    return [Math.floor(sec/3600),Math.floor(sec/60)%60,sec%60].map(enc).join(":");
  };

  // Keep grid and detail caches separate so scrubbing never retains the whole dataset.
  const overviewCache=new Map([[0,first]]),detailCache=new Map(),requests=new Map();
  function getData(t,i=-1){
    const key=i<0?t:t+"_"+i, cache=i<0?overviewCache:detailCache;
    if(cache.has(key)){
      const data=cache.get(key);
      cache.delete(key); cache.set(key,data);
      return Promise.resolve(data);
    }
    if(requests.has(key))return requests.get(key);
    const job=source.load(t,i).then(data=>{
      cache.set(key,data);
      while(cache.size>(source.images?2:5))cache.delete(cache.keys().next().value);
      return data;
    }).finally(()=>requests.delete(key));
    requests.set(key,job);
    return job;
  }
  function showMovieFrame(){
    // 채널 조작 중에도 현재 표시하기로 확정된 프레임의 픽셀만 사용한다.
    if(controller.signal.aborted||movie.index<0||movie.focus!==state.zoom)return;
    const mode=onStage(),before=maps(baseRanges()),after=maps(state.ranges);
    if(state.zoom>=0)paintDetail(state.zoom,mode,before,after);
    else for(let i=0;i<fields.length;i++)paintTile(i,mode,before,after);
  }
  function applyFrame(t,focus,small,raw){
    const meta=timeline.times[t];
    if(source.images){
      displayW=meta.width;displayH=meta.height;
      byId("datasetName").textContent=meta.name;
      const canvas=tiles[0].canvas;
      if(canvas.width!==displayW||canvas.height!==displayH){
        canvas.width=displayW;canvas.height=displayH;
        previewImage=new ImageData(displayW,displayH);
        layout();
      }
    }
    let offset=0;
    fields.forEach((f,i)=>{
      const size=source.images?small.length:(3+Number(f.dic))*thumbW*thumbH;
      frames[i]={small:small.subarray(offset,offset+size),raw:i===focus?raw:null};
      offset+=size;
    });
    const last=movie.focus;
    movie.index=t;movie.focus=focus;
    meta.hist.forEach((counts,c)=>{
      let sum=0;counts.forEach((n,v)=>{sum+=n;cdfs[c][v]=sum});
    });
    syncPercentages();
    const stamp=clockText(meta.ms[Math.max(focus,0)]);
    byId("elapsed").textContent=stamp;
    byId("frameNumber").textContent=source.images?"이미지 "+enc(t+1):movieLabel();
    byId("counts").textContent=enc(t+1)+" / "+total;
    byId("scrub").value=t+1;
    byId("scrub").setAttribute("aria-valuetext",source.images?meta.name:movieLabel()+" "+stamp);
    byId("ready").textContent=focus<0&&!source.images?fields.length+"개 시야":displayW+" × "+displayH;
    byId("ready").classList.remove("error");
    showMovieFrame();
    if(last!==focus){
      (focus<0?tiles[last].tile:byId("closeZoom")).focus({preventScroll:true});
    }
    document.body.dataset.frame=String(t+1);
    document.body.dataset.loaded=String(fields.length);
    for(const id of ["playPause","stepBack","stepNext","scrub","speed","repeat"])byId(id).disabled=total<2;
  }
  function setRunning(on){
    movie.playing=on;
    const b=byId("playPause");
    b.setAttribute("aria-pressed",String(on));
    b.textContent=on?"Ⅱ 일시정지":"▶ 재생";
    if(!on){clearTimeout(movie.timer);movie.target=0}
  }
  function nextFrame(){
    if(!movie.playing)return;
    if(movie.index===total-1&&!byId("repeat").checked){setRunning(false);return}
    movie.target=Math.max(movie.target+period(),performance.now()+period()*.45);
    selectFrame((movie.index+1)%total);
  }
  function planNext(){
    clearTimeout(movie.timer);
    if(!movie.playing||movie.waiting)return;
    const next=(movie.index+1)%total;
    if(next!==0||byId("repeat").checked){
      getData(next).catch(()=>{});
      if(state.zoom>=0)getData(next,state.zoom).catch(()=>{});
    }
    if(!movie.target)movie.target=performance.now()+period();
    movie.timer=setTimeout(nextFrame,Math.max(12,movie.target-performance.now()));
  }
  async function selectFrame(t){
    clearTimeout(movie.timer);
    const version=++movie.version,focus=state.zoom;
    movie.requested=t;movie.waiting=true;
    const busy=setTimeout(()=>{if(movie.version===version)stage.classList.add("pending")},250);
    try{
      const [gridBytes,detail]=await Promise.all([getData(t),focus<0?null:getData(t,focus)]);
      if(version!==movie.version)return;
      applyFrame(t,focus,gridBytes,detail);
    }catch(e){
      if(version!==movie.version)return;
      setRunning(false);
      console.error(e);byId("ready").textContent="프레임 로드 실패";
      byId("ready").classList.add("error");
      notify(e.message);
      if(movie.focus<0&&state.zoom>=0)state.mode=priorMode;
      if(movie.focus>=0&&state.zoom<0)state.mode="after";
      state.zoom=movie.focus;movie.requested=movie.index;
      if(movie.index>=0){byId("scrub").value=movie.index+1;showMovieFrame()}
    }finally{
      clearTimeout(busy);
      if(version===movie.version){
        stage.classList.remove("pending");movie.waiting=false;planNext();
      }
    }
  }
  function focusMovie(){
    movie.target=0;
    selectFrame(Math.max(0,movie.index));
  }
  function toggleMovie(){
    if(movie.index<0||total<2)return;
    if(movie.playing){
      setRunning(false);
      if(movie.waiting)selectFrame(movie.index);
    }else{
      setRunning(true);
      if(movie.index===total-1)selectFrame(0);
      else planNext();
    }
  }
  let scrubRAF=0;
  function stepMovie(delta){
    if(total<2)return;
    setRunning(false);
    selectFrame(Math.min(total-1,Math.max(0,movie.requested+delta)));
  }
  function transportControls(){
    byId("playPause").onclick=toggleMovie;
    byId("stepBack").onclick=()=>stepMovie(-1);
    byId("stepNext").onclick=()=>stepMovie(1);
    byId("scrub").oninput=e=>{
      setRunning(false);
      const t=e.target.valueAsNumber-1;
      cancelAnimationFrame(scrubRAF);
      scrubRAF=requestAnimationFrame(()=>selectFrame(t));
    };
    byId("speed").onchange=()=>{movie.target=0;planNext()};
    byId("fullscreen").onclick=async()=>{
      try{
        if(bridge)await bridge.postMessage({action:"fullscreen"});
        else if(document.fullscreenElement)await document.exitFullscreen();
        else await document.documentElement.requestFullscreen();
      }catch{notify("브라우저의 전체 화면 기능을 이용해 주세요.")}
    };
    listen(document,"visibilitychange",()=>{if(document.hidden&&movie.playing)toggleMovie()});
    listen(window,"keydown",e=>{
      if(document.querySelector("dialog[open]"))return;
      if(e.ctrlKey||e.metaKey||e.altKey||e.target.matches("input[type=number],select"))return;
      if(e.code==="KeyK"){e.preventDefault();if(!e.repeat)toggleMovie()}
      if(e.code==="Comma"||e.code==="Period"){e.preventDefault();stepMovie(e.code==="Comma"?-1:1)}
    });
  }

  byId("scrub").max=total;
  if([...byId("speed").options].some(o=>Number(o.value)===timeline.fps))
    byId("speed").value=timeline.fps;
  byId("dicNote").textContent="DIC 보유 "+dicCount+" / "+fields.length+" 시야";
  byId("zoomTip").textContent="← → 시야 이동　·　"+W+" × "+H+" 해상도";
  makeControls();
  if(source.empty){
    document.querySelector("aside h2").textContent="히스토그램";
    byId("dropArea").hidden=false;
    byId("dropArea").onclick=chooseImages;
    byId("counts").textContent="— / —";
    byId("frameNumber").textContent="—";
    byId("elapsed").textContent="--:--:--";
    byId("ready").textContent="파일 대기 중";
    byId("modeText").textContent="";
    byId("dicNote").textContent="";
    byId("dic").checked=false;
    for(const node of document.querySelectorAll("#toolbar, #transport, aside")){
      node.inert=true;
      for(const el of node.querySelectorAll("input,button,select"))el.disabled=true;
    }
  }else{
    if(source.images){
      byId("dic").checked=false;
      byId("dicToggle").parentElement.hidden=true;
      byId("elapsed").hidden=true;
      byId("reference").hidden=true;
      document.querySelector('label[for="reference"]').hidden=true;
      document.querySelector("aside h2").textContent="RGB 히스토그램";
      byId("resetVideo").hidden=true;
      byId("guide").replaceChildren(byId("guide").querySelector("summary"));
      const note=document.createElement("p");
      note.textContent="히스토그램은 현재 이미지의 8비트 RGB 표시값입니다. 원본 파일은 변경되지 않습니다. TIFF는 첫 페이지만 표시합니다.";
      byId("guide").append(note);
    }
    createGrid();actions();transportControls();
    applyFrame(0,-1,first,null);
  }
  return {
    pause(){if(movie.playing)toggleMovie()},
    dispose(){
      setRunning(false);
      ++movie.version;
      controller.abort();
      cancelAnimationFrame(raf);cancelAnimationFrame(scrubRAF);
      observers.forEach(observer=>observer.disconnect());
    }
  };
}
