"use strict";
// 원본 8-bit 값의 빈도와 표시 범위를 분리한다. 합성 RGB 및 축소 이미지에서는 세지 않는다.
function createHistogram({images, state, movie, frames, fields, channels, colors, cdfs, N, enc, adjust, observe}) {
  const plots=[],formatter=new Intl.NumberFormat("ko-KR");
  let scale="log",normal=false,expanded=-1,large,cacheKey="",scope=-1,cycle=0;
  let current=[],models=[];
  const pretty=n=>formatter.format(n);
  const sourceName=()=>images?"현재 이미지":scope<0?fields.length+"개 시야 합산":"시야 "+enc(scope+1);
  const compact=n=>n>=1e6?+(n/1e6).toPrecision(2)+"M":n>=1e3?+(n/1e3).toPrecision(2)+"k":String(n);
  const log=n=>Math.log10(1+n);
  function fieldCDF(i,c){
    const count=new Float64Array(256);
    const values=frames[i].raw;
    if(!values||values.length<3*N)throw Error("원본 채널이 없습니다.");
    for(let j=c*N,end=j+N;j<end;j++)count[values[j]]++;
    for(let x=1;x<256;x++)count[x]+=count[x-1];
    return count;
  }
  function describe(cdf){
    const n=cdf[255],bins=new Float64Array(256),expected=new Float64Array(256);
    let sum=0,sq=0,mode=0;
    for(let x=0;x<256;x++){
      const count=cdf[x]-(x===0?0:cdf[x-1]);
      bins[x]=count;sum+=x*count;sq+=x*x*count;
      if(count>bins[mode])mode=x;
    }
    const mean=sum/n,sd=Math.sqrt(Math.max(0,sq/n-mean*mean));
    // 정규분포의 1 강도 단위당 기대 빈도를 막대와 같은 축에 표시한다.
    if(sd>0)for(let x=0;x<256;x++){
      const z=(x-mean)/sd;
      expected[x]=n*Math.exp(-0.5*z*z)/(sd*Math.sqrt(2*Math.PI));
    }
    return {n,bins,expected,mean,sd,mode};
  }
  function currentCounts(){
    const focus=movie.focus;
    const t=Math.max(0,movie.index);
    const key=t+"_"+focus;
    if(cacheKey!==key){
      current=focus<0?cdfs:channels.map((_,c)=>fieldCDF(focus,c));
      models=current.map(describe);
      cacheKey=key;scope=focus;cycle=t;
      byId("histSource").textContent=sourceName();
    }
    return current;
  }
  function niceStep(v){
    const p=10**Math.floor(Math.log10(Math.max(1,v)));
    return ([1,2,2.5,5,10].find(n=>n*p>=v)||10)*p;
  }
  function layout(plot){
    const {canvas,big}=plot;
    const w=canvas.clientWidth,h=canvas.clientHeight;
    const left=big?53:32,right=big?19:12,top=big?19:9,bottom=h-(big?28:16);
    const span=w-left-right;
    return {w,h,left,right,top,bottom,span,dx:span/256,X:x=>left+(x+.5)*span/256};
  }
  function setHint(plot){
    const {hover,i,tip,big}=plot;
    if(hover==null||!models[i]){tip.hidden=true;return}
    const {bins,n}=models[i];
    const count=bins[hover];
    const label="밝기 "+hover+" · "+pretty(count)+" px · "+(count*100/n).toFixed(big?4:2)+"%";
    if(big)byId("histReadout").textContent=label;
    const {X,w}=layout(plot);
    tip.textContent=label;tip.hidden=false;
    tip.style.top="1px";
    tip.style.left=Math.max(0,Math.min(w-tip.offsetWidth,X(hover)>w/2?X(hover)-tip.offsetWidth-8:X(hover)+8))+"px";
  }
  function paint(plot){
    const {i,canvas,big}=plot,stats=models[i];
    if(!stats)return;
    const {w,h,left,right,top,bottom,span,dx,X}=layout(plot);
    if(span<30||bottom<top)return;
    const dpr=Math.min(3,Math.max(2,devicePixelRatio||1));
    if(canvas.width!==Math.round(w*dpr)||canvas.height!==Math.round(h*dpr)){
      canvas.width=Math.round(w*dpr);canvas.height=Math.round(h*dpr);
    }
    const ctx=canvas.getContext("2d");
    ctx.setTransform(dpr,0,0,dpr,0,0);
    ctx.clearRect(0,0,w,h);
    const {bins,expected,mean,sd,mode}=stats,[lo,hi]=state.ranges[i];
    const max=Math.max(1,bins[mode],normal?Math.max(...expected):0);
    const isLog=scale==="log";
    const step=niceStep(max/(big?5:2));
    const ceiling=isLog?Math.ceil(log(max)):Math.ceil(max/step)*step;
    const Y=n=>bottom-(bottom-top)*(isLog?log(n):n)/ceiling;
    const ticks=[];
    if(isLog){
      const incr=big?1:3;
      for(let k=0;k<ceiling;k+=incr)ticks.push(k?10**k:0);
    }else for(let y=0;y<=ceiling+.01;y+=step)ticks.push(y);
    const ink=colors[i];
    ctx.font=(big?"12":"10")+'px -apple-system, BlinkMacSystemFont, sans-serif';
    ctx.lineWidth=1;
    function line(x1,y1,x2,y2,color){
      ctx.beginPath();ctx.strokeStyle=color;ctx.moveTo(x1,y1);ctx.lineTo(x2,y2);ctx.stroke();
    }
    ctx.fillStyle=ink+"0d";ctx.fillRect(X(lo),top,X(hi)-X(lo),bottom-top);
    ctx.fillStyle="#9cabbd";ctx.textAlign="right";ctx.textBaseline="middle";
    let lastY=Infinity;
    for(const tick of ticks){
      const y=Y(tick);
      if(lastY-y<(big?14:10))continue;
      lastY=y;
      line(left,y,w-right,y,tick?"#243341":"#506071");
      ctx.fillText(compact(tick),left-4,y);
    }
    ctx.textAlign="center";ctx.textBaseline="top";
    for(const tick of (big?[0,32,64,96,128,160,192,224,255]:[0,64,128,192,255])){
      line(X(tick),top,X(tick),bottom,"#243340");
      ctx.fillText(String(tick),X(tick),bottom+(big?7:4));
    }
    // 256개 구간을 모두 유지한다. 가장 높은 빈도를 넘는 신호를 임의로 잘라내지 않는다.
    const fill=ctx.createLinearGradient(0,top,0,bottom);
    fill.addColorStop(0,ink+"e6");fill.addColorStop(1,ink+"47");ctx.fillStyle=fill;
    for(let x=0;x<256;x++){
      if(!bins[x])continue;
      const xx=Math.round((left+dx*x)*dpr)/dpr,yy=Y(bins[x]);
      const next=Math.round((left+dx*(x+1))*dpr)/dpr;
      ctx.fillRect(xx,yy,Math.max(.5,next-xx-(big ? 0.4 : 0)),bottom-yy);
    }
    ctx.strokeStyle=ink;ctx.lineWidth=big?1.3:.9;ctx.beginPath();
    for(let x=0;x<256;x++){
      if(bins[x]===0)continue;
      const y=Y(bins[x]);
      ctx.moveTo(X(x)-dx/2,y);ctx.lineTo(X(x)+dx/2,y);
      if(x&&bins[x-1]){ctx.moveTo(X(x)-dx/2,Y(bins[x-1]));ctx.lineTo(X(x)-dx/2,y)}
    }
    ctx.stroke();
    if(normal&&sd>0){
      ctx.beginPath();ctx.setLineDash([5,3]);ctx.lineWidth=big?2:1.5;ctx.strokeStyle="#ffffff";
      for(let x=0;x<256;x++){
        if(x===0)ctx.moveTo(X(x),Y(expected[x]));
        else ctx.lineTo(X(x),Y(expected[x]));
      }
      ctx.stroke();ctx.setLineDash([]);
    }
    if(plot.hover!=null)line(X(plot.hover),top,X(plot.hover),bottom,"#edf3fa80");
    // 하한은 검정 손잡이, 상한은 흰색 손잡이로 구별한다.
    for(const [k,pos] of [lo,hi].entries()){
      const x=X(pos),r=big?6:4;
      ctx.lineWidth=big?1.7:1.25;
      line(x,top-1,x,bottom,"#f6f9fc");
      ctx.fillStyle=k?"#fff":"#12161e";
      ctx.beginPath();ctx.moveTo(x-r,top-5);ctx.lineTo(x+r,top-5);
      ctx.lineTo(x+r,top);ctx.lineTo(x,top+r);ctx.lineTo(x-r,top);
      ctx.closePath();ctx.fill();ctx.strokeStyle="#f4f7ff";ctx.stroke();
    }
    canvas.setAttribute("aria-label",channels[i]+" 밝기 히스토그램, "+sourceName()+", 하한 "+lo+
      ", 상한 "+hi+", 평균 "+mean.toFixed(1)+", 표준편차 "+sd.toFixed(1));
    setHint(plot);
  }
  function details(){
    if(expanded<0)return;
    const s=models[expanded],pair=state.ranges[expanded];
    byId("histTitle").textContent=channels[expanded]+" · "+sourceName()+" · T"+String(cycle+1).padStart(4,"0");
    byId("histTitle").style.color=colors[expanded];
    byId("histStats").textContent="하한 "+pair[0]+"　 상한 "+pair[1]+"　 평균 "+s.mean.toFixed(2)+
      "　 표준편차 "+s.sd.toFixed(2)+"　 최빈값 "+s.mode+"　 총 "+pretty(s.n)+" px";
    if(large.hover==null)byId("histReadout").textContent="그래프에 포인터를 올리면 밝기별 픽셀 수가 표시됩니다.";
    paint(large);
  }
  function draw(){
    if(!current.length)return;
    for(const p of plots)paint(p);
    details();
  }
  function createPlot(parent,i,big=false){
    const box=document.createElement("div");box.className="histBox";
    const canvas=document.createElement("canvas");canvas.setAttribute("role","img");
    const tip=document.createElement("span");tip.className="histTip";tip.hidden=true;
    box.append(canvas,tip);parent.appendChild(box);
    const plot={canvas,tip,big,i,hover:null,drag:null};
    function getX(e){
      const {left,span}=layout(plot);
      return Math.max(0,Math.min(255,Math.floor((e.clientX-canvas.getBoundingClientRect().left-left)*256/span)));
    }
    function move(e){
      const value=getX(e),idx=plot.i;
      plot.hover=value;
      if(plot.drag!==null&&state.enabled[idx]){
        adjust(idx,plot.drag,value);
      }else{
        canvas.style.cursor=!state.enabled[idx]?"default":state.ranges[idx].some(q=>Math.abs(q-value)<7)?"ew-resize":"crosshair";
        paint(plot);
      }
    }
    canvas.onpointerdown=e=>{
      if(e.button!==0||!state.enabled[plot.i])return;
      const pos=getX(e),[a,b]=state.ranges[plot.i];
      plot.drag=Math.abs(pos-a)<=Math.abs(pos-b)?0:1;
      canvas.setPointerCapture(e.pointerId);move(e);
    };
    canvas.onpointermove=move;
    canvas.onpointerup=canvas.onpointercancel=canvas.onlostpointercapture=()=>{plot.drag=null};
    canvas.onpointerleave=()=>{
      if(plot.drag!==null)return;
      plot.hover=null;
      if(big)details();else paint(plot);
    };
    observe(canvas,()=>paint(plot));
    return plot;
  }
  function mount(box,i){
    const more=document.createElement("button");
    more.type="button";more.className="enlargeHist";more.id="histOpen"+i;
    more.textContent="⤢";more.title=channels[i]+" 히스토그램 확대";more.setAttribute("aria-label",more.title);
    box.firstElementChild.append(more);
    const graph=createPlot(box,i);graph.canvas.id="hist"+i;plots.push(graph);
    more.onclick=()=>{
      expanded=i;large.i=i;large.hover=null;
      byId("histDialog").showModal();details();
    };
  }
  function connect(){
    large=createPlot(byId("histLarge"),0,true);
    byId("closeHist").onclick=()=>byId("histDialog").close();
    byId("histDialog").onclose=()=>{expanded=-1;large.hover=null;large.drag=null};
    for(const id of ["histScale","dialogScale"])byId(id).onchange=e=>{
      scale=e.target.value;byId("histScale").value=byId("dialogScale").value=scale;draw();
    };
    for(const id of ["gaussian","dialogNormal"])byId(id).onchange=e=>{
      normal=e.target.checked;byId("gaussian").checked=byId("dialogNormal").checked=normal;draw();
    };
  }
  return {mount,connect,currentCounts,draw};
}
