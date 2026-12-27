/* AMV screenshot: the current observation, composed in the accepted workbench language.
   Capture freezes displayed records/viewport and cached 30-day observations. Rendering
   changes only typography/geometry; it never requests data or runs financial models. */
'use strict';
(() => {
 const node=id=>document.getElementById(id),clone=value=>structuredClone(value);
 const copyCanvas=source=>{const canvas=document.createElement('canvas');canvas.width=source.width;canvas.height=source.height;canvas.getContext('2d').drawImage(source,0,0);return canvas;};
 function colors(){const css=getComputedStyle(document.documentElement),get=(name,fallback)=>css.getPropertyValue(name).trim()||fallback;return {bg:get('--bg','#171d23'),panel:get('--observation-surface','#1d252d'),text:get('--text','#e0e7ef'),heading:get('--heading-text','#f2f4f6'),muted:get('--muted','#a1afbe'),line:get('--line','#303b47'),selected:get('--row-selected','#27343e'),gain:get('--up','#f27980'),loss:get('--down','#66c3a3'),warm:themeInk('#d4b477'),trend:themeInk('#96a3b0'),white:themeInk('#ffffff')};}
 function freezePlot(which){
  const p=plotInfo[which];if(!p?.keys.length)return null;
  const h=p.height-p.pad.top-p.pad.bottom,w=p.width-p.pad.left-p.pad.right,y0=p.y(0),step=p.y(1)-y0;
  if(!Number.isFinite(step)||!step)return null;
  const timeTicks=(p.timeTicks||[]).map(t=>({x:(t.x-p.pad.left)/w,label:t.label}));
  const ordinate=v=>(p.y(v)-p.pad.top)/h,price=which==='price',lastVisible=map=>[...p.keys].reverse().map(key=>map.get(key)).find(Boolean);
  return {keys:[...p.keys],timeTicks,positions:p.keys.map((_,i)=>(p.x(i)-p.pad.left)/w),intraday:EVOLUTION.kind==='intraday',dividers:[...(p.lunchDividers||[]).map(v=>({x:(v-p.pad.left)/w,day:false})),...(p.dayDividers||[]).map(v=>({x:(v-p.pad.left)/w,day:true}))],zero:ordinate(price?100:0),unit:price?'%':metricUnit(),ticks:Array.from({length:5},(_,i)=>{const ratio=i/4,v=(p.pad.top+ratio*h-y0)/step;return {ratio,label:price?priceAxisValue(v):axisValue(v*metricScale())};}),series:p.series.map((s,i)=>({id:s.id,name:s.shortName||s.label,color:themeInk(s.color),width:s.lineWidth||1.6,showMA:price&&hasMA(s),indexColor:price&&s.id==='one'&&hasMA(s),skipAbsent:EVOLUTION.kind==='intraday'&&(S.majorIndices.length>0||s.id==='intraday-mean'),points:p.keys.map(key=>{const r=p.maps[i].get(key);return r?{value:r.value,y:ordinate(r.value),ma:r.ma,maY:Number.isFinite(r.ma)?ordinate(r.ma):null,gap:!!r.gapBefore,provisional:!!r.provisional}:null;}),lastLabel:price?'':metricValue(lastVisible(p.maps[i])?.value)}))};
 }
 function capture(){
  if(!window.APP_READY||!BOARD_DATA||chartLoading||drag||panCommitPending||snapshotSyncBusy||snapshotReadSuspended||Object.values(paneStates).some(v=>v!=='ready'))throw Error('请等待当前图表和排名更新完成后再截图。');
  const list=rankLists.get('b-all');if(!list?.rows.length)throw Error('当前板块排名尚未就绪，请稍后重试。');
  const stock=S.focus?.startsWith('s:')&&S.stockOpen,detail=stock?STOCK_DATA?.detail:null;
  if(stock&&(detail?.key!==S.focus||!rowInsights.has(S.focus)||node('detail-content').getAttribute('aria-busy')==='true'))throw Error('请等待当前个股详情加载完成后再截图。');
  const frozen={dark:OneChartTheme.mode==='dark',colors:colors(),start:S.start,end:S.end,view:INTRADAY_VIEW?(WINDOW_DAYS>1?WINDOW_DAYS+'日分时':'分时'):(S.timePreset==='year'?'今年':S.timePreset==='one-year'?'一年':S.timePreset+'日'),tax:S.tax,chosenBoard:S.board,taxLabel:TAX[S.tax],metric:S.metric,metricLabel:MET[S.metric],direction:{positive:'正向',negative:'负向',both:'正负对比'}[S.evolutionDirection],asof:displayAsOf||S.end,demo:document.body.dataset.amvShareDemo==='true',notice:node('substitution-note')?.hidden?'':node('substitution-note')?.textContent.trim(),stock:null};
  frozen.charts=['price','contribution'].map(which=>({image:copyCanvas(paintCaches[which]?.canvas||node(which+'-chart')),plot:freezePlot(which),title:which==='price'?'活跃指数':MET[S.metric]+'演变',note:which==='price'?node('market-summary').textContent.trim():TAX[S.tax]+' · '+frozen.direction,legends:which==='price'?charts.price.filter(s=>s.id!=='intraday-mean'||S.intradayMean).map(s=>({name:s.shortName||s.label,color:themeInk(s.color)})):[]}));
  const walker=document.createTreeWalker(node('market-summary'),NodeFilter.SHOW_TEXT);frozen.charts[0].noteParts=[];while(walker.nextNode()){const n=walker.currentNode;if(n.textContent)frozen.charts[0].noteParts.push({text:n.textContent,color:getComputedStyle(n.parentElement).color});}const main=charts.price.find(s=>s.id==='one');if(main&&hasMA(main)&&main.records.some(r=>r.ma!=null))frozen.charts[0].legends.push({name:'趋势线',color:themeInk('#ffffff')});
  const boardMap=new Map(BOARD_DATA.rows.map(r=>['b:'+r[0],r]));
  const observation=data=>data?clone({points:data.amv_points||[],ma:data.amv_ma10||[],calendar:data.amv_calendar||[],breaks:data.amv_breaks||[],temporary:data.amv_temporary_dates||[],provisional:data.provisional_date}):null;
  const pack=(key,row)=>{const e=ENT.get(key),data=rowInsights.get(key);return {key,name:e?.name||key,code:e?.code||'',rank:row?.[8],net:row?.[1],netLabel:Number.isFinite(row?.[1])?fmt(row[1]*10)+'‰':'—',priceLabel:data?(data.price_pending_close?'待盘后数据':Number.isFinite(data.price_pct)?fmt(data.price_pct)+'%':'—'):'—',price:data?.price_pct,amvLabel:Number.isFinite(data?.amv_pct)?fmt(data.amv_pct)+'%'+(data.amv_temporary?'*':''):S.metric==='active_pct'&&Number.isFinite(row?.[7])?fmt(row[7])+'%':'—',amv:data?.amv_pct??(S.metric==='active_pct'?row?.[7]:null),trend:observation(data)};};
  const priorities=[S.board,...overlays.map(o=>o.key)].filter(k=>k?.startsWith('b:')&&boardMap.has(k)),rows=list.rows,candidates=S.evolutionDirection==='negative'?[...rows].reverse():rows,keys=[...new Set([...priorities,...candidates.map(r=>'b:'+r[0])])].slice(0,10);
  frozen.boards=keys.map(k=>pack(k,boardMap.get(k)));frozen.rankingLabel=priorities.length?'当前关注板块':S.evolutionDirection==='negative'?'负向贡献板块':'贡献板块';
  if(!stock&&S.metric==='net'&&S.evolutionDirection==='both'){
   const pick=positive=>{const eligible=row=>Number.isFinite(row?.[1])&&(positive?row[1]>0:row[1]<0),ordered=positive?rows:[...rows].reverse(),chosen=[...new Set([...priorities.filter(k=>eligible(boardMap.get(k))),...ordered.filter(eligible).map(r=>'b:'+r[0])])].slice(0,5);return chosen.map(k=>pack(k,boardMap.get(k)));};
   frozen.boardGroups={positive:pick(true),negative:pick(false)};frozen.boards=[...frozen.boardGroups.positive,...frozen.boardGroups.negative];frozen.readParams={...baseParams(),...liveQuery(),snapshot_only:'1'};frozen.readScope=currentInsightScope();
  }
  frozen.singleDirection=!stock&&['positive','negative'].includes(S.evolutionDirection);
  if(frozen.singleDirection){
   const positive=S.evolutionDirection==='positive',column=S.metric==='active_pct'?7:1,eligible=row=>Number.isFinite(row?.[column])&&(positive?row[column]>0:row[column]<0),chosen=[...new Set([...priorities.filter(k=>eligible(boardMap.get(k))),...candidates.filter(eligible).map(r=>'b:'+r[0])])].slice(0,10);
   frozen.boards=chosen.map(k=>pack(k,boardMap.get(k)));frozen.rankingLabel=frozen.direction+(S.metric==='active_pct'?'AMV涨跌':'贡献');frozen.readParams={...baseParams(),...liveQuery(),snapshot_only:'1'};frozen.readScope=currentInsightScope();
  }
  if(stock){
   const e=ENT.get(S.focus),data=rowInsights.get(S.focus),related=(detail.relations||[]).filter(k=>ENT.get(k)?.tax===S.tax),ordered=[...new Set([...(related.includes(S.board)?[S.board]:[]),...related])],chartNodes=[...node('detail-content').querySelectorAll('.detail-chart-panel svg')];
   frozen.stock={key:S.focus,name:e.name,code:e.code,rank:detail.rank,total:detail.total,via:detail.via,today:Number.isFinite(data.today_pct)?fmt(data.today_pct)+'%':data.today_price_pending_close?'待盘后数据':'—',todayValue:data.today_pct,todayDate:data.today_date||'',fields:[{name:'区间涨跌',text:Number.isFinite(data.price_pct)?fmt(data.price_pct)+'%':'—',value:data.price_pct},{name:'AMV涨跌',text:Number.isFinite(data.amv_pct)?fmt(data.amv_pct)+'%'+(data.amv_temporary?'*':''):'—',value:data.amv_pct},{name:'Z流通值',text:Number.isFinite(data.free_mv)?num(data.free_mv/10000)+' 亿元':'—'},{name:'Z换手',text:Number.isFinite(data.turnover_pct)?num(data.turnover_pct)+'%':'—'}],charts:chartNodes.map(svg=>new XMLSerializer().serializeToString(svg)),related:ordered.slice(0,5).map(k=>pack(k,boardMap.get(k))),relatedCount:related.length};
  }
  return frozen;
 }
 async function render(s,painter){
  if(s.boardGroups||s.singleDirection){
   const missing=s.boards.filter(r=>!r.trend?.points.length);
   if(missing.length){
    if(s.readScope!==currentInsightScope())throw Error('页面数据已更新，请关闭后重新截图。');
    const response=await api('rank-insights',{...s.readParams,keys:missing.map(r=>r.key).join(',')});
    if(s.readScope!==currentInsightScope())throw Error('页面数据已更新，请关闭后重新截图。');
    for(const row of missing){const d=response.items?.[row.key];if(!d)continue;Object.assign(row,{price:d.price_pct,priceLabel:d.price_pending_close?'待盘后数据':Number.isFinite(d.price_pct)?fmt(d.price_pct)+'%':'—',amv:d.amv_pct,amvLabel:Number.isFinite(d.amv_pct)?fmt(d.amv_pct)+'%'+(d.amv_temporary?'*':''):'—',trend:clone({points:d.amv_points||[],ma:d.amv_ma10||[],calendar:d.amv_calendar||[],breaks:d.amv_breaks||[],temporary:d.amv_temporary_dates||[],provisional:d.provisional_date})});}
   }
  }
  const W=1600,H=s.stock?1152:s.singleDirection?968:s.boardGroups?920:1080,dpr=2,canvas=document.createElement('canvas');canvas.width=W*dpr;canvas.height=H*dpr;const ctx=canvas.getContext('2d');ctx.scale(dpr,dpr);const c=s.colors,M=40,inner=W-M*2;
  const text=(v,x,y,size=17,color=c.text,max,align='left',weight=400)=>painter.text(ctx,v==null?'—':String(v),x,y,size,color,max,align,weight);
  const ink=v=>Number.isFinite(v)?v>0?c.gain:v<0?c.loss:c.text:c.muted;
  const measure=(value,size=17,weight=400)=>{ctx.font=`${weight} ${size}px -apple-system,BlinkMacSystemFont,"PingFang SC",sans-serif`;return ctx.measureText(String(value)).width;};
  const line=(x,y,w,color=c.line,alpha=1)=>{ctx.save();ctx.globalAlpha=alpha;ctx.strokeStyle=color;ctx.lineWidth=1;ctx.beginPath();ctx.moveTo(x,y);ctx.lineTo(x+w,y);ctx.stroke();ctx.restore();};
  const surface=(x,y,w,h,r=16)=>{ctx.fillStyle=c.panel;ctx.beginPath();ctx.roundRect(x,y,w,h,r);ctx.fill();};
  const svg=async(markup,x,y,w,h)=>{if(!markup)return;if(!/^<svg[^>]*\sxmlns=/.test(markup))markup=markup.replace('<svg','<svg xmlns="http://www.w3.org/2000/svg"');const image=await painter.image('data:image/svg+xml;charset=utf-8,'+encodeURIComponent(markup));ctx.drawImage(image,x,y,w,h);};
  ctx.fillStyle=c.bg;ctx.fillRect(0,0,W,H);
  text('One-AMV',M,53,29,c.heading,240,'left',550);text('市场活跃度研究',M+166,52,17,c.muted);
  const logo=await painter.image('live-assets/onechart-lockup-horizontal-'+(s.dark?'white':'black')+'.svg'),lw=142,lh=lw*logo.naturalHeight/logo.naturalWidth;ctx.drawImage(logo,W-M-lw,39-lh/2,lw,lh);
  const range=s.start===s.end?s.end:s.start+' — '+s.end;
  text(s.view+'  ·  '+range,M,88,16,c.muted,inner*.65);text(s.demo?'本地试版 · 演示数据':'数据截至 '+s.asof,W-M,87,14,c.muted,inner*.35,'right');
  const work=s.singleDirection?{x:32,y:112,w:808,h:788}:{x:32,y:112,w:1536,h:426};surface(work.x,work.y,work.w,work.h);
  const chartX=s.singleDirection?[56,56]:[56,824],chartW=s.singleDirection?760:720;
  function paintPlot(plot,x,y,w,h,contribution){
   if(!plot){text('当前选择下暂无可用曲线',x+24,y+60,17,c.muted,w-48);return;}
   const pad={left:51,right:contribution?177:16,top:10,bottom:38},pw=w-pad.left-pad.right,ph=h-pad.top-pad.bottom,px=i=>x+pad.left+plot.positions[i]*pw,py=ratio=>y+pad.top+ratio*ph;
   for(const tick of plot.ticks){const yy=py(tick.ratio);if(tick.ratio>0&&tick.ratio<1)line(x+pad.left,yy,pw,c.line,.29);text(tick.label,x+pad.left-10,yy+4,14,c.muted,47,'right');}
   if(plot.zero>=0&&plot.zero<=1){ctx.save();ctx.setLineDash([3,4]);line(x+pad.left,py(plot.zero),pw,c.muted,.48);ctx.restore();}
   for(const divider of plot.dividers){if(divider.x<0||divider.x>1)continue;const xx=x+pad.left+divider.x*pw;ctx.save();ctx.strokeStyle=c.muted;ctx.globalAlpha=divider.day?.6:.3;ctx.setLineDash([4,5]);ctx.lineWidth=1;ctx.beginPath();ctx.moveTo(xx,y+pad.top);ctx.lineTo(xx,y+pad.top+ph);ctx.stroke();ctx.restore();}
   text(plot.unit,x+pad.left-10,y+h-9,14,c.muted,44,'right');
   const n=plot.keys.length,tickCount=Math.min(5,n),ticks=plot.timeTicks.length?plot.timeTicks:Array.from({length:tickCount},(_,j)=>{const i=tickCount===1?0:Math.round(j*(n-1)/(tickCount-1)),key=plot.keys[i];return {x:plot.positions[i],label:plot.intraday?key.slice(11,16):key.slice(5,10)};});let tickRight=-Infinity;
   ticks.forEach((tick,j)=>{const xx=x+pad.left+tick.x*pw,label=tick.label;ctx.save();ctx.strokeStyle=c.muted;ctx.lineWidth=1;ctx.beginPath();ctx.moveTo(xx,y+h-pad.bottom);ctx.lineTo(xx,y+h-pad.bottom+4);ctx.stroke();ctx.restore();const tw=measure(label,12),cx=Math.max(x+pad.left+tw/2,Math.min(x+w-pad.right-tw/2,xx));if(cx-tw/2>tickRight+8){text(label,cx,y+h-10,12,c.muted,130,'center');tickRight=cx+tw/2;}});
   ctx.save();ctx.beginPath();ctx.rect(x+pad.left,y+pad.top,pw,ph);ctx.clip();
   const segment=(a,b,color,width,dash=false)=>{ctx.strokeStyle=color;ctx.lineWidth=width;ctx.setLineDash(dash?[5,4]:[]);ctx.beginPath();ctx.moveTo(...a);ctx.lineTo(...b);ctx.stroke();};
   for(const series of plot.series){
    let previous=null;for(let i=0;i<n;i++){const r=series.points[i];if(!r){if(!series.skipAbsent)previous=null;continue;}const point=[px(i),py(r.y)];if(r.gap)previous=null;
     if(previous){const a=previous.r,A=previous.point,dash=a.provisional||r.provisional,width=Math.max(1.7,series.width+.25);
      if(series.indexColor&&Number.isFinite(a.ma)&&Number.isFinite(r.ma)){const da=a.value-a.ma,db=r.value-r.ma;if(da*db<0){const t=da/(da-db),p=[A[0]+t*(point[0]-A[0]),A[1]+t*(point[1]-A[1])];segment(A,p,da>0?c.gain:c.warm,width,dash);segment(p,point,db>0?c.gain:c.warm,width,dash);}else segment(A,point,da>0||db>0?c.gain:c.warm,width,dash);}
      else segment(A,point,series.color,width,dash);
     }previous={r,point};
    }
    const valid=series.points.flatMap((r,i)=>r?[i]:[]);valid.forEach((i,j)=>{const r=series.points[i],before=series.points[series.skipAbsent?valid[j-1]:i-1],after=series.points[series.skipAbsent?valid[j+1]:i+1];if((!before||r.gap)&&(!after||after.gap)){ctx.fillStyle=series.indexColor&&Number.isFinite(r.ma)?r.value>r.ma?c.gain:c.warm:series.color;ctx.beginPath();ctx.arc(px(i),py(r.y),2.6,0,Math.PI*2);ctx.fill();}});
    if(series.showMA){let prior=null;series.points.forEach((r,i)=>{if(!r||r.maY==null){prior=null;return;}if(r.gap)prior=null;const p=[px(i),py(r.maY)];if(prior)segment(prior,p,series.id==='one'?c.white:series.color,series.id==='one'?.9:1.2,series.id!=='one');prior=p;});}
   }
   ctx.restore();ctx.setLineDash([]);
   if(contribution){
    const labels=plot.series.map(series=>{let i=series.points.length-1;while(i>=0&&!series.points[i])i--;return i<0?null:{series,i,target:py(series.points[i].y),value:series.points[i].value};}).filter(Boolean).sort((a,b)=>a.target-b.target),gap=Math.min(23,(ph-12)/Math.max(1,labels.length-1));
    const lower=y+pad.top+8,upper=y+pad.top+ph-5;labels.forEach((l,i)=>{l.y=Math.max(lower,l.target,i?labels[i-1].y+gap:-Infinity);});for(let i=labels.length-1;i>=0;i--)labels[i].y=Math.min(labels[i].y,upper-(labels.length-1-i)*gap);for(let i=0;i<labels.length;i++)labels[i].y=Math.max(labels[i].y,lower,i?labels[i-1].y+gap:lower);
    for(const l of labels){const sx=px(l.i),labelX=x+w-pad.right+20;ctx.save();ctx.globalAlpha=.45;ctx.strokeStyle=l.series.color;ctx.lineWidth=.8;ctx.beginPath();ctx.moveTo(sx,l.target);ctx.lineTo(labelX-8,l.y);ctx.stroke();ctx.restore();text(l.series.name,labelX,l.y+5,16,l.series.color,93);text(l.series.lastLabel,x+w,l.y+5,15,ink(l.value),80,'right');}
   }
  }
  for(let i=0;i<2;i++){
   const chart=s.charts[i],x=chartX[i],offset=s.singleDirection?i*384:0;let legendWidth=0,legendRows=1;if(i===0)for(const item of chart.legends){const width=measure(item.name,14)+30;if(legendWidth+width>chartW-51){legendRows++;legendWidth=0;}legendWidth+=width;}const shrink=s.singleDirection&&i===0?Math.max(0,legendRows-2)*20:0,titleY=151+offset,plotY=172+offset,plotH=(s.singleDirection?288:309)-shrink,footY=(s.singleDirection?492+offset:513)-shrink; text(chart.title,x,titleY,22,c.heading,260,'left',550);
   if(i===0){let nx=x+112;for(const part of chart.noteParts||[]){if(nx>x+chartW-12)break;text(part.text,nx,titleY,17,part.color,x+chartW-nx);nx+=measure(part.text,17);}}
   else text(s.taxLabel+'  ·  '+s.direction,x+chartW,titleY-1,15,c.muted,340,'right');
   paintPlot(chart.plot,x,plotY,chartW,plotH,i===1);
   if(i===0){let lx=x+51,ly=footY;for(const item of chart.legends){const width=measure(item.name,14)+30;if(lx+width>x+chartW){lx=x+51;ly+=20;}line(lx,ly-5,13,item.color);text(item.name,lx+20,ly,14,c.muted,chartW-30);lx+=width;}}
   else text(s.metricLabel+'  ·  '+(s.metric==='active_pct'?'%':'‰'),x+chartW,footY,14,c.muted,360,'right');
  }
  function mini(data,x,y,w,h){
   if(!data?.points?.length){text('未载入',x+w/2,y+h/2+5,14,c.muted,w,'center');return;}
   const points=data.points.filter(p=>Number.isFinite(p[1])),ma=new Map(data.ma),keys=[...new Set([...(data.calendar||[]),...points.map(p=>p[0])])].sort(),positions=new Map(keys.map((k,i)=>[k,i])),values=[0,...points.map(p=>p[1]),...data.ma.map(p=>p[1]).filter(Number.isFinite)],lo=Math.min(...values),hi=Math.max(...values),X=day=>x+positions.get(day)*(w-6)/Math.max(1,keys.length-1)+3,Y=v=>y+h-3-(v-lo)*(h-6)/Math.max(hi-lo,1e-12),breaks=new Set(data.breaks),temporary=new Set(data.temporary);
   ctx.save();ctx.setLineDash([2,3]);line(x,Y(0),w,c.muted,.3);ctx.restore();
   const piece=(A,B,color,dash=false)=>{ctx.strokeStyle=color;ctx.lineWidth=1.55;ctx.setLineDash(dash?[3,3]:[]);ctx.beginPath();ctx.moveTo(...A);ctx.lineTo(...B);ctx.stroke();};
   for(let i=1;i<points.length;i++){const a=points[i-1],b=points[i];if(breaks.has(b[0]))continue;const A=[X(a[0]),Y(a[1])],B=[X(b[0]),Y(b[1])],da=a[1]-ma.get(a[0]),db=b[1]-ma.get(b[0]),dash=a[0]===data.provisional||b[0]===data.provisional||temporary.has(a[0])||temporary.has(b[0]);if(Number.isFinite(da)&&Number.isFinite(db)&&da*db<0){const t=da/(da-db),p=[A[0]+t*(B[0]-A[0]),A[1]+t*(B[1]-A[1])];piece(A,p,da>0?c.gain:c.warm,dash);piece(p,B,db>0?c.gain:c.warm,dash);}else piece(A,B,Number.isFinite(da)&&Number.isFinite(db)&&(da>0||db>0)?c.gain:c.warm,dash);}
   let prior=null;for(const key of keys){const v=ma.get(key);if(!Number.isFinite(v)){prior=null;continue;}const p=[X(key),Y(v)];if(prior)piece(prior,p,c.trend);prior=p;}ctx.setLineDash([]);const last=points.at(-1);if(last){ctx.fillStyle=last[1]>ma.get(last[0])?c.gain:c.warm;ctx.beginPath();ctx.arc(X(last[0]),Y(last[1]),1.7,0,Math.PI*2);ctx.fill();}
  }
  if(s.singleDirection){
   const x=880,w=680,net=x+260,price=x+362,amv=x+464,trend=x+510,trendW=170;
   text(s.rankingLabel,x,151,22,s.direction==='负向'?c.loss:c.gain,320,'left',550);text(s.taxLabel+' · '+s.boards.length+'项',x+w,150,14,c.muted,240,'right');
   text('名称',x+27,195,14,c.muted);text('指数贡献',net,195,13,c.muted,105,'right');text('区间涨跌',price,195,13,c.muted,100,'right');text('AMV涨跌',amv,195,13,c.muted,100,'right');text('近30日AMV',x+w,195,13,c.muted,trendW,'right');line(x,209,w,c.line,.65);
   s.boards.forEach((row,i)=>{const cy=247+i*62;if(row.key===s.chosenBoard){ctx.fillStyle=c.selected;ctx.fillRect(x-8,cy-26,w+16,62);}text(row.rank??'—',x,cy+4,13,c.muted,25);
    if(measure(row.name,17)>126){let first='',rest=row.name;while(rest.length&&measure(first+rest[0],17)<=126){first+=rest[0];rest=rest.slice(1);}text(first,x+27,cy-5,17,c.heading,126);text(rest,x+27,cy+17,17,c.heading,126);}else text(row.name,x+27,cy+4,17,c.heading,126);
    text(row.netLabel,net,cy+4,17,ink(row.net),106,'right');text(row.priceLabel,price,cy+4,16,ink(row.price),100,'right');text(row.amvLabel,amv,cy+4,16,ink(row.amv),100,'right');mini(row.trend,trend,cy-13,trendW,30);if(i<s.boards.length-1)line(x,cy+31,w,c.line,.22);
   });
   if(!s.boards.length)text('当前窗口没有'+s.rankingLabel+'板块',x,251,17,c.muted,w);
  }else if(s.boardGroups){
   for(const [index,group] of [s.boardGroups.positive,s.boardGroups.negative].entries()){
    const x=chartX[index],w=chartW,net=x+294,price=x+404,amv=x+510,trend=x+554,trendW=w-554;
    text(index?'负向贡献':'正向贡献',x,583,22,index?c.loss:c.gain,220,'left',550);text(s.taxLabel+' · '+group.length+'项',x+w,583,14,c.muted,240,'right');
    text('名称',x+27,620,14,c.muted);text('指数贡献',net,620,13,c.muted,105,'right');text('区间涨跌',price,620,13,c.muted,100,'right');text('AMV涨跌',amv,620,13,c.muted,100,'right');text('近30日AMV',x+w,620,13,c.muted,trendW,'right');line(x,633,w,c.line,.65);
    group.forEach((row,i)=>{const cy=662+i*38;if(row.key===s.chosenBoard){ctx.fillStyle=c.selected;ctx.fillRect(x-8,cy-20,w+16,38);}text(row.rank??'—',x,cy+4,13,c.muted,25);text(row.name,x+27,cy+4,17,c.heading,154);text(row.netLabel,net,cy+4,17,ink(row.net),106,'right');text(row.priceLabel,price,cy+4,16,ink(row.price),100,'right');text(row.amvLabel,amv,cy+4,16,ink(row.amv),100,'right');mini(row.trend,trend,cy-12,trendW,28);if(i<group.length-1)line(x,cy+19,w,c.line,.22);});
    if(!group.length)text('当前窗口没有'+(index?'负向':'正向')+'贡献板块',x,668,16,c.muted,w);
   }
  }else if(!s.stock){
   const titleY=583; text(s.rankingLabel,M,titleY,22,c.heading,360,'left',550);text(s.taxLabel+'  ·  当前'+s.boards.length+'项',W-M,titleY,15,c.muted,420,'right');
   const x=M+16,w=inner-32,cols={net:x+w*.30,price:x+w*.44,amv:x+w*.58,trend:x+w*.67},trendW=x+w-cols.trend;
   text('名称',x+35,622,15,c.muted);text('指数贡献',cols.net,622,14,c.muted,120,'right');text('区间涨跌',cols.price,622,14,c.muted,130,'right');text('AMV涨跌',cols.amv,622,14,c.muted,130,'right');text('近30日AMV',cols.trend+trendW,622,14,c.muted,trendW,'right');line(x,636,w,c.line,.7);
   s.boards.forEach((row,i)=>{const cy=660+i*37;if(row.key===s.chosenBoard){ctx.fillStyle=c.selected;ctx.fillRect(x-8,cy-19,w+16,37);}text(row.rank??'—',x,cy+5,14,c.muted,32);text(row.name,x+35,cy+5,18,c.heading,cols.net-x-195);text(row.netLabel,cols.net,cy+5,18,ink(row.net),130,'right');text(row.priceLabel,cols.price,cy+5,18,ink(row.price),140,'right');text(row.amvLabel,cols.amv,cy+5,18,ink(row.amv),140,'right');mini(row.trend,cols.trend,cy-12,trendW,26);if(i<s.boards.length-1)line(x,cy+19,w,c.line,.22);});
  }else{
   const stock=s.stock,top=565,panelY=550,panelH=522,left=M+16,leftW=804,right=920,rightW=W-M-16-right;
   surface(32,panelY,1536,panelH);text(stock.name,left,top+27,27,c.heading,470,'left',550);text(stock.code,left+measure(stock.name,27,550)+13,top+25,15,c.muted,230);
   text(stock.today,left+leftW,top+27,25,ink(stock.todayValue),200,'right',500);text('今日涨跌 · '+stock.todayDate,left+leftW,top+52,13,c.muted,250,'right');
   text(stock.rank==null?'未参与全A排名':'全A '+stock.rank+' / '+stock.total,left,top+57,14,c.muted,430);
   stock.fields.forEach((f,i)=>{const x=left+(i%2)*(leftW/2+8),y=top+99+Math.floor(i/2)*42;text(f.name,x,y,16,c.muted,100);text(f.text,x+leftW/2-24,y,20,f.value==null?c.text:ink(f.value),260,'right',500);});line(left,top+161,leftW,c.line,.65);
   const detailW=(leftW-24)/2;for(let i=0;i<2;i++){const x=left+i*(detailW+24);text(i?'AMV':'价格',x,top+197,19,c.heading,150,'left',500);text(i?'近30交易日':'近30交易日 · 前复权',x+detailW,top+196,13,c.muted,250,'right');if(stock.charts[i])await svg(stock.charts[i],x,top+219,detailW,188);}
   text({sw2:'所属行业简况',dcConcept:'相关概念简况',dcStyle:'相关风格简况'}[s.tax],right,top+27,22,c.heading,rightW,'left',550);text(s.taxLabel+'  ·  '+stock.relatedCount+'项关联'+(stock.relatedCount>5?'，摘录5项':''),right,top+56,14,c.muted,rightW);
   stock.related.forEach((row,i)=>{const yy=top+100+i*73;text(row.name,right,yy,19,c.heading,rightW*.56,'left',500);text(row.netLabel,right+rightW,yy,18,ink(row.net),140,'right');text('区间 '+row.priceLabel,right,yy+29,15,ink(row.price),155);text('AMV '+row.amvLabel,right+155,yy+29,15,ink(row.amv),165);if(stock.related.length>1)mini(row.trend,right+rightW-198,yy+9,198,28);else text(row.rank?'同分类第'+row.rank+'名':'',right+rightW,yy+29,14,c.muted,200,'right');if(i<stock.related.length-1)line(right,yy+45,rightW,c.line,.35);});
   if(stock.related.length===1){const row=stock.related[0];line(right,top+163,rightW,c.line,.65);text('近30日AMV',right,top+196,16,c.muted,rightW);mini(row.trend,right,top+225,rightW,168);}
   if(!stock.related.length)text('当前分类下暂无已载入的关联板块',right,top+109,17,c.muted,rightW);
   if(s.tax!=='sw2')text('关联板块可重叠，不作合计。',right,top+478,13,c.muted,rightW);
  }
  const fy=H-30;line(M,fy-24,inner,c.line,.6);text(s.demo?'固定演示数据 · 非实际行情':'数据截至 '+s.asof,M,fy,13,c.muted,inner*.42);text(s.notice||'仅供学习研究，不构成任何投资建议',W-M,fy,13,c.muted,inner*.58,'right');
  return canvas;
 }
 const describe=s=>'One-AMV '+(s.stock?s.stock.name+' · '+s.taxLabel+'简况':'市场总览 · '+s.rankingLabel)+' · '+s.start+'—'+s.end+' · 近30日AMV'+(s.boardGroups?' · 正向'+s.boardGroups.positive.length+'项 / 负向'+s.boardGroups.negative.length+'项':'')+(s.demo?' · 演示数据':'');
 window.OneChartAMVShare={capture,render};
 OneChartShare.mount({capture,render,describe,filename:s=>'One-AMV-'+(s.stock?s.stock.code:'overview')+'-'+s.end+'.png'});
})();
