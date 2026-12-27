/* Date UI only: commits through the existing input/change contract. */
(()=>{'use strict';
 let dates=[],allowed=new Set(),panel,input,trigger,year,month;
 const fields=[],$=id=>document.getElementById(id),iso=d=>d.toISOString().slice(0,10),stamp=(y,m,d=1)=>new Date(Date.UTC(y,m-1,d));
 const arrow=right=>`<svg viewBox="0 0 20 20" aria-hidden="true"><path d="${right?'m7 5 5 5-5 5':'m12 5-5 5 5 5'}"/></svg>`;
 function close(focus=false){if(panel?.matches(':popover-open'))panel.hidePopover();trigger?.setAttribute('aria-expanded','false');if(focus)trigger?.focus({preventScroll:true});}
 function position(){if(!panel?.matches(':popover-open')||!input)return;const r=input.closest('.date-field').getBoundingClientRect(),p=panel.getBoundingClientRect(),pad=10;panel.style.left=Math.max(pad,Math.min(r.left,innerWidth-p.width-pad))+'px';const below=r.bottom+6,above=r.top-p.height-6;panel.style.top=Math.max(pad,Math.min(below+p.height<=innerHeight-pad?below:above>=pad?above:below,innerHeight-p.height-pad))+'px';}
 function draw(focusDay){
  $('calendar-year').value=year;$('calendar-month').value=month;
  const first=stamp(year,month),days=stamp(year,month+1,0).getUTCDate(),offset=(first.getUTCDay()+6)%7;
  const key=year+'-'+String(month).padStart(2,'0'),available=dates.filter(d=>d.startsWith(key)),active=focusDay||available.find(d=>d===input.value)||available[0];
  $('calendar-days').innerHTML=Array.from({length:offset},()=>'<span aria-hidden="true"></span>').join('')+Array.from({length:days},(_,i)=>{const day=key+'-'+String(i+1).padStart(2,'0'),ok=allowed.has(day),selected=day===input.value;return `<button type="button" data-day="${day}" aria-label="${day}${selected?'，当前观察日':''}" aria-pressed="${selected}" ${ok?'':'disabled'} tabindex="${ok&&day===active?'0':'-1'}">${i+1}</button>`;}).join('');
  const previous=iso(stamp(year,month,0)),next=iso(stamp(year,month+1));$('calendar-prev').disabled=previous<dates[0];$('calendar-next').disabled=next>dates.at(-1);
  position();if(focusDay)panel.querySelector(`[data-day="${focusDay}"]`)?.focus({preventScroll:true});
 }
 function show(el,button){if(!dates.length)return;if(trigger===button&&panel.matches(':popover-open'))return close(true);close();input=el;trigger=button;const date=allowed.has(el.value)?el.value:dates.at(-1);year=Number(date.slice(0,4));month=Number(date.slice(5,7));draw();panel.showPopover();button.setAttribute('aria-expanded','true');position();panel.querySelector('[data-day][tabindex="0"]')?.focus({preventScroll:true});}
 function shift(n){const d=stamp(year,month+n);year=d.getUTCFullYear();month=d.getUTCMonth()+1;draw();}
 function mount(){
  panel=document.createElement('section');panel.id='history-calendar';panel.className='history-calendar';panel.setAttribute('popover','auto');panel.setAttribute('role','dialog');panel.setAttribute('aria-label','选择观察日');
  panel.innerHTML=`<div class="calendar-heading"><button id="calendar-prev" type="button" aria-label="上一月">${arrow(false)}</button><div class="calendar-location"><label for="calendar-year" class="sr-only">年份</label><input id="calendar-year" type="number" inputmode="numeric" step="1"><span>年</span><label for="calendar-month" class="sr-only">月份</label><input id="calendar-month" type="number" inputmode="numeric" min="1" max="12" step="1"><span>月</span></div><button id="calendar-next" type="button" aria-label="下一月">${arrow(true)}</button></div><div class="calendar-weekdays" aria-hidden="true"><span>一</span><span>二</span><span>三</span><span>四</span><span>五</span><span>六</span><span>日</span></div><div id="calendar-days" class="calendar-days" role="group" aria-label="已有数据的交易日"></div><p class="calendar-note">仅可选择已有数据的交易日</p>`;
  document.body.append(panel);
  for(const el of document.querySelectorAll('.range-dates input[type=date]')){const wrap=document.createElement('span');wrap.className='date-field';el.before(wrap);wrap.append(el);const button=document.createElement('button');button.type='button';button.className='history-date-open';button.disabled=true;button.setAttribute('aria-label',(el.id.startsWith('market')?'全市场':'所选行业')+'观察日日历');button.setAttribute('aria-haspopup','dialog');button.setAttribute('aria-controls',panel.id);button.setAttribute('aria-expanded','false');button.innerHTML='<svg viewBox="0 0 20 20" aria-hidden="true"><rect x="3" y="4" width="14" height="13" rx="2"/><path d="M6 2v4m8-4v4M3 8h14m-10 3h2m2 0h2m-6 3h2"/></svg>';wrap.append(button);const latest=wrap.closest('.range-dates').querySelector('[data-latest]');if(latest)wrap.append(latest);button.onclick=()=>show(el,button);el.addEventListener('keydown',e=>{if(e.key==='F4'||e.altKey&&e.key==='ArrowDown'){e.preventDefault();show(el,button);}});fields.push({input:el,button});}
  $('calendar-prev').onclick=()=>shift(-1);$('calendar-next').onclick=()=>shift(1);
  const locate=()=>{let y=Number($('calendar-year').value),m=Number($('calendar-month').value);if(!Number.isInteger(y)||!Number.isInteger(m)){draw();return;}let key=String(y)+'-'+String(Math.max(1,Math.min(12,m))).padStart(2,'0');key=key<dates[0].slice(0,7)?dates[0].slice(0,7):key>dates.at(-1).slice(0,7)?dates.at(-1).slice(0,7):key;year=Number(key.slice(0,4));month=Number(key.slice(5,7));draw();};
  for(const id of ['calendar-year','calendar-month']){$(id).onchange=locate;$(id).onkeydown=e=>{if(e.key==='Enter'){e.preventDefault();locate();panel.querySelector('[data-day][tabindex="0"]')?.focus();}};}
  panel.addEventListener('click',e=>{const day=e.target.closest('[data-day]');if(!day||day.disabled)return;input.value=day.dataset.day;input.dispatchEvent(new Event('change',{bubbles:true}));close(true);});
  panel.addEventListener('keydown',e=>{if(e.key==='Escape'){e.preventDefault();e.stopPropagation();close(true);return;}const b=e.target.closest('[data-day]');if(!b)return;const delta={ArrowLeft:-1,ArrowRight:1,ArrowUp:-7,ArrowDown:7}[e.key];if(!delta)return;e.preventDefault();const target=iso(new Date(Date.parse(b.dataset.day+'T00:00:00Z')+delta*86400000)),next=delta>0?dates.find(d=>d>=target)||dates.at(-1):dates.filter(d=>d<=target).at(-1)||dates[0];year=Number(next.slice(0,4));month=Number(next.slice(5,7));draw(next);});
  panel.addEventListener('beforetoggle',e=>{if(e.newState==='closed')trigger?.setAttribute('aria-expanded','false');});
  window.addEventListener('resize',position);window.addEventListener('scroll',e=>{if(panel.matches(':popover-open')&&!panel.contains(e.target))close();},true);
 }
 function setDates(calendar){dates=calendar.slice();allowed=new Set(dates);for(const field of fields)field.button.disabled=!dates.length;if(dates.length){$('calendar-year').min=dates[0].slice(0,4);$('calendar-year').max=dates.at(-1).slice(0,4);}}
 window.HistoryCalendar={mount,setDates};
})();

;
/* Small date/raw-price drawing store. No indicator or financial model formulas. */
(function(root){
 'use strict';
 const copy=x=>JSON.parse(JSON.stringify(x));
 const singlePoint=new Set(['price','vertical','horizontalRay','keyCandle']);
 const twoPoints=new Set(['segment','line','ray','rectangle','arrow','fib','measure','regression','position','pattern']);
 const retracements=[0,.236,.382,.5,.618,.786,1];
 function pointCount(kind){return singlePoint.has(kind)?1:twoPoints.has(kind)?2:0;}
 function validate(items){
  if(!Array.isArray(items)||items.length>200)throw Error('绘图数量或格式不正确');
  const ids=new Set();
  for(const o of items){
   if(!o||typeof o.id!=='string'||ids.has(o.id)||!pointCount(o.kind)||!Array.isArray(o.points)||(analysis[o.kind]?!analysis[o.kind].valid(o):o.points.length!==pointCount(o.kind)))throw Error('绘图对象无效');
   ids.add(o.id);
   for(const p of o.points)if(!p||!/^\d{4}-\d{2}-\d{2}$/.test(p.date)||!Number.isFinite(p.rawPrice)||p.rawPrice<=0)throw Error('绘图锚点无效');
  }
  return items;
 }
 class Store{
  constructor(storage,entity,basis,notify=()=>{},{backupAvailable=true}={}){
   this.storage=storage;this.entity=entity;this.basis=basis;this.notify=notify;this.backupAvailable=backupAvailable;this.key='candidate.drawings.v1:'+basis+':'+entity;this.items=[];this.history=[];this.blocked=false;this.expected=null;
   try{this.expected=storage?.getItem(this.key)??null;if(this.expected){const p=JSON.parse(this.expected);if(p.version!==1||p.entity!==entity||p.basis!==basis)throw Error();this.items=validate(p.objects);}}
   catch(e){this.blocked=true;notify('绘图存档无法读取，已停止写入，不覆盖旧记录。');}
  }
  packet(items=this.items){return {version:1,entity:this.entity,basis:this.basis,objects:copy(items)};}
  commit(items){
   if(this.blocked){this.notify(this.backupAvailable?'绘图保存已暂停，请先导出备份，再刷新查看存档。':'绘图保存已暂停，请刷新查看存档。');return false;}
   validate(items);const previous=copy(this.items);this.items=copy(items);this.history.push(previous);if(this.history.length>50)this.history.shift();
   if(!this.storage){this.notify('浏览器未允许保存，绘图仅在本页内存'+(this.backupAvailable?'；请导出备份。':'。'));return true;}
   try{
    if(this.storage.getItem(this.key)!==this.expected){this.blocked=true;this.notify('另一窗口已更新绘图，停止覆盖'+(this.backupAvailable?'；当前绘图可导出备份。':'。'));return true;}
    const text=JSON.stringify(this.packet());if(this.expected!==null)this.storage.setItem(this.key+':backup',this.expected);
    this.storage.setItem(this.key,text);this.expected=text;
   }catch(e){this.blocked=true;this.notify('绘图保存失败，旧存档保留'+(this.backupAvailable?'；当前绘图可导出备份。':'。'));}
   return true;
  }
  add(kind,points,options){const o={id:root.crypto?.randomUUID?.()||Date.now().toString(36)+Math.random().toString(36).slice(2),kind,points:copy(points),...(options?{options}:{})};return this.commit([...this.items,o])?o.id:null;}
  replace(object){return this.commit(this.items.map(o=>o.id===object.id?copy(object):o));}
  remove(id){return this.items.some(o=>o.id===id)?this.commit(this.items.filter(o=>o.id!==id)):false;}
  undo(){if(!this.history.length||this.blocked)return false;const old=this.history.pop();const h=this.history.slice();const ok=this.commit(old);this.history=h;return ok;}
  exported(){return this.blocked&&!this.items.length&&this.expected?this.expected:JSON.stringify(this.packet(),null,2);}
 }
 function clipRay(a,b,r,extendBoth=false){
  let lo=extendBoth?-Infinity:0,hi=Infinity;const dx=b.x-a.x,dy=b.y-a.y;if(Math.hypot(dx,dy)<1e-8)return null;
  for(const [p,d,min,max] of [[a.x,dx,r.left,r.right],[a.y,dy,r.top,r.bottom]]){
   if(Math.abs(d)<1e-9){if(p<min||p>max)return null;continue;}
   let x=(min-p)/d,y=(max-p)/d;if(x>y)[x,y]=[y,x];lo=Math.max(lo,x);hi=Math.min(hi,y);if(hi<lo)return null;
  }
  return [{x:a.x+dx*lo,y:a.y+dy*lo},{x:a.x+dx*hi,y:a.y+dy*hi}];
 }
 // Hit testing and painting use the same projected edges. Fib interpolation
 // is in the displayed price domain, even when the Y axis is logarithmic.
 function edges(kind,[a,b],plot){
  if(kind==='price')return [[{x:plot.left,y:a.y},{x:plot.right,y:a.y}]];
  if(kind==='horizontalRay')return a.x>plot.right?[]:[[a,{x:plot.right,y:a.y}]];
  if(kind==='vertical')return [[{x:a.x,y:plot.top},{x:a.x,y:plot.bottom}]];
  if(kind==='ray'||kind==='line'){
   const pair=clipRay(a,b,plot,kind==='line');
   return pair?[pair]:[];
  }
  if(kind==='rectangle'){
   const c={x:b.x,y:a.y},d={x:a.x,y:b.y};
   return [[a,c],[c,b],[b,d],[d,a]];
  }
  if(kind==='fib'){
   const levels=retracements.map(ratio=>{
    const price=a.price+(b.price-a.price)*ratio,y=plot.y(price);
    return [{x:a.x,y,price,ratio},{x:b.x,y}];
   });
   return [[a,b],...levels];
  }
  return [[a,b]];
 }
 function fibLabels(edges,plot){
  const gap=19,low=plot.top+16,high=plot.bottom-4;
  const visible=edges.slice(1).map(([level])=>level).filter(level=>level.y>=plot.top&&level.y<=plot.bottom);
  if(!visible.length||high<low)return [];
  // Keep the endpoint and midpoint levels first in a short chart. On a
  // compressed range limit label drift by using only a little extra space.
  const heights=visible.map(level=>level.y);
  const top=Math.min(...heights),bottom=Math.max(...heights);
  const room=Math.min(high-low,bottom-top+38);
  const priority=[0,1,.5,.618,.382,.236,.786];
  const ordered=visible.sort((a,b)=>priority.indexOf(a.ratio)-priority.indexOf(b.ratio));
  const selected=ordered.slice(0,1+Math.floor(room/gap)).sort((a,b)=>a.y-b.y);
  const span=(selected.length-1)*gap;
  const last=Math.min(high,Math.max(low+span,bottom+4,(top+bottom+span)/2+4));
  let next=low;
  return selected.map((level,index)=>{
   const latest=last-(selected.length-index-1)*gap;
   const baseline=Math.min(latest,Math.max(next,level.y+4));
   next=baseline+gap;
   return {...level,baseline};
  });
 }
 function distance(p,a,b){const dx=b.x-a.x,dy=b.y-a.y,t=Math.max(0,Math.min(1,((p.x-a.x)*dx+(p.y-a.y)*dy)/(dx*dx+dy*dy||1)));return Math.hypot(p.x-a.x-t*dx,p.y-a.y-t*dy);}
 function regressionTool(){
  const sources={close:[4],open:[1],high:[2],low:[3],hl2:[2,3],hlc3:[2,3,4],ohlc4:[1,2,3,4],hlcc4:[2,3,4,4]};
  const defaults={source:'close',upper:2,lower:2,extend:false,fill:true};
  const fits=new WeakMap();
  // Fit log prices against trading-day positions. Missing quotes keep their x slot.
  function fit(bars,start,end,source){
   const columns=sources[source],samples=[];
   let sumX=0,sumY=0;
   for(let i=start;i<=end;i++){
    const row=bars[i];
    if(!columns.every(k=>Number.isFinite(row[k])))continue;
    const price=columns.reduce((sum,k)=>sum+row[k],0)/columns.length;
    if(!(price>0&&Number.isFinite(price)))return null;
    const x=i-start,y=Math.log10(price);
    sumX+=x;sumY+=y;samples.push({x,y});
   }
   const n=samples.length;
   if(n<2)return null;
   const mx=sumX/n,my=sumY/n;
   let xx=0,xy=0;
   for(const {x,y} of samples){xx+=(x-mx)**2;xy+=(x-mx)*(y-my);}
   const slope=xy/xx,intercept=my-slope*mx;
   const sigma=Math.sqrt(samples.reduce((s,p)=>s+(p.y-intercept-slope*p.x)**2,0)/n);
   return {slope,intercept,sigma};
  }
  function valid({points,options:p}){
   return Array.isArray(points)&&points.length===2&&points.every(a=>a&&Number.isFinite(a.rawPrice)&&a.rawPrice>0)
    &&points[0].date!==points[1].date&&typeof p?.source==='string'&&Object.hasOwn(sources,p.source)
    &&[p.upper,p.lower].every(v=>Number.isFinite(v)&&v>=0&&v<=10)
    &&typeof p.extend==='boolean'&&typeof p.fill==='boolean';
  }
  function model(o,w){
   const [a,b]=o.points.map(p=>w.dateIndex.get(p.date)),source=o.options.source;
   if(a===undefined||b===undefined||a===b)return null;
   const start=Math.min(a,b),end=Math.max(a,b),prior=fits.get(o);
   if(prior&&prior.bars===w.bars&&prior.start===start&&prior.end===end&&prior.source===source)return prior;
   const result=fit(w.bars,start,end,source);
   if(!result)return null;
   const value={...result,start,end,source,bars:w.bars};
   fits.set(o,value);
   return value;
  }
  function checked(o,w){
   if(o.points[0]?.date===o.points[1]?.date)throw Error('回归趋势需要两个不同的交易日。');
   if(!valid(o))throw Error('请核对回归价格及上下偏差（0–10）。');
   if(!model(o,w))throw Error('回归趋势需要至少两根有效的正价格日线。');
   return o;
  }
  function create(points,w){return checked({points:points.slice(),options:{...defaults}},w);}
  function edit(o,index,point,w){
   if(index!==0&&index!==1)throw Error('请选择回归区间的起点或终点。');
   return checked({...o,points:o.points.map((p,i)=>i===index?point:p)},w);
  }
  function fields({options:p}){
   return [
    {key:'source',label:'价格',value:p.source,choices:[['close','收盘'],['open','开盘'],['high','最高'],['low','最低'],['hl2','HL2'],['hlc3','HLC3'],['ohlc4','OHLC4'],['hlcc4','HLCC4']]},
    {key:'upper',label:'上偏差 (σ)',value:p.upper,min:0,max:10,step:.1},
    {key:'lower',label:'下偏差 (σ)',value:p.lower,min:0,max:10,step:.1},
    {key:'extend',label:'向右延长',value:p.extend},
    {key:'fill',label:'区域填色',value:p.fill}
   ];
  }
  function apply(o,values,w){return checked({...o,options:{...o.options,...values}},w);}
  function geometry(o,w){
   const fitResult=model(o,w);
   if(!fitResult)return null;
   const {plot,colors}=w,{start,end,slope,intercept,sigma}=fitResult,p=o.options;
   if(start>=plot.end||(!p.extend&&end<plot.start))return null;
   // Price and time are both affine in chart coordinates after the log transform.
   const at=(i,d)=>({x:plot.x(i),y:plot.y(10**(intercept+slope*(i-start)+d*sigma))});
   const edges=[],areas=[],base=[at(start,0),at(end,0)];
   if(!Number.isFinite(base[0].y+base[1].y))return null;
   const handles=o.points[0].date<o.points[1].date?base:base.slice().reverse();
   const extend=p.extend&&base[1].x<plot.right;
   function channel([a,b],color){
    edges.push([a,b,color]);
    if(!extend)return b;
    const tip={x:plot.right,y:b.y+(plot.right-b.x)*(b.y-a.y)/(b.x-a.x)};
    edges.push([b,tip,color,true]);
    return tip;
   }
   const center=channel(base,colors.accent);
   for(const [d,color] of [[p.upper,colors.gold],[-p.lower,colors.cyan]]){
    if(!d||sigma<1e-14)continue;
    const a=at(start,d),b=at(end,d);
    if(!Number.isFinite(a.y+b.y))continue;
    const tip=channel([a,b],color);
    if(p.fill)areas.push({points:[base[0],center,tip,a],color,alpha:.07});
   }
   return {handles,edges,areas};
  }
  return {create,valid,geometry,edit,fields,apply};
 }

 function keyCandleTool(){
  const positive=v=>Number.isFinite(v)&&v>0;
  function create([point],w){
   const i=w.dateIndex.get(point?.date),bar=w.bars[i],prev=w.bars[i-1];
   if(!prev||!bar||![bar,prev].every(row=>row.slice(1,5).every(positive)))throw Error('关键 K 需要当日与前一日的完整日线。');
   const prices=[bar[4],bar[1],bar[2],bar[3],prev[3],prev[4],prev[2]];
   const points=prices.map((v,k)=>w.anchor(k<4?i:i-1,v));
   if(points.some(p=>!p))throw Error('关键 K 缺少复权依据。');
   const resistance=bar[4]<bar[1]&&bar[4]<prev[4];
   return {points,options:{resistance,close:true,current:true,previous:true}};
  }
  function valid({points,options:p}){
   return Array.isArray(points)&&points.length===7&&points.every(a=>positive(a?.rawPrice))
    &&points[4].date<points[0].date&&points.every((a,k)=>a.date===points[k<4?0:4].date)
    &&!!p&&[p.resistance,p.close,p.current,p.previous].every(v=>typeof v==='boolean');
  }
  function edit(o,index,point,w){
   if(index!==0)throw Error('请选择关键 K 的标记点。');
   const next=create([point],w);
   return {...o,points:next.points,options:{...o.options,resistance:next.options.resistance}};
  }
  function fields({options:p}){
   return [
    {key:'close',label:p.resistance?'收盘下沿':'收盘上沿',value:p.close},
    {key:'current',label:p.resistance?'当日最高':'当日最低',value:p.current},
    {key:'previous',label:p.resistance?'前高':'前低',value:p.previous}
   ];
  }
  function apply(o,values){
   const next={...o,options:{...o.options,...values,resistance:o.options.resistance}};
   if(!valid(next))throw Error('请核对关键 K 的参考线设置。');
   return next;
  }
  function geometry(o,w){
   const points=o.points.map(point=>w.project(point));
   if(points.some(v=>!positive(v?.price)||!Number.isFinite(v.y)))return null;
   const {plot,bars,colors}=w,p=o.options,r=p.resistance;
   const [close,,high,low,prevLow,,prevHigh]=points,i=close.index;
   if(i>=plot.end)return null;
   const current=r?high:low,previous=r?prevHigh:prevLow;
   const outer=(r?current.price>=previous.price:current.price<=previous.price)?current:previous;
   const color=r?colors.purple:colors.gold,edges=[],labels=[];
   const x=close.x,dy=r?-1:1;
   const y=current.y+dy*3;
   for(const dx of [-4,4])edges.push([{x:x+dx,y:y+dy*5},{x,y},color]);
   const levels=[];
   for(const [on,pt,name] of [[p.close,close,r?'压力':'支撑'],[p.current,current,r?'最高':'最低'],[p.previous,previous,r?'前高':'前低']]){
    if(!on||levels.some(l=>Math.abs(l.price-pt.price)<1e-10))continue;
    // A missing close pauses the line. A strict break ends it at the breaking candle.
    let end=i;
    const eps=Math.max(1e-10,Number.EPSILON*pt.price*8);
    for(let j=i;j<bars.length;j++){
     const price=bars[j][4];
     if(!positive(price))break;
     end=j;
     if(r?price>pt.price+eps:price<pt.price-eps)break;
    }
    if(end<plot.start)continue;
    const right=plot.x(end);
    edges.push([{x,y:pt.y},{x:right,y:pt.y},color,pt!==close&&pt!==outer]);
    if(pt.y>=plot.top&&pt.y<=plot.bottom)levels.push({price:pt.price,right,name,y:pt.y});
   }
   levels.sort((a,b)=>a.y-b.y);
   let baseline=plot.top+15;
   for(const [k,level] of levels.entries()){
    const y=Math.min(plot.bottom-4-(levels.length-k-1)*19,Math.max(baseline,level.y-4));
    labels.push({x:Math.min(level.right+5,plot.right-92),y,text:level.name+' '+level.price.toFixed(2),color});
    baseline=y+19;
   }
   return {handles:[close],edges,labels};
  }
  return {create,valid,geometry,edit,fields,apply};
 }

 // Capture normalized log geometry, not a pointer into mutable chart data.
 // Both the shape and its gaps survive a subsequent change of date range.
 function patternTool(){
  function create(points,w){
   const indices=points.map(p=>w.dateIndex.get(p.date)),start=Math.min(...indices),end=Math.max(...indices);
   if(end-start>=500)throw Error('一次最多选取 500 根日 K。');
   const rows=w.bars.slice(start,end+1).map(row=>{
    const values=row.slice(1,5);
    if(values.some(v=>!Number.isFinite(v)||v<=0))return null;
    const [o,h,l,c]=values;
    if(h<Math.max(o,c)||l>Math.min(o,c))throw Error('所选日 K 高低价异常。');
    return values.map(Math.log10);
   });
   const prices=rows.flatMap(row=>row||[]);
   if(!prices.length)throw Error('所选区间缺少完整日 K。');
   let low=Math.min(...prices),high=Math.max(...prices);
   if(low===high){low-=.002;high+=.002;}
   const shape=rows.map(row=>row&&row.map(v=>(v-low)/(high-low)));
   const frame=[w.anchor(start,10**high),w.anchor(end,10**low)];
   if(frame.some(p=>!p))throw Error('选区缺少复权依据。');
   return {points:frame,options:{shape,style:'candles',palette:'mono',flipX:false,flipY:false,opacity:80}};
  }
  function valid({points,options:p}){
   return points.length===2&&points[0].date<=points[1].date&&Array.isArray(p?.shape)&&p.shape.length<=500&&
    p.shape.some(Boolean)&&p.shape.every(row=>row===null||Array.isArray(row)&&row.length===4&&
     row.every(v=>Number.isFinite(v)&&v>=0&&v<=1)&&row[1]>=Math.max(row[0],row[3])&&row[2]<=Math.min(row[0],row[3]))&&
    ['candles','line'].includes(p.style)&&['mono','original'].includes(p.palette)&&
    [p.flipX,p.flipY].every(v=>typeof v==='boolean')&&Number.isFinite(p.opacity)&&p.opacity>=5&&p.opacity<=100;
  }
  function fields({options:p}){
   return [
    {key:'style',label:'副本形态',value:p.style,choices:[['candles','K 线'],['line','收盘折线']]},
    {key:'palette',label:'配色',value:p.palette,choices:[['mono','单色'],['original','原色']]},
    {key:'opacity',label:'不透明度（%）',value:p.opacity,min:5,max:100,step:1},
    {key:'flipX',label:'水平翻转',value:p.flipX},{key:'flipY',label:'垂直翻转',value:p.flipY}
   ];
  }
  function apply(o,values){
   const next={...o,options:{...o.options,...values}};
   if(!valid(next))throw Error('请核对形态设置。');
   return next;
  }
  function edit(o,handle,point,w){
   const [a,b]=o.points.map(w.project),p=w.project(point);
   const left=handle===0||handle===3,top=handle<2;
   const from=left?p.index:a.index,to=left?b.index:p.index;
   const high=top?p.price:a.price,low=top?b.price:p.price;
   if(from>to||low>=high)throw Error('请保留形态的宽度和高度，翻转可在设置中调整。');
   return {...o,points:[w.anchor(from,high),w.anchor(to,low)]};
  }
  function geometry(o,w){
   const [a,b]=o.points.map(w.project),{plot,colors}=w,p=o.options;
   if(!a||!b||a.index>=plot.end||b.index<plot.start)return null;
   const handles=[a,{x:b.x,y:a.y},b,{x:a.x,y:b.y}];
   const left=a.x-plot.step/2,right=b.x+plot.step/2;
   const top=a.y,bottom=b.y,step=(right-left)/p.shape.length;
   const edges=[],candles=[];
   let last=null;
   p.shape.forEach((row,i)=>{
    if(!row){last=null;return;}
    const x=p.flipX?right-(i+.5)*step:left+(i+.5)*step;
    const [open,high,low,close]=row.map(v=>bottom+(top-bottom)*(p.flipY?1-v:v));
    const color=p.palette==='mono'?colors.cyan:row[3]>=row[0]?colors.chartUp:colors.chartDown;
    if(p.style==='line'){
     const pt={x,y:close};
     if(last)edges.push([last,pt,color]);
     else edges.push([{x:x-1,y:close},{x:x+1,y:close},color]);
     last=pt;
    }else{
     edges.push([{x,y:high},{x,y:low},color]);
     candles.push({x,open,close,color,width:Math.max(.6,step*.7)});
    }
   });
   return {handles,edges,candles,frame:{left,right,top,bottom},opacity:p.opacity/100};
  }
  return {create,valid,geometry,edit,fields,apply};
 }

 function positionTool(){
  const prices=['entry','stop','target'],names=['入场价','止损价','目标价'];
  const positive=value=>Number.isFinite(value)&&value>0;
  const straddles=(entry,stop,target)=>[entry,stop,target].every(positive)&&
   ((stop<entry&&entry<target)||(target<entry&&entry<stop));
  function settingsError(options){
   const {account,riskPercent,lotSize}=options||{};
   if(account!==null&&(!positive(account)||account>1e15))return '请填写正数规划资金或留空。';
   if(!positive(riskPercent)||riskPercent>100)return '风险上限须大于 0 且不超过 100%。';
   if(!Number.isInteger(lotSize)||lotSize<1||lotSize>1e9)return '交易单位须为 1 至 10 亿之间的整数。';
   return null;
  }
  // The three price levels always share the entry day's adjustment basis.
  // The fourth point determines only the time span.
  function valid(o){
   const p=o?.points;
   return Array.isArray(p)&&p.length===4&&p.every(a=>a&&positive(a.rawPrice))&&
    p[0].date===p[1].date&&p[0].date===p[2].date&&p[0].date!==p[3].date&&
    straddles(p[0].rawPrice,p[1].rawPrice,p[2].rawPrice)&&!settingsError(o.options);
  }
  function checked(o){
   const message=settingsError(o.options);
   if(message)throw Error(message);
   if(o.points.some(p=>!p||!positive(p.rawPrice)))throw Error('所选价位或复权依据无效。');
   if(o.points[0].date===o.points[3].date)throw Error('请选择两个不同的交易日。');
   if(!valid(o))throw Error('止损和目标须在入场价两侧。');
   return o;
  }
  function create([start,end],w){
   const a=w.project(start),target=w.project(end)?.price;
   if(!positive(a?.price)||!positive(target))throw Error('请选择有效的入场价和目标价。');
   const stop=a.price-(target-a.price)/2;
   if(!straddles(a.price,stop,target))throw Error('请调整目标价，使止损价为正且与入场价不同。');
   return checked({points:[start,w.anchor(a.index,stop),w.anchor(a.index,target),end],
    options:{account:null,riskPercent:1,lotSize:100}});
  }
  function levels(o,w){
   const p=o.points.slice(0,3).map(point=>w.project(point));
   return p.every(v=>positive(v?.price))?p:null;
  }
  function edit(o,index,point,w){
   const p=o.points.slice(),next=w.project(point);
   if(!positive(next?.price))throw Error('所选价位无效。');
   if(!Number.isInteger(index)||index<0||index>3)throw Error('无效的开仓把手。');
   if(index===3){
    // A right-to-left plan retains its original direction. The right handle
    // then moves the entry date, so re-anchor all three displayed prices.
    if(p[0].date<p[3].date)p[3]=point;
    else{
     const previous=levels(o,w);
     if(!previous)throw Error('无法读取原价位。');
     for(let i=0;i<3;i++)p[i]=w.anchor(next.index,previous[i].price);
    }
   }else p[index]=w.anchor(w.dateIndex.get(p[0].date),next.price);
   return checked({...o,points:p});
  }
  const inputPrice=price=>Number(price.toPrecision(10));
  function fields(o,w){
   const p=levels(o,w);
   if(!p)throw Error('无法读取原价位。');
   const {account,riskPercent,lotSize}=o.options;
   return [
    ...prices.map((key,i)=>({key,label:names[i],value:inputPrice(p[i].price),min:0,step:'any'})),
    {key:'account',label:'规划资金（元）',value:account,min:0,max:1e15,step:'any'},
    {key:'riskPercent',label:'风险上限（%）',value:riskPercent,min:0,max:100,step:'any'},
    {key:'lotSize',label:'交易单位（股）',value:lotSize,min:1,max:1e9,step:1}
   ];
  }
  function apply(o,values,w){
   const p=levels(o,w),points=o.points.slice(),options={...o.options};
   if(!p)throw Error('无法读取原价位。');
   // Equal form prices stay equal even when the original dragged point
   // has additional precision beyond the input's displayed digits.
   const proposed=prices.map((key,i)=>values[key]===undefined?inputPrice(p[i].price):values[key]);
   if(!straddles(...proposed))throw Error('止损和目标须在入场价两侧。');
   prices.forEach((key,i)=>{
    const price=values[key];
    // Do not round-trip untouched anchors through formatted form fields.
    if(price===undefined||price===inputPrice(p[i].price))return;
    if(!positive(price))throw Error(names[i]+'须为正数。');
    points[i]=w.anchor(p[0].index,price);
   });
   for(const key of ['account','riskPercent','lotSize'])if(values[key]!==undefined)options[key]=values[key];
   return checked({...o,points,options});
  }
  function geometry(o,w){
   const p=levels(o,w),end=w.dateIndex.get(o.points[3].date),{plot,colors}=w;
   if(!p||end===undefined)return null;
   const [a,b,c]=p,first=Math.min(a.index,end),last=Math.max(a.index,end);
   if(last<plot.start||first>=plot.end||!straddles(a.price,b.price,c.price))return null;
   if(Math.max(b.y,c.y)<plot.top||Math.min(b.y,c.y)>plot.bottom)return null;
   const left=plot.x(first),right=plot.x(last),direction=c.price>a.price?1:-1;
   const risk=Math.abs(a.price-b.price),reward=Math.abs(c.price-a.price);
   const {account,riskPercent,lotSize}=o.options;
   const quantity=account===null?null:Math.floor(Math.min(account*riskPercent/100/risk,account/a.price)/lotSize)*lotSize;
   const handles=p.map(v=>({x:left,y:v.y})),edges=handles.map((v,i)=>[v,{x:right,y:v.y},[colors.accent,colors.chartDown,colors.chartUp][i]]);
   handles.push(edges[0][1]);
   const areas=[1,2].map(i=>({points:[...edges[0].slice(0,2),edges[i][1],edges[i][0]],color:edges[i][2],alpha:.12}));
   const labels=[],x=Math.max(left,plot.left)+5;
   const signed=v=>(v>0?'+':'')+v.toFixed(2);
   const size=quantity===null?'':quantity===0?' · 预算不足 0股':' · '+quantity+'股';
   const caption=(direction>0?'开多 ':'开空 ')+a.price.toFixed(2)+' · 盈亏比 '+(reward/risk).toFixed(2)+size;
   labels.push({x:right+7,y:a.y+4,text:caption,color:colors.text});
   for(const [v,name,delta,color] of [[b,'止损',-risk,colors.down],[c,'目标',reward,colors.up]]){
    const amount=quantity>0?' · '+signed(delta*quantity)+'元':'';
    labels.push({x,y:v.y<a.y?v.y-7:v.y+16,text:name+' '+v.price.toFixed(2)+'  '+signed(delta/a.price*100)+'%'+amount,color});
   }
   // Only a known close within a forward plan can support an interval estimate.
   if(quantity>0)for(let i=end;i>=a.index;i--){
    const close=w.bars[i]?.[4];
    if(!positive(close))continue;
    const gain=(close-a.price)*direction*quantity;
    labels.push({x:right+7,y:a.y+23,text:'区间截止收益 '+signed(gain)+'元',color:gain>0?colors.up:gain<0?colors.down:colors.muted});
    break;
   }
   // Preserve separation when the right caption has to move inside the plan.
   labels.sort((a,b)=>a.y-b.y);
   let next=plot.top+16;
   for(const [i,row] of labels.entries()){
    row.y=Math.min(plot.bottom-4-(labels.length-1-i)*19,Math.max(row.y,next));
    next=row.y+19;
   }
   return {handles,edges,areas,labels};
  }
  return {create,valid,geometry,edit,fields,apply};
 }

 const analysis={regression:regressionTool(),pattern:patternTool(),keyCandle:keyCandleTool(),position:positionTool()};
 function setupMoreTools(){
  const document=root.document,button=document?.getElementById('drawing-more-toggle');
  if(!button)return ()=>{};
  const menu=document.getElementById('drawing-more-menu'),group=button.parentElement;
  const icon=button.querySelector('svg');
  const choices=Array.from(menu.querySelectorAll('[data-draw-tool]'));
  // The same buttons sit inline on wide charts and in a popup on narrow ones.
  const isOpen=()=>button.getAttribute('aria-expanded')==='true';
  const show=open=>button.setAttribute('aria-expanded',String(open));
  button.addEventListener('click',()=>show(!isOpen()));
  menu.addEventListener('click',event=>{
   if(!isOpen()||!event.target.closest('[data-draw-tool]'))return;
   show(false);
   button.focus({preventScroll:true});
  });
  document.addEventListener('pointerdown',event=>{
   if(isOpen()&&!group.contains(event.target))show(false);
  },true);
  group.addEventListener('focusout',event=>{
   if(isOpen()&&!group.contains(event.relatedTarget))show(false);
  });
  group.addEventListener('keydown',event=>{
   if(!button.offsetWidth)return;
   if(event.key==='Escape'&&isOpen()){
    event.stopPropagation();
    show(false);
    button.focus({preventScroll:true});
   }else if(event.key==='ArrowDown'||event.key==='ArrowUp'){
    event.preventDefault();
    show(true);
    const step=event.key==='ArrowDown'?1:-1;
    const index=choices.indexOf(document.activeElement);
    const start=index===-1&&step===-1?0:index;
    choices[(start+choices.length+step)%choices.length].focus({preventScroll:true});
   }
  });
  let lastTool;
  return tool=>{
   if(tool===lastTool)return;
   lastTool=tool;
   const choice=choices.find(item=>item.dataset.drawTool===tool);
   button.classList.toggle('active',!!choice);
   button.replaceChildren(choice?choice.querySelector('svg').cloneNode(true):icon);
   button.title=choice?.title||'更多画线';
   button.setAttribute('aria-label',choice?'更多画线 · '+choice.textContent.trim():'更多画线');
  };
 }
 const api={Store,analysis,clipRay,distance,validate,pointCount,edges,fibLabels,syncTools:setupMoreTools()};
 root.CandidateDrawings=api;if(typeof module!=='undefined')module.exports=api;
})(typeof window!=='undefined'?window:globalThis);

;
/* Daily chart. Published series are immutable; optional overlays use daily bars. */
(()=>{'use strict';
 const $=id=>document.getElementById(id),valid=v=>typeof v==='number'&&Number.isFinite(v),f=(v,n=1)=>valid(v)?v.toFixed(n):'—',sign=(v,n=1)=>valid(v)?(v>0?'+':'')+f(v,n):'—';
 const paint=hex=>window.IndustryTheme?.paint(hex)||hex;
 const legacyColors={MA5:'#d5dee8',MA10:'#d3b57c',MA20:'#b798d1',EMA12:'#6bb6b2',EMA50:'#b798d1',BBI:'#b798d1',AMV:'#ed797f',AMV_LINE10:'#d3b57c',AMV_LINE20:'#8ab6df',DIF:'#d3b57c',DEA:'#8ab6df',J:'#b798d1',RSI3:'#74b9bb'};
 const colors=new Proxy(legacyColors,{get:(source,key)=>window.IndustryTheme?.series(key)||source[key]});
 const mainKeys={
  ma:['MA5','MA10','MA20'], bbi:['BBI'], ema:['EMA12','EMA50'],
  boll:['BOLL_MID','BOLL_UP','BOLL_DOWN'], dual:['DUAL_WHITE','DUAL_YELLOW'], vwma:['VWMA20'], none:[]
 };
 const subSpecs={
  amv:{title:'1AMV · 亿',keys:['AMV','AMV_LINE10','AMV_LINE20'],columns:['AMV_CHANGE']},
  kdjrsi:{title:'JRS3',keys:['J','RSI3'],refs:[15]},
  macd:{title:'MACD · 12/26/9',keys:['DIF','DEA'],columns:['MACD']},
  vol:{title:'成交量',keys:['VOL_MA5','VOL_MA10'],columns:['volume']},
  momentum:{title:'动能',keys:['MOM_SCORE'],columns:['MOM_X','MOM_BASE'],refs:[30,50,60],
   labels:['MOM_BASE','MOM_X','MOM_SCORE'],referenceColors:['muted','gold','chartUp']},
  kdj:{title:'KDJ · 9/3/3',keys:['K','D','J'],refs:[20,80]},
  rsi:{title:'RSI',keys:['RSI6','RSI12','RSI24'],refs:[20,80]}
 };
 const lineLabels={
  AMV:'总值',AMV_LINE10:'均线10',AMV_LINE20:'均线20',BOLL_MID:'中轨',BOLL_UP:'上轨',BOLL_DOWN:'下轨',
  DUAL_WHITE:'白线',DUAL_YELLOW:'黄线',VOL_MA5:'MA5',VOL_MA10:'MA10',
  AMV_CHANGE:'涨跌',EMA_CHANGE:'涨跌幅',volume:'量',MACD:'柱',
  MOM_BASE:'基础',MOM_X:'X动能',MOM_SCORE:'分数'
 };
 const extraColors={
  BOLL_MID:'J',BOLL_UP:'DIF',BOLL_DOWN:'AMV_LINE20',DUAL_WHITE:'average',DUAL_YELLOW:'DIF',VWMA20:'AMV_LINE20',
  VOL_MA5:'MA5',VOL_MA10:'MA10',K:'DIF',D:'DEA',RSI6:'DIF',RSI12:'DEA',RSI24:'J',volume:'muted',
  MOM_BASE:'momentum',MOM_X:'chartUp',MOM_SCORE:'accent'
 };
 function seriesColor(key,text=false){
  const role=extraColors[key]||key;
  return (text&&window.IndustryTheme?.seriesText(role))||colors[role]||paint('#d8e1eb');
 }
 function mountDailyControls(){
  const stack=$('chart-stack');
  for(const n of [3,4]){
   const panel=$('sub-panel-1').cloneNode(true);
   panel.hidden=true;
   panel.id='sub-panel-'+n;
   panel.setAttribute('aria-label','副图 '+n);
   for(const child of panel.querySelectorAll('[id]'))child.id=child.id.replace(/1$/,String(n));
   panel.querySelector('canvas').setAttribute('aria-label','副图 '+n+' 指标曲线');
   stack.append(panel);
  }
  const dock=document.querySelector('.dock-row');
  const divider=dock.querySelector('.dock-divider');
  const add=(type,id,name,title)=>{
   const button=document.createElement('button');
   button.type='button';
   button.setAttribute('data-'+type+'-ind',id);
   button.textContent=name;
   button.title=title;
   dock.insertBefore(button,type==='main'?divider:null);
  };
  dock.querySelector('[data-main-ind=ema]').title='EMA 12/50 · 点击涨跌幅可查看两线各自较上一交易日的变化';
  add('main','boll','BOLL','布林带 · 20 日均线与上下两倍标准差');
  add('main','dual','双线','白线与黄线，可单击图例分别显示或隐藏');
  add('main','vwma','VWMA','20 日成交量加权均价 · 用于已确认成交量单位的品种');
  add('sub','momentum','动能','OneView 动能 · 基础动能、X 动能与综合分数');
  add('sub','vol','VOL','成交量与 5 日、10 日均量');
  add('sub','kdj','KDJ','K、D、J · 9/3/3');
  add('sub','rsi','RSI','相对强弱 · 6/12/24');
  const mainGroup=document.createElement('div'),subGroup=document.createElement('div');
  mainGroup.className=subGroup.className='indicator-group';
  while(dock.firstChild!==divider)mainGroup.append(dock.firstChild);
  subGroup.append(...dock.childNodes);
  dock.append(mainGroup,subGroup);
  const ranges=document.createElement('div');
  ranges.className='daily-ranges';
  ranges.setAttribute('role','group');
  ranges.setAttribute('aria-label','日线显示范围');
  const select=document.createElement('select');
  select.id='daily-span';
  select.setAttribute('aria-label','日线显示范围');
  select.add(new Option('自定义',''));
  select.options[0].disabled=select.options[0].hidden=true;
  for(const length of [30,60,120,250]){
   const name=length+'日';
   const button=document.createElement('button');
   button.type='button';
   button.dataset.dailySpan=length;
   button.textContent=name;
   button.title='显示最近 '+length+' 根日线';
   ranges.append(button);
   select.add(new Option(name,length));
  }
  const group=document.createElement('div');
  group.className='daily-controls';
  group.append(ranges,select);
  const tools=document.createElement('div');
  tools.className='chart-actions';
  tools.append($('drawing-tools'),document.querySelector('.search-wrap'));
  document.querySelector('.chart-toolbar').append(group,tools);
 }
 function canvas(id){const el=$(id),w=el.parentElement.clientWidth,h=el.parentElement.clientHeight,d=window.devicePixelRatio||1;if(el.width!==Math.round(w*d))el.width=Math.round(w*d);if(el.height!==Math.round(h*d))el.height=Math.round(h*d);const c=el.getContext('2d');c.setTransform(d,0,0,d,0,0);c.clearRect(0,0,w,h);c.font='11px system-ui, sans-serif';return {el,c,w,h};}
 function line(c,a,b,color,width=1){c.strokeStyle=color;c.lineWidth=width;c.beginPath();c.moveTo(a.x,a.y);c.lineTo(b.x,b.y);c.stroke();}
 function range(values,zero=false){const a=values.filter(valid);if(!a.length)return null;let min=Math.min(...a),max=Math.max(...a);if(zero){min=Math.min(0,min);max=Math.max(0,max);}const pad=(max-min)*.1||Math.max(Math.abs(max)*.01,.1);return {min:min-pad,max:max+pad};}
 function boundLog(r){const span=Math.max(1e-10,Math.min(600,r.max-r.min)),min=Math.max(-300,Math.min(300-span,r.min));return {min,max:min+span};}
 function priceRange(values){const a=values.filter(v=>valid(v)&&v>0).map(Math.log10);if(!a.length)return null;const min=Math.min(...a),max=Math.max(...a),pad=(max-min)*.025||Math.log10(1.005);return boundLog({min:min-pad,max:max+pad});}
 function volText(value,unit){if(!valid(value))return '—';return unit==='手'&&value>=10000?f(value/10000)+'万手':f(value)+unit;}
 function directionColor(direction){
  const p=window.IndustryTheme?.palette();
  return !valid(direction)?paint('#a0adbc'):direction>0?(p?.chartUp||paint('#ed797f')):direction<0?(p?.chartDown||paint('#68bc9b')):paint('#eef2f6');
 }
 function candleColor(b){const delta=b[4]-b[1];return directionColor(delta===0?b[5]:delta);}
 window.DailyChart={candleColor,create({notify=()=>{},onCursor=()=>{},initialRange=null}={}){
  const s={key:null,data:null,observationDate:null,count:30,end:0,hover:null,main:'ma',subs:['amv','kdjrsi'],manualY:null,lockedDate:null,gesture:null,tool:'select',draft:null,selected:null,store:null,token:0};
  const stores=new Map(),drawingExport=null;let plot=null,displayRange=initialRange&&typeof initialRange.start==='string'&&typeof initialRange.end==='string'&&Number.isInteger(initialRange.count)&&initialRange.count>0?initialRange:null,appliedRange=null;

  function interval(){const n=Math.min(s.count,s.data?.bars.length||0),end=Math.max(n,Math.min(s.end,s.data?.bars.length||0));return {start:end-n,end,count:n};}
  function rememberRange(){
   if(!s.data?.bars.length)return;const v=interval(),current={start:s.data.bars[v.start]?.[0],end:s.data.bars[v.end-1]?.[0],count:v.count};
   // Preserve the intended dates through short-history symbols unless the user navigated.
   if(!displayRange||!appliedRange||current.start!==appliedRange.start||current.end!==appliedRange.end||current.count!==appliedRange.count)displayRange=current;
  }
  function applyRange(){
   const bars=s.data.bars,n=bars.length;s.end=n;s.count=Math.min(30,Math.max(1,n));
   if(displayRange&&n){const first=bars.findIndex(b=>b[0]>=displayRange.start),last=bars.findLastIndex(b=>b[0]<=displayRange.end);
    if(first>=0&&last>=first){s.end=last+1;s.count=last-first+1;}
    else {s.count=Math.min(displayRange.count,n);s.end=displayRange.end<bars[0][0]?s.count:n;}
   }
   const v=interval();appliedRange={start:bars[v.start]?.[0],end:bars[v.end-1]?.[0],count:v.count};
  }
  function indexAt(x){if(!plot)return null;return Math.max(plot.start,Math.min(plot.end-1,Math.round((x-plot.firstX)/plot.step)+plot.start));}
  function pointAt(x,y){const i=indexAt(x),b=s.data?.bars[i];if(!b||!plot||!valid(b[7])||b[7]<=0)return null;const price=10**(plot.max-(Math.max(plot.top,Math.min(plot.bottom,y))-plot.top)/(plot.bottom-plot.top)*(plot.max-plot.min));return price>0?{date:b[0],rawPrice:price/b[7]}:null;}
  function projected(p){
   const i=s.data?.dateIndex.get(p.date);
   if(i===undefined||!plot)return null;
   const price=p.rawPrice*s.data.bars[i][7];
   return price>0&&valid(price)?{x:plot.x(i),y:plot.y(price),price,index:i}:null;
  }
  function anchor(index,price){
   const bar=s.data.bars[index];
   if(!(bar?.[7]>0&&valid(price)&&price>0))return null;
   return {date:bar[0],rawPrice:price/bar[7]};
  }
  const analysis=window.CandidateDrawings.analysis;
  function drawingWorld(){
   return {bars:s.data.bars,dateIndex:s.data.dateIndex,plot,anchor,project:projected,colors:window.IndustryTheme.palette()};
  }
  function updateReadout(i){
   const focus=s.data.bars[i],rate=focus[5],tone=rate>0?'up':rate<0?'down':'';
   const fields=['开','高','低','收'].map((label,k)=>'<span>'+label+' '+f(focus[k+1],2)+'</span>');
   fields.push('<span class="'+tone+'">涨跌 '+(valid(rate)?sign(rate,2)+'%':'—')+'</span>');
   $('chart-readout').innerHTML=fields.join(' ');
   $('chart-readout').title=focus[0]+' '+$('chart-readout').textContent;
   const unknownVolume=s.main==='vwma'&&!['手','万股'].includes(s.data.volumeUnit);
   const outputs=[...mainKeys[s.main],'volume'];
   if(enhanced&&s.main==='ema')outputs.unshift('EMA_CHANGE');
   legend($('main-values'),s.main,outputs,i,unknownVolume?'成交量单位未确认，VWMA 暂不可用':'');
  }
  const enhanced=Boolean(window.HISTORY_VIEW);
  if(enhanced)mountDailyControls();
  else document.querySelector('.chart-toolbar').append($('drawing-tools'));
  const panelNumbers=enhanced?[1,2,3,4]:[1,2];
  const subAxes=new Map(),subLimits=new Map();
  // Scope outputs to the indicator, not the panel number. J in KDJ and JRS3
  // are independent. The same volume bars move from the overlay into VOL.
  const visibilityKey='oneview-lite-hidden-lines-v1';
  const hidden=new Set();
  if(enhanced)try{
   const saved=JSON.parse(localStorage.getItem(visibilityKey));
   if(Array.isArray(saved))for(const id of saved)if(typeof id==='string')hidden.add(id);
  }catch(_){}
  const outputId=(mode,key)=>key==='volume'?'vol:volume':mode+':'+key;
  const visible=(mode,key)=>!hidden.has(outputId(mode,key));
  function outputText(key,value,i){
   if(key==='volume'||key.startsWith('VOL_'))return volText(value,s.data.volumeUnit);
   if(key==='AMV_CHANGE')return valid(value)?sign(value,2)+'%':'—';
   if(enhanced&&(key==='EMA12'||key==='EMA50')&&visible('ema','EMA_CHANGE')){
    const prev=s.data.lines[key]?.[i-1];
    // A bounded chart can include the first day's percentage without exposing the prior bar.
    const delta=i===0?s.data.emaFirstChange?.[key]:valid(prev)&&prev>0?(value/prev-1)*100:null;
    const change=valid(value)&&valid(delta)?sign(delta,2)+'%':'—';
    return f(value,2)+' ('+change+')';
   }
   return key==='MACD'?sign(value,2):f(value,2);
  }
  function legend(node,mode,keys,i,notice=''){
   // Keep the buttons mounted while the crosshair moves or a key is held.
   const group=mode+'|'+notice;
   if(node.dataset.group!==group||!node.firstElementChild){
    node.dataset.group=group;
    node.replaceChildren();
    if(notice)node.append(document.createTextNode(notice+' '));
    for(const key of keys){
     if(notice&&key!=='volume')continue;
     const item=document.createElement(enhanced?'button':'span');
     const name=lineLabels[key]||key;
     if(enhanced){
      item.type='button';
      item.dataset.output=outputId(mode,key);
      item.setAttribute('aria-label',(key==='volume'?'成交量':name)+'显隐');
     }
     item.dataset.series=key;
     const label=document.createElement('em');
     label.textContent=name;
     if(!enhanced)label.style.fontStyle='normal';
     item.append(label,document.createTextNode(' '));
     if(!enhanced&&node.lastChild)node.append(document.createTextNode(' '));
     node.append(item);
    }
   }
   for(const item of node.children){
    const key=item.dataset.series;
    const on=visible(mode,key);
    if(enhanced&&item.getAttribute('aria-pressed')!==String(on)){
     const label=key==='EMA_CHANGE'?' EMA12 和 EMA50 各自较上一交易日的涨跌幅':
      key==='volume'?'成交量柱':item.firstChild.textContent;
     item.setAttribute('aria-pressed',String(on));
     item.title=(on?'隐藏':'显示')+label+'（不改变计算）';
    }
    if(key==='EMA_CHANGE')continue;
    const value=key==='volume'?s.data.bars[i][6]:s.data.lines[key]?.[i];
    const text=' '+outputText(key,value,i);
    if(item.lastChild.data!==text)item.lastChild.data=text;
    const color=key==='AMV_CHANGE'||key==='MACD'
     ?paint(value>0?'#ed797f':value<0?'#68bc9b':'#a0adbc'):seriesColor(key,true);
    if(item.dataset.color!==color){item.style.color=color;item.dataset.color=color;}
   }
  }
  if(enhanced)$('chart-stack').addEventListener('click',event=>{
   const toggle=event.target.closest('button[data-output]');
   if(!toggle)return;
   event.stopPropagation();
   const id=toggle.dataset.output;
   if(!hidden.delete(id))hidden.add(id);
   // The AMV axis switches between percentages and amounts.
   subLimits.delete(id.split(':')[0]);
   try{localStorage.setItem(visibilityKey,JSON.stringify([...hidden]));}catch(_){}
   render();
  });
  const toolbarButtons=[...document.querySelectorAll('[data-main-ind],[data-sub-ind],[data-draw-tool]')];
  const toolNames={regression:'回归趋势',pattern:'K线形态',keyCandle:'关键K标注',position:'开仓计算'};
  const settings=document.createElement('button');
  if(enhanced){
   settings.type='button';settings.id='drawing-settings';settings.hidden=true;
   settings.setAttribute('aria-haspopup','dialog');
   settings.addEventListener('click',openDrawingSettings);
   document.querySelector('.chart-info').append(settings);
  }
  const spanButtons=[...document.querySelectorAll('[data-daily-span]')];
  let dockStamp='',wheelGesture=null,measurement=null;
  function dock(){
   const v=interval();
   const activeSpan=v.end===s.data?.bars.length?String(v.count):'';
   const volumeOverlay=!s.subs.includes('vol')&&visible('vol','volume');
   const stamp=[s.main,...s.subs,volumeOverlay,s.tool,s.selected,!!s.store,!!s.store?.history.length,!!s.store?.blocked,activeSpan].join('|');
   if(dockStamp===stamp)return;
   dockStamp=stamp;
   for(const b of toolbarButtons){
    const {mainInd,subInd,drawTool}=b.dataset;
    const selected=mainInd?s.main===mainInd:subInd?s.subs.includes(subInd):s.tool===drawTool;
    b.classList.toggle('active',selected);
    b.setAttribute('aria-pressed',String(selected));
   }
   window.CandidateDrawings.syncTools(s.tool);
   $('chart-stack').dataset.subCount=String(s.subs.length);
   $('chart-stack').classList.toggle('is-drawing',s.tool!=='select'||!!s.selected);
   for(const n of panelNumbers)$('sub-panel-'+n).hidden=!s.subs[n-1];
   if(enhanced){
    const kind=selectedDrawing()?.kind;
    settings.hidden=!toolNames[kind];
    settings.disabled=!!s.store?.blocked;
    if(!settings.hidden)settings.textContent=toolNames[kind]+'设置';
    let option='';
    for(const b of spanButtons){
     const current=b.dataset.dailySpan===activeSpan;
     if(current)option=activeSpan;
     b.setAttribute('aria-pressed',String(current));
    }
    $('daily-span').value=option;
    $('volume-panel').hidden=!volumeOverlay;
   }
   if(drawingExport)drawingExport.disabled=!s.store;
   $('drawing-delete').disabled=!s.selected||!!s.store?.blocked;
   $('drawing-undo').disabled=!s.store?.history.length||!!s.store?.blocked;
   $('drawing-toggle').title=s.tool==='select'?'画线工具':document.querySelector('[data-draw-tool="'+s.tool+'"]').title;
  }
  function tickText(value,spacing){
   const decimals=Math.min(7,Math.max(2,Math.ceil(-Math.log10(spacing||1))));
   if(Math.abs(value)>=1e8)return f(value/1e8,2)+'亿';
   if(Math.abs(value)>=1e5)return f(value/1e4,2)+'万';
   return f(value,decimals);
  }
  function scaleLabel(c,value,y){
   const top=Math.round(y)-9;
   c.fillStyle=paint('#34495b');
   c.fillRect(plot.right+1,top,65,18);
   c.fillStyle=paint('#edf2f7');
   c.textAlign='right';
   c.fillText(value,plot.right+60,top+12,59);
  }
  function drawDates(c,v,h,focus){
   const slots=Math.max(2,Math.floor((plot.right-plot.left)/72));
   const count=Math.min(slots,v.count),bars=s.data.bars;
   const fullYear=bars[v.start][0].slice(0,4)!==bars[v.end-1][0].slice(0,4);
   const cursor=s.hover&&!s.gesture?Math.max(plot.left+39,Math.min(plot.right-39,plot.x(focus))):null;
   c.fillStyle=paint('#a0adbc');
   c.textAlign='center';
   for(let k=0;k<count;k++){
    const i=v.start+Math.round(k*(v.count-1)/Math.max(1,count-1));
    const date=bars[i][0],label=fullYear?date.slice(2):date.slice(5);
    const half=c.measureText(label).width/2;
    const px=Math.max(plot.left+half,Math.min(plot.right-half,plot.x(i)));
    if(cursor===null||Math.abs(cursor-px)>half+41)c.fillText(label,px,h-4);
   }
   if(cursor!==null){
    c.fillStyle=paint('#34495b');c.fillRect(cursor-38,h-17,76,17);
    c.fillStyle=paint('#edf2f7');c.fillText(bars[focus][0],cursor,h-5);
   }
  }
  function drawSelection(c,top,bottom){
   const g=s.gesture||measurement;
   if(!['box','measure'].includes(g?.kind))return;
   if(g.kind==='measure'){
    if(top!==plot.top)return;
    const price=py=>10**(plot.max-(py-top)/(bottom-top)*(plot.max-plot.min));
    const a=price(g.y),b=price(g.lastY);
    const low=indexAt(Math.min(g.x,g.lastX)),high=indexAt(Math.max(g.x,g.lastX));
    const days=s.data.bars.slice(low,high+1).filter(bar=>valid(bar[4])).length;
    const color=paint(b>=a?'#ed797f':'#68bc9b');
    const from={x:g.x,y:g.y},to={x:g.lastX,y:g.lastY};
    const angle=Math.atan2(to.y-from.y,to.x-from.x);
    c.save();
    c.fillStyle=color+'20';c.fillRect(from.x,from.y,to.x-from.x,to.y-from.y);
    line(c,from,to,color,1.5);
    for(const turn of [-.45,.45])line(c,to,{x:to.x-9*Math.cos(angle+turn),y:to.y-9*Math.sin(angle+turn)},color,1.5);
    const text=sign((b/a-1)*100,2)+'%  价 '+sign(b-a,2)+' · '+days+' 个交易日';
    const mid=(from.x+to.x)/2;
    const above=Math.min(from.y,to.y)-top>26;
    label(c,text,mid-c.measureText(text).width/2,above?Math.min(from.y,to.y)-10:Math.max(from.y,to.y)+22,true,color);
    label(c,f(a,2),from.x+(from.x>to.x?6:-60),from.y+4,true);
    label(c,f(b,2),to.x+(from.x>to.x?-60:6),to.y+4,true);
    c.restore();
    return;
   }
   const left=Math.min(g.x,g.lastX),width=Math.abs(g.x-g.lastX);
   c.save();
   c.fillStyle=paint('#8bb5cf20');
   c.fillRect(left,top,width,bottom-top);
   c.setLineDash([3,3]);
   for(const x of [left,left+width])line(c,{x,y:top},{x,y:bottom},paint('#91b6d0'));
   c.restore();
  }
  function render(){
   dock();
   const {c,w,h}=canvas('chart'),v=interval(),bars=s.data?.bars||[];
   const prices=bars.slice(v.start,v.end).flatMap(b=>b.slice(1,5));
   const last=bars.at(-1),dayChange=last?.[0]===s.data?.asof?last?.[5]:null;
   $('chart-day-change').textContent=valid(dayChange)?sign(dayChange)+'%':'—';
   $('chart-day-change').className=dayChange>0?'up':dayChange<0?'down':'missing';
   $('chart-day-change').title=(s.data?.asof||'观察日')+' 收盘涨跌幅';
   const empty=!prices.some(v=>valid(v)&&v>0);
   $('chart-empty').hidden=!empty;
   if(empty||w<90||h<30){
    plot=null;
    $('chart-empty').textContent=s.data?'暂无可绘制的正价格行情':'正在加载行情…';
    $('chart-readout').textContent=s.data?'暂无日线数据':'正在加载图表…';
    $('main-values').textContent='—';
    renderVolume(v,null);renderSubs(v,null);return;
   }
   
   const activeLines=mainKeys[s.main].filter(key=>visible(s.main,key));
   const overlays=activeLines.flatMap(k=>(s.data.lines[k]||[]).slice(v.start,v.end));
   const automatic=priceRange(prices.concat(overlays));
   const limits=s.gesture?.kind==='pan'?s.gesture.limits:s.manualY||automatic;
   const left=12,right=w-66,bottom=h-18,step=(right-left)/v.count;
   const x=i=>left+(i-v.start+.5)*step;
   if(s.lockedDate){
    const index=s.data.dateIndex.get(s.lockedDate);
    if(index>=v.start&&index<v.end)s.hover={x:x(index),panel:0};
    else clearCursor();
   }
   const fi=s.hover?v.start+Math.max(0,Math.min(v.count-1,Math.floor((s.hover.x-left)/step))):v.end-1;
   updateReadout(fi);
   const top=Math.min(bottom-2,$('chart-readout').parentElement.offsetHeight+6);
   $('price-axis').style.top=top+'px';
   const y=value=>top+(limits.max-Math.log10(value))/(limits.max-limits.min)*(bottom-top);
   if(s.lockedDate&&bars[fi][4]>0)s.hover.y=y(bars[fi][4]);
   plot={...v,left,right,top,bottom,step,firstX:x(v.start),x,y,automatic,...limits};
   const ticks=Math.max(2,Math.round((bottom-top)/54));
   const spacing=(10**limits.max-10**limits.min)/ticks;
   c.textAlign='right';
   for(let k=0;k<=ticks;k++){
    const py=top+(bottom-top)*k/ticks;
    line(c,{x:left,y:py},{x:right,y:py},paint('#2b3745'));
    c.fillStyle=paint('#a0adbc');
    c.fillText(tickText(10**(limits.max-(limits.max-limits.min)*k/ticks),spacing),right+60,py+3,58);
   }
   c.save();c.beginPath();c.rect(left,top,right-left,bottom-top);c.clip();
   const oi=s.data.dateIndex.get(s.observationDate);
   const observed=oi!==undefined&&oi>=v.start&&oi<v.end;
   if(observed)line(c,{x:x(oi),y:top},{x:x(oi),y:bottom},paint('#e5bb65'));
   for(let i=v.start;i<v.end;i++){
    const bar=bars[i];
    if(!bar.slice(1,5).every(value=>valid(value)&&value>0))continue;
    const color=candleColor(bar),px=x(i),width=barWidth();
    line(c,{x:px,y:y(bar[2])},{x:px,y:y(bar[3])},color);
    c.fillStyle=color;
    c.fillRect(px-width/2,Math.min(y(bar[1]),y(bar[4])),width,Math.max(1,Math.abs(y(bar[1])-y(bar[4]))));
   }
   for(const key of activeLines)curve(c,v,s.data.lines[key],x,y,seriesColor(key));
   drawObjects(c);c.restore();
   if(observed){
    const px=x(oi);
    c.fillStyle=paint('#e5bb65');c.beginPath();c.moveTo(px-4,bottom);c.lineTo(px+4,bottom);c.lineTo(px,bottom+4);c.closePath();c.fill();
    c.textAlign='left';c.fillText('观察 '+s.observationDate.slice(5),Math.max(left,Math.min(right-66,px+5)),bottom-6);
   }
   drawDates(c,v,h,fi);
   guide(c,fi,top,bottom);
   const hover=s.hover;
   if(hover&&!s.gesture&&hover.panel===0&&hover.y>=top&&hover.y<=bottom){
    horizontalGuide(c,hover.y);
    const price=10**(limits.max-(hover.y-top)/(bottom-top)*(limits.max-limits.min));
    scaleLabel(c,tickText(price,spacing),hover.y);
   }
   drawSelection(c,top,bottom);
   renderVolume(v,fi);renderSubs(v,fi);
  }
  // D07-17: keep each body at 70% of its day slot, even at maximum zoom.
  function barWidth(){return Math.max(.6,plot.step*.7);}
  function horizontalGuide(c,y){
   c.save();c.setLineDash([3,3]);
   line(c,{x:plot.left,y},{x:plot.right,y},paint('#8193a7'));
   c.restore();
  }
  function curve(c,v,arr,x,y,color,overBars=false){
   c.beginPath();
   let connected=false;
   for(let i=v.start;i<v.end;i++){
    const value=arr?.[i],py=valid(value)?y(value):NaN;
    if(!valid(py)){connected=false;continue;}
    if(connected)c.lineTo(x(i),py);else c.moveTo(x(i),py);
    connected=true;
   }
   // Separate a curve from same-hue columns without muting the columns.
   if(overBars){
    c.lineJoin='round';c.lineWidth=3;c.strokeStyle=paint('#19222d')+'cc';c.stroke();
   }
   c.strokeStyle=color;c.lineWidth=1.3;c.stroke();
  }
  function renderVolume(v,fi){if($('volume-panel').hidden)return;const {c,w,h}=canvas('volume-canvas');if(!plot)return;const bars=s.data.bars,available=bars.slice(v.start,v.end).map(b=>b[6]).filter(valid);if(!available.length){c.fillStyle=paint('#a0adbc');c.fillText('成交量缺失',plot.left,Math.max(10,h/2));return;}const max=Math.max(...available,1),base=h-2;for(let i=v.start;i<v.end;i++){const b=bars[i];if(!valid(b[6]))continue;const tall=b[6]/max*Math.max(1,h-4),width=barWidth();c.fillStyle=candleColor(b)+'47';c.fillRect(plot.x(i)-width/2,base-tall,width,tall);}guide(c,fi,2,h-2);}
  function guide(c,i,top,bottom){if(s.hover&&plot&&i!==null&&!s.gesture){c.setLineDash([3,3]);line(c,{x:plot.x(i),y:top},{x:plot.x(i),y:bottom},paint('#8193a7'));c.setLineDash([]);}}
  function drawHistogram(c,v,key,bars,y){
   const volume=key==='volume',momentum=key==='MOM_BASE'||key==='MOM_X';
   const zero=y(0);
   if(!volume&&!momentum){
    c.save();c.setLineDash([2,3]);
    line(c,{x:plot.left,y:zero},{x:plot.right,y:zero},paint('#526376'));
    c.restore();
   }
   const width=momentum?Math.max(.6,plot.step*.48):barWidth();
   const color=momentum?seriesColor(key):null;
   for(let i=v.start;i<v.end;i++){
    const value=bars[i-v.start];
    if(!valid(value)||(momentum&&value===0))continue;
    c.fillStyle=momentum?(value>0?color:colors.muted):volume?candleColor(s.data.bars[i]):directionColor(value);
    const py=y(value);
    c.fillRect(plot.x(i)-width/2,Math.min(zero,py),width,Math.max(.7,Math.abs(zero-py)));
   }
  }
  function histogramValues(key,v){
   if(key==='volume')return s.data.bars.slice(v.start,v.end).map(b=>b[6]);
   // X retains the raw readout but only the positive signal is drawn.
   return s.data.lines[key==='MOM_X'?'MOM_X_DISPLAY':key].slice(v.start,v.end);
  }
  const momentumReadouts={MOM_J:'J动能',MOM_R:'R动能',MOM_ZPEN:'涨幅过热',MOM_VPEN:'套牢压制',MOM_JPEN:'J过高',MOM_RPEN:'R过高',MOM_BUFF:'爆量加分'};
  function renderSubs(v,fi){
   for(const n of panelNumbers){
    const mode=s.subs[n-1],axis=$('sub-axis-'+n);
    if(!mode){subAxes.delete(n);continue;}
    const spec=subSpecs[mode];
    const title=$('sub-title-'+n);
    const activeLines=spec.keys.filter(key=>visible(mode,key));
    const activeBars=(spec.columns||[]).filter(key=>visible(mode,key));
    const showBars=activeBars.length>0;
    const heading=mode==='amv'&&!activeLines.length?'1AMV':spec.title;
    if(title.textContent!==heading)title.textContent=heading;
    const {c,h}=canvas('sub-canvas-'+n);
    if(!plot||!s.data){
     $('sub-value-'+n).textContent='—';subAxes.delete(n);
     if(axis)axis.hidden=true;
     continue;
    }
    
    if(mode==='momentum'){
     title.title=Object.entries(momentumReadouts).map(([key,name])=>name+' '+f(s.data.lines[key][fi],2)).join('\n');
    }else if(title.hasAttribute('title'))title.removeAttribute('title');
    legend($('sub-value-'+n),mode,spec.labels||[...spec.keys,...(spec.columns||[])],fi);
    const lines=activeLines.flatMap(k=>s.data.lines[k].slice(v.start,v.end));
    const columns=activeBars.map(key=>histogramValues(key,v));
    const bars=columns.length>1?columns.flat():columns[0]||[];
    const composite=mode==='amv';
    const curveValues=composite?lines:[...lines,...bars];
    if(mode==='momentum'&&activeBars.includes('MOM_X')&&!curveValues.some(valid)
      &&s.data.lines.MOM_X.slice(v.start,v.end).some(valid))curveValues.push(0);
    const lineScale=curveValues.some(valid)?range(curveValues.concat(spec.refs||[]),showBars&&!composite):null;
    if(lineScale&&mode==='vol'&&showBars)lineScale.min=0;
    const changeScale=composite?range(bars,true):null;
    const automatic=changeScale||lineScale;
    if(!automatic){
     subAxes.delete(n);if(axis)axis.hidden=true;
     c.fillStyle=paint('#a0adbc');c.textAlign='center';
     const empty=!activeLines.length&&!showBars;
     c.fillText(empty?'已全部隐藏，点击上方名称显示':'该区间指标缺失',(plot.left+plot.right)/2,h*.65);
     continue;
    }
    const top=Math.max(0,Math.min(h-9,title.parentElement.offsetHeight+(changeScale&&lineScale?9:2))),bottom=Math.max(top+1,h-7);
    const held=s.gesture?.kind==='pan'?s.gesture.axes.get(n):null;
    const extent=held?.extent||subLimits.get(mode)||automatic;
    const secondary=composite&&changeScale?(held?.secondary||lineScale):null;
    const toY=scale=>value=>top+(scale.max-value)/(scale.max-scale.min)*(bottom-top);
    const y=toY(secondary||extent),by=toY(extent);
    const scale={mode,top,bottom,extent,automatic,secondary};
    subAxes.set(n,scale);
    if(axis){
     axis.hidden=false;axis.style.top=top+'px';axis.style.bottom=(h-bottom)+'px';
     axis.setAttribute('aria-label',(changeScale?'1AMV 涨跌幅':heading)+' 纵轴');
    }
    c.save();c.beginPath();c.rect(plot.left,top,plot.right-plot.left,bottom-top);c.clip();
    activeBars.forEach((key,i)=>drawHistogram(c,v,key,columns[i],by));
    const refLabels=[];
    for(const [index,ref] of (spec.refs||[]).entries()){
     const color=spec.referenceColors?colors[spec.referenceColors[index]]:null,py=y(ref);
     if(py<top||py>bottom)continue;
     c.setLineDash([2,3]);line(c,{x:plot.left,y:py},{x:plot.right,y:py},color?color+'99':paint('#8797a8'));c.setLineDash([]);
     refLabels.push({text:String(ref),color:color||paint('#a0adbc'),py:Math.max(top+9,py-2)});
    }
    // The 50/60 marks can be closer than one label height in a four-panel stack.
    let previousY=Infinity;
    for(const [i,{text,color,py}] of refLabels.entries()){
     if(previousY-py<11||(i>0&&py-refLabels.at(-1).py<11&&i<refLabels.length-1))continue;
     c.textAlign='left';c.lineWidth=3;c.strokeStyle=paint('#19222d');
     c.strokeText(text,plot.left+2,py);c.fillStyle=color;c.fillText(text,plot.left+2,py);
     previousY=py;
    }
    if(mode==='momentum')c.setLineDash([4,3]);
    if(lineScale)for(const key of activeLines)curve(c,v,s.data.lines[key],plot.x,y,seriesColor(key),showBars);
    c.restore();
    const ticks=Math.max(1,Math.round((bottom-top)/45)),spacing=(extent.max-extent.min)/ticks;
    c.textAlign='right';c.fillStyle=paint('#a0adbc');
    const percent=!!changeScale;
    const format=value=>mode==='vol'&&s.data.volumeUnit==='万股'?f(value/1e4,2)+'亿股':tickText(value,spacing)+(percent?'%':'');
    for(let k=0;k<=ticks;k++){
     const text=format(extent.max-spacing*k);
     c.fillText(text,plot.right+60,top+3+(bottom-top)*k/ticks,59);
    }
    if(secondary){
     c.save();c.textAlign='left';c.strokeStyle=paint('#19222d');c.lineWidth=3;
     for(const value of [secondary.max,secondary.min]){
      const text=f(value,1),py=y(value)+2;
      c.strokeText(text,plot.left+1,py);c.fillText(text,plot.left+1,py);
     }
     c.restore();
    }
    guide(c,fi,0,h);drawSelection(c,0,h);
    if(s.hover?.panel===n&&!s.gesture){
     const py=Math.min(bottom,Math.max(top,s.hover.y));
     horizontalGuide(c,py);
     const value=extent.max-(py-top)/(bottom-top)*(extent.max-extent.min);
     scaleLabel(c,format(value),py);
    }
   }
  }
  function selectedDrawing(){
   return s.selected?s.store?.items.find(o=>o.id===s.selected):null;
  }
  function openDrawingSettings(){
   const object=selectedDrawing(),tool=analysis[object?.kind];
   if(!tool||!plot||s.store.blocked)return;
   let fields;
   try{fields=tool.fields(object,drawingWorld());}catch(e){notify(e.message);return;}
   const dialog=document.createElement('dialog'),form=document.createElement('form');
   dialog.id='drawing-dialog';
   dialog.setAttribute('aria-labelledby','drawing-title');
   form.innerHTML='<h3 id="drawing-title"></h3><div class="drawing-fields"></div><p></p><div role="alert"></div><div class="drawing-actions"><button type="button">取消</button><button type="submit">应用</button></div>';
   form.querySelector('h3').textContent=settings.textContent;
   const help={
    regression:'按所选交易日的对数价格拟合。向右延长不会改变拟合区间。',
    keyCandle:'参考线从关键 K 当日开始，收盘突破时截止。',
    pattern:'拖动副本可移动，拖动角点可缩放。形态只用于对照。',
    position:'资金可留空。按风险上限和可用资金取较小股数，再按交易单位向下取整。仅作图上估算，不计交易费用。'
   };
   form.querySelector('p').textContent=help[object.kind];
   const inputs=[];
   for(const field of fields){
    const label=document.createElement('label');
    const input=document.createElement(field.choices?'select':'input');
    input.name=field.key;
    if(field.choices){
     for(const [key,name] of field.choices)input.add(new Option(name,key));
     input.value=field.value;
    }else if(typeof field.value==='boolean'){
     input.type='checkbox';input.checked=field.value;
    }else{
     input.type='number';input.step=field.step??'any';
     if(field.min!=null)input.min=field.min;
     if(field.max!=null)input.max=field.max;
     input.required=field.key!=='account';
     input.value=field.value??'';
     if(!input.required)input.placeholder='可选';
    }
    label.append(field.label,input);
    form.querySelector('.drawing-fields').append(label);
    inputs.push(input);
   }
   form.querySelector('[type=button]').onclick=()=>dialog.close();
   form.onsubmit=event=>{
    event.preventDefault();
    const values={};
    for(const input of inputs){
     values[input.name]=input.type==='checkbox'?input.checked:input.type==='number'
      ?input.value===''?null:input.valueAsNumber:input.value;
    }
    try{
     if(selectedDrawing()!==object||s.store.blocked||!plot)throw Error('图表或存档已变化，请重新选择绘图。');
     const next=tool.apply(object,values,drawingWorld());
     if(!s.store.replace(next))return;
     dialog.close();render();
    }catch(e){form.querySelector('[role=alert]').textContent=e.message;}
   };
   dialog.append(form);
   dialog.onclose=()=>dialog.remove();
   document.body.append(dialog);dialog.showModal();
  }
  function analysisGeometry(o){
   const tool=analysis[o.kind],world=drawingWorld();
   if(o===s.draft){
    // An incomplete first click is a preview, never a saved object.
    try{o={...o,...tool.create(o.points,world)};}catch(_){
     const points=objectPoints(o);
     return points?{handles:points,edges:[points]}:null;
    }
   }
   return tool.geometry(o,world);
  }
  function paintAnalysis(c,o,chosen){
   const g=analysisGeometry(o);
   if(!g)return;
   const base=chosen?paint('#b3d5ed'):paint('#85b1ce');
   c.save();
   for(const area of g.areas||[]){
    c.globalAlpha=area.alpha;c.fillStyle=area.color;
    c.beginPath();
    area.points.forEach((p,i)=>i?c.lineTo(p.x,p.y):c.moveTo(p.x,p.y));
    c.closePath();c.fill();
   }
   c.globalAlpha=g.opacity??1;
   for(const [a,b,color,dash] of g.edges||[]){
    c.setLineDash(dash?[4,3]:[]);
    line(c,a,b,color||base,chosen?1.6:1.2);
   }
   c.setLineDash([]);
   for(const {x,open,close,color,width} of g.candles||[]){
    c.fillStyle=color;
    c.fillRect(x-width/2,Math.min(open,close),width,Math.max(1,Math.abs(close-open)));
   }
   c.globalAlpha=1;
   if(g.frame){
    const {left,right,top,bottom}=g.frame;
    c.strokeStyle=base;c.lineWidth=1;c.setLineDash([3,3]);
    c.globalAlpha=chosen ? .95 : .45;
    c.strokeRect(left,top,right-left,bottom-top);
    c.setLineDash([]);c.globalAlpha=1;
   }
   for(const tag of g.labels||[])label(c,tag.text,tag.x,tag.y,chosen,tag.color);
   if(chosen)for(const p of g.handles||[]){
    c.fillStyle=paint('#19222d');c.strokeStyle=base;c.lineWidth=1.5;
    c.beginPath();c.arc(p.x,p.y,3.5,0,Math.PI*2);c.fill();c.stroke();
   }
   c.restore();
  }
  function editAnalysis(g,x,y){
   const {original:o,index}=g,tool=analysis[o.kind],world=drawingWorld();
   if(index!==null){
    const point=pointAt(x,y);
    if(!point)throw Error('该日缺少有效价格依据。');
    return tool.edit(o,index,point,world);
   }
   const points=objectPoints(o);
   if(!points)throw Error('原绘图已超出当前行情范围。');
   const shift=Math.round((x-g.x)/plot.step);
   if(o.kind==='keyCandle'){
    const next=anchor(points[0].index+shift,points[0].price);
    if(!next)throw Error('所选日期无效。');
    return tool.edit(o,0,next,world);
   }
   const factor=o.kind==='regression'?1:10**((g.y-y)*(plot.max-plot.min)/(plot.bottom-plot.top));
   const moved=points.map(p=>anchor(p.index+shift,p.price*factor));
   if(moved.some(p=>!p))throw Error('绘图不能移出已有交易日。');
   const next={...o,points:moved};
   if(o.kind==='regression')return tool.apply(next,{},world);
   return next;
  }
  function objectPoints(o){
   const points=o.points.map(projected);
   return points.every(Boolean)?points:null;
  }
  function drawObjects(c){
   const objects=(s.store?.items||[]).map(o=>s.gesture?.kind==='edit'&&s.gesture.object.id===o.id?s.gesture.object:o);
   if(s.draft)objects.push(s.draft);
   for(const o of objects){
    const chosen=o.id===s.selected||o===s.draft;
    if(analysis[o.kind]){paintAnalysis(c,o,chosen);continue;}
    const p=objectPoints(o);if(!p)continue;
    c.strokeStyle=c.fillStyle=chosen?paint('#b3d5ed'):paint('#85b1ce');c.lineWidth=1;
    const [a,b]=p,edges=window.CandidateDrawings.edges(o.kind,p,plot);
    if(o.kind==='rectangle'){
     c.save();c.globalAlpha=chosen ? .14 : .08;
     c.fillRect(a.x,a.y,b.x-a.x,b.y-a.y);
     c.restore();
    }
    for(const [from,to] of edges)line(c,from,to,c.strokeStyle);
    if((o.kind==='price'||o.kind==='horizontalRay')&&edges.length&&a.y>=plot.top&&a.y<=plot.bottom){
     label(c,f(a.price,2),plot.right-68,a.y-4,chosen);
    }else if(o.kind==='vertical'&&a.x>=plot.left&&a.x<=plot.right){
     label(c,o.points[0].date,a.x+5,plot.bottom-8,chosen);
    }else if(o.kind==='fib'&&Math.min(a.x,b.x)<=plot.right&&Math.max(a.x,b.x)>=plot.left){
     const right=Math.max(a.x,b.x);
     for(const level of window.CandidateDrawings.fibLabels(edges,plot)){
      const ratio=Number((level.ratio*100).toFixed(1));
      const text=ratio+'%  '+f(level.price,2);
      if(Math.abs(level.baseline-level.y-4)>3){
       line(c,{x:right,y:level.y},{x:right+7,y:level.baseline-4},c.strokeStyle);
      }
      label(c,text,right+7,level.baseline,chosen);
     }
    }
    if(o.kind==='measure'||o.kind==='arrow'){
     const angle=Math.atan2(b.y-a.y,b.x-a.x);
     for(const turn of [-.45,.45])line(c,b,{x:b.x-8*Math.cos(angle+turn),y:b.y-8*Math.sin(angle+turn)},c.strokeStyle);
    }
    if(o.kind==='measure'){
     const cal=window.CHART_META.calendar,lo=o.points.map(x=>x.date).sort(),days=cal.filter(d=>d>=lo[0]&&d<=lo[1]).length,rate=(b.price/a.price-1)*100;const text=`${sign(rate)}% · ${days}个交易日`;
     label(c,text,(a.x+b.x)/2-60,Math.min(a.y,b.y)-8,chosen,rate>0?paint('#ed797f'):rate<0?paint('#68bc9b'):paint('#a0adbc'));
    }
    if(chosen)for(const a of p){if(a.x<plot.left||a.x>plot.right)continue;c.fillStyle=paint('#b3d5ed');c.beginPath();c.arc(a.x,a.y,3,0,Math.PI*2);c.fill();}
   }
  }
  function label(c,text,x,y,selected,color=paint('#b3d5ed')){c.font='11px system-ui';const width=c.measureText(text).width+10;x=Math.max(plot.left+2,Math.min(plot.right-width-2,x));y=Math.max(plot.top+16,Math.min(plot.bottom-4,y));c.fillStyle=selected?paint('#182633e8'):paint('#182633b0');c.fillRect(x,y-13,width,18);c.fillStyle=color;c.textAlign='left';c.fillText(text,x+5,y);}
  function hit(x,y){
   if(!s.store||!plot)return null;
   const geometry=window.CandidateDrawings;
   for(const object of [...s.store.items].reverse()){
    if(analysis[object.kind]){
     const g=analysisGeometry(object);
     if(!g)continue;
     const index=g.handles.findIndex(p=>Math.hypot(x-p.x,y-p.y)<=8);
     if(index!==-1)return {object,index};
     const box=g.frame;
     const inside=box&&x>=box.left&&x<=box.right&&y>=box.top&&y<=box.bottom;
     if(inside||g.edges.some(([a,b])=>geometry.distance({x,y},a,b)<6))return {object,index:null};
     continue;
    }
    const points=objectPoints(object);
    if(!points)continue;
    const index=points.findIndex(p=>Math.hypot(x-p.x,y-p.y)<=9);
    if(index!==-1)return {object,index};
    const edges=geometry.edges(object.kind,points,plot);
    if(edges.some(([a,b])=>geometry.distance({x,y},a,b)<6))return {object,index:points.length===1?0:null};
   }
   return null;
  }
  function commitDraft(){
   if(!s.draft)return;
   const {kind,points}=s.draft;
   const tool=analysis[kind];
   if(tool){
    try{
     const next=tool.create(points,drawingWorld());
     const prior=kind==='keyCandle'&&s.store.items.find(o=>o.kind===kind&&o.points[0].date===points[0].date);
     if(prior){s.store.remove(prior.id);s.selected=null;}
     else s.selected=s.store.add(kind,next.points,next.options);
     s.tool='select';
    }catch(e){notify(e.message);}
    s.draft=null;
    return;
   }
   const [a,b]=points.map(projected);
   const needsArea=kind==='fib'||kind==='rectangle';
   const collapsed=b&&(needsArea ? a.x===b.x||Math.abs(a.y-b.y)<1 : Math.hypot(b.x-a.x,b.y-a.y)<1);
   if(collapsed){
    notify(needsArea?'请选择不同日期和价位的两个点。':'请选择两个不同的点。');
    s.draft=null;
    return;
   }
   try{s.selected=s.store.add(kind,points);}catch(e){notify(e.message);}
   s.draft=null;s.tool='select';
  }
  const main=$('chart');
  function clearCursor(){
   s.lockedDate=null;s.hover=null;
   onCursor(null);
  }
  function selectSpan(span){
   if(!s.data?.bars.length||!span)return;
   s.end=s.data.bars.length;
   s.count=Math.min(s.end,Number(span));
   s.manualY=null;subLimits.clear();wheelGesture=null;
   s.gesture=null;s.draft=null;clearCursor();render();
   // A short listing must not shorten an explicit range on the next board.
   const calendar=window.CHART_META.calendar,end=s.data.bars[s.end-1][0];
   const from=Math.max(0,calendar.indexOf(end)+1-Number(span));
   displayRange={start:calendar[from],end,count:calendar.indexOf(end)-from+1};
   appliedRange={start:s.data.bars[s.end-s.count][0],end,count:s.count};
  }
  for(const button of spanButtons)button.addEventListener('click',()=>selectSpan(button.dataset.dailySpan));
  $('daily-span')?.addEventListener('change',event=>selectSpan(event.target.value));
  function scaleFor(n){
   if(!plot)return null;
   if(n)return subAxes.get(n);
   return {top:plot.top,bottom:plot.bottom,automatic:plot.automatic,extent:{min:plot.min,max:plot.max}};
  }
  function setScale(n,scale,low,high){
   const {min,max}=scale.automatic;
   const base=max-min,span=high-low;
   const radius=2*Math.max(span,base),mid=(min+max)/2;
   const center=Math.max(mid-radius,Math.min(mid+radius,(low+high)/2));
   const limits={min:center-span/2,max:center+span/2};
   if(n)subLimits.set(scale.mode,limits);
   else s.manualY=boundLog(limits);
   render();
  }
  function bindAxis(n,axis){
   function translate(scale,dy){
    const {min,max}=scale.extent;
    const delta=(max-min)*dy/(scale.bottom-scale.top);
    setScale(n,scale,min+delta,max+delta);
   }
   function zoom(scale,fraction,factor){
    const {min,max}=scale.extent,base=scale.automatic.max-scale.automatic.min;
    const anchor=max-fraction*(max-min),span=Math.max(base/100,Math.min(base*4,(max-min)*factor));
    setScale(n,scale,anchor-(1-fraction)*span,anchor+fraction*span);
   }
   function reset(){
    if(s.gesture?.kind==='axis')s.gesture=null;
    if(n)subLimits.delete(s.subs[n-1]);else s.manualY=null;
    render();
   }
   axis.addEventListener('pointerdown',e=>{
    const scale=scaleFor(n);
    if(e.button!==0||!scale||s.gesture)return;
    e.preventDefault();axis.focus({preventScroll:true});
    if(!s.lockedDate)clearCursor();
    s.gesture={kind:'axis',id:e.pointerId,y:e.clientY,n,scale};
    axis.setPointerCapture(e.pointerId);
   });
   axis.addEventListener('pointermove',e=>{
    const g=s.gesture;
    if(g?.kind!=='axis'||g.n!==n||g.id!==e.pointerId)return;
    if(Math.abs(e.clientY-g.y)>=2||g.moved){
     g.moved=true;translate(g.scale,e.clientY-g.y);
    }
   });
   for(const type of ['pointerup','pointercancel','lostpointercapture']){
    axis.addEventListener(type,e=>{
     const g=s.gesture;
     if(g?.kind==='axis'&&g.n===n&&g.id===e.pointerId){s.gesture=null;render();}
    });
   }
   axis.addEventListener('wheel',e=>{
    const scale=scaleFor(n);
    if(!scale||!e.deltaY)return;
    e.preventDefault();e.stopPropagation();
    if(s.gesture)return;
    measurement=null;
    const rect=axis.getBoundingClientRect();
    const delta=e.deltaY*(e.deltaMode===1?16:e.deltaMode===2?rect.height:1);
    const fraction=Math.max(0,Math.min(1,(e.clientY-rect.top)/rect.height));
    zoom(scale,fraction,Math.exp(Math.max(-1,Math.min(1,delta*.0015))));
   },{passive:false});
   axis.addEventListener('dblclick',e=>{e.preventDefault();e.stopPropagation();reset();});
   axis.addEventListener('keydown',e=>{
    const scale=scaleFor(n);
    if(!scale||!['0','Home','ArrowUp','ArrowDown','+','=','-','_'].includes(e.key))return;
    e.preventDefault();e.stopPropagation();
    if(['0','Home'].includes(e.key))reset();
    else if(e.key.startsWith('Arrow'))translate(scale,(e.key==='ArrowDown'?1:-1)*(scale.bottom-scale.top)*.05);
    else zoom(scale,.5,['+','='].includes(e.key)?.9:1/.9);
   });
  }
  function windowWheel(e){
   const delta=e.deltaY||(e.shiftKey?e.deltaX:0);
   if(!plot||!delta||s.gesture||s.draft)return;
   e.preventDefault();
   const v=interval(),rect=e.currentTarget.getBoundingClientRect();
   const unit=e.deltaMode===1?16:e.deltaMode===2?rect.height:1;
   const fraction=e.shiftKey?Math.max(0,Math.min(1,(e.clientX-rect.left-plot.left)/(plot.step*v.count))):1;
   const now=performance.now(),direction=Math.sign(delta);
   const continuing=wheelGesture&&now-wheelGesture.at<250&&wheelGesture.count===v.count&&wheelGesture.direction===direction;
   const base=continuing?wheelGesture.span:v.count;
   const limit=Math.min(window.HISTORY_VIEW?Infinity:160,s.data.bars.length);
   let span=base*Math.exp(Math.max(-1,Math.min(1,delta*unit*.0008)));
   // A wheel notch must still move one day at 2–6 bars. Accumulate small
   // trackpad deltas within the same gesture instead of stepping every frame.
   if(Math.round(span)===v.count&&(!continuing||e.deltaMode!==0||Math.abs(delta)>=100)){
    span=v.count+direction;
   }
   span=Math.min(limit,Math.max(2,span));
   const count=Math.round(span);
   wheelGesture={at:now,span,count,direction};
   if(measurement){measurement=null;render();}
   if(count===v.count)return;
   const end=v.end+(count-v.count)*(1-fraction);
   s.count=count;s.end=Math.max(count,Math.min(s.data.bars.length,Math.round(end)));
   if(!s.lockedDate)clearCursor();
   render();
  }
  function coordinates(canvas,e){
   const rect=canvas.getBoundingClientRect();
   return {x:e.clientX-rect.left,y:e.clientY-rect.top};
  }
  function beginGesture(e,n,canvas){
   if(!plot||!s.store||s.gesture||![0,2].includes(e.button))return;
   const {x,y}=coordinates(canvas,e);
   if(x<plot.left||x>plot.right||(!n&&(y<plot.top||y>plot.bottom)))return;
   if(n&&(s.draft||s.tool!=='select'||(e.button===2&&e.shiftKey)))return;
   e.preventDefault();
   canvas.setPointerCapture(e.pointerId);
   wheelGesture=null;
   if(e.button===2){
    s.draft=null;s.tool='select';clearCursor();
    s.gesture={kind:e.shiftKey&&!n?'measure':'box',x,y,lastX:x,lastY:y};
    render();return;
   }
   if(!n){
    if(s.tool!=='select'){
     const point=pointAt(x,y);
     if(!point){notify('该日缺少有效价格依据。');return;}
     if(s.store.blocked){notify('绘图存档只读，请刷新后再编辑。');return;}
     if(window.CandidateDrawings.pointCount(s.tool)===1){
      s.draft={kind:s.tool,points:[point]};commitDraft();s.gesture={kind:'noop'};
     }else if(s.draft){
      s.draft.points[1]=point;commitDraft();s.gesture={kind:'noop'};
     }else{
      s.draft={kind:s.tool,points:[point,point]};s.gesture={kind:'draw',x,y};
     }
     render();return;
    }
    const found=hit(x,y);
    if(found){
     s.selected=found.object.id;
     s.gesture=(found.index!==null||analysis[found.object.kind])&&!s.store.blocked?
      {kind:'edit',object:found.object,original:found.object,index:found.index,x,y}:{kind:'noop'};
     render();return;
    }
   }
   s.selected=null;
   s.gesture={kind:'pan',x,end:interval().end,step:plot.step,limits:{min:plot.min,max:plot.max},axes:new Map(subAxes)};
  }
  function moveGesture(e,n,canvas){
   if(!plot)return;
   const g=s.gesture;
   if(g&&!canvas.hasPointerCapture(e.pointerId))return;
   const {x,y}=coordinates(canvas,e);
   if(!g){
    if(s.lockedDate||measurement)return;
    s.hover={x,y,panel:n};
    onCursor(s.data.bars[indexAt(x)][0]);
   }
   if(g?.kind==='pan'){
    if(!g.moved&&Math.abs(x-g.x)<3)return;
    if(!g.moved){clearCursor();g.moved=true;canvas.style.cursor='grabbing';}
    s.end=Math.max(s.count,Math.min(s.data.bars.length,g.end-Math.round((x-g.x)/g.step)));
   }else if(g?.kind==='box'||g?.kind==='measure'){
    g.lastX=Math.max(plot.left,Math.min(plot.right,x));
    g.lastY=Math.max(plot.top,Math.min(plot.bottom,y));
   }else if(!n&&(g?.kind==='edit'||s.draft)){
    const point=pointAt(x,y);
    if(g?.kind==='edit'){
     if(Math.hypot(x-g.x,y-g.y)<3){g.object=g.original;g.error=null;}
     else if(analysis[g.original.kind]){
      try{g.object=editAnalysis(g,x,y);g.error=null;}
      catch(err){g.error=err.message;g.object=g.original;}
     }else if(point){
      g.object={...g.original,points:g.original.points.map((p,i)=>i===g.index?point:p)};
     }
    }
    else if(point&&s.draft)s.draft.points[1]=point;
   }
   render();
  }
  function finish(e,canvas,cancel=false){
   const g=s.gesture;
   if(!g||g.kind==='axis')return;
   canvas.style.cursor='';
   s.gesture=null;
   if(cancel){s.draft=null;render();return;}
   const {x,y}=coordinates(canvas,e);
   if(g.kind==='measure'){
    g.lastX=Math.max(plot.left,Math.min(plot.right,x));
    g.lastY=Math.max(plot.top,Math.min(plot.bottom,y));
    if(Math.hypot(g.lastX-g.x,g.lastY-g.y)>=3)measurement=g;
   }else if(g.kind==='box'&&Math.abs(x-g.x)>=6){
    const a=indexAt(Math.min(g.x,x)),b=indexAt(Math.max(g.x,x));
    if(b>a){s.count=b-a+1;s.end=b+1;}
   }else if(g.kind==='draw'&&Math.hypot(x-g.x,y-g.y)>=5){
    const end=pointAt(x,y);
    if(!end){s.draft=null;notify('该日缺少有效价格依据。');}
    else{s.draft.points[1]=end;commitDraft();}
   }else if(g.kind==='edit'){
    if(g.error)notify(g.error);
    else if(g.object!==g.original)try{s.store.replace(g.object);}catch(err){notify(err.message);}
   }
   render();
  }
  function bindPlot(n,canvas){
   canvas.title='左拖平移 · 右拖放大时间段 · 滚轮缩放 · Shift＋滚轮以光标为中心 · 双击锁定或解锁十字线'+(n?'':' · Shift＋右拖临时测量');
   canvas.addEventListener('contextmenu',e=>e.preventDefault());
   canvas.addEventListener('pointerdown',e=>beginGesture(e,n,canvas));
   canvas.addEventListener('pointermove',e=>moveGesture(e,n,canvas));
   canvas.addEventListener('pointerup',e=>finish(e,canvas));
   for(const event of ['pointercancel','lostpointercapture'])canvas.addEventListener(event,e=>finish(e,canvas,true));
   canvas.addEventListener('pointerleave',()=>{
    if(!s.gesture&&!s.draft&&!s.lockedDate){clearCursor();render();}
   });
   canvas.addEventListener('wheel',windowWheel,{passive:false});
   canvas.addEventListener('click',e=>{
    if(!s.lockedDate||!plot||e.detail!==1||n)return;
    const {x,y}=coordinates(canvas,e);
    if(x<plot.left||x>plot.right||y<plot.top||y>plot.bottom){
     clearCursor();render();
    }
   });
   canvas.addEventListener('dblclick',e=>{
    if(!plot||s.tool!=='select'||s.draft||e.button!==0)return;
    if(s.selected){if(!n&&analysis[selectedDrawing()?.kind])openDrawingSettings();return;}
    const {x,y}=coordinates(canvas,e);
    const bounds=scaleFor(n);
    if(!bounds||x<plot.left||x>plot.right||y<bounds.top||y>bounds.bottom)return;
    const date=s.data.bars[indexAt(x)][0];
    if(s.lockedDate)clearCursor();
    else if(s.data.bars[indexAt(x)][4]>0){s.lockedDate=date;onCursor(date);}
    render();
   });
  }
  bindPlot(0,main);bindAxis(0,$('price-axis'));
  for(const n of panelNumbers){
   const canvas=$('sub-canvas-'+n);
   const axis=document.createElement('div');
   axis.id='sub-axis-'+n;
   axis.className='sub-axis';axis.tabIndex=0;
   axis.title=$('price-axis').title;axis.setAttribute('role','region');
   canvas.parentElement.append(axis);
   bindPlot(n,canvas);bindAxis(n,axis);
  }
  for(const button of document.querySelectorAll('[data-main-ind]')){
   button.addEventListener('click',()=>{
    const id=button.dataset.mainInd;
    s.main=s.main===id?'none':id;
    s.manualY=null;render();
   });
  }
  for(const button of document.querySelectorAll('[data-sub-ind]')){
   button.addEventListener('click',()=>{
    const id=button.dataset.subInd;
    if(s.subs.includes(id)){s.subs=s.subs.filter(v=>v!==id);subLimits.delete(id);}
    else if(s.subs.length<panelNumbers.length)s.subs.push(id);
    else{notify('已显示 '+panelNumbers.length+' 个副图，请先关闭一个已选指标。');return;}
    if(!s.lockedDate)clearCursor();
    render();
   });
  }
  document.querySelectorAll('[data-draw-tool]').forEach(b=>b.addEventListener('click',()=>{
   clearCursor();
   s.tool=b.dataset.drawTool;s.draft=null;s.gesture=null;s.selected=null;
   $('drawing-tools').classList.remove('open');render();
  }));
  $('drawing-toggle').addEventListener('click',()=>{$('drawing-tools').classList.toggle('open');$('drawing-toggle').setAttribute('aria-expanded',String($('drawing-tools').classList.contains('open')));});
  $('drawing-delete').addEventListener('click',()=>{if(s.selected){s.store.remove(s.selected);s.selected=null;render();}});
  $('drawing-undo').addEventListener('click',()=>{s.store?.undo();s.selected=null;render();});
  document.addEventListener('keydown',e=>{if(e.target.closest('dialog[open],input,textarea,select,[contenteditable=true]'))return;if(e.key==='Escape'){clearCursor();s.draft=null;s.gesture=null;s.selected=null;s.tool='select';$('drawing-tools').classList.remove('open');render();}else if((e.key==='Delete'||e.key==='Backspace')&&s.selected){e.preventDefault();s.store?.remove(s.selected);s.selected=null;render();}else if((e.ctrlKey||e.metaKey)&&e.key.toLowerCase()==='z'){e.preventDefault();s.store?.undo();render();}});
  window.addEventListener('storage',e=>{for(const store of stores.values())if(e.key===store.key&&e.newValue!==store.expected){store.blocked=true;notify(drawingExport?'另一窗口更改了绘图，当前停止保存；可导出后刷新。':'另一窗口更改了绘图，刷新后可继续编辑。');}});
  function clearMeasurement(){
   if(measurement){measurement=null;render();}
  }
  document.addEventListener('pointerdown',clearMeasurement,true);
  document.addEventListener('keydown',clearMeasurement,true);
  new ResizeObserver(()=>{measurement=null;render();}).observe($('chart-area'));
  window.addEventListener('industry-theme-change',render);
  return {rangeIntent(){rememberRange();return displayRange?{...displayRange}:null;},setObservation(date){s.observationDate=date;render();},observation(){const i=s.data?.dateIndex.get(s.observationDate),v=interval();return {date:s.observationDate,visible:i!==undefined&&i>=v.start&&i<v.end};},view(){const v=interval();return {key:s.key,start:s.data?.bars[v.start]?.[0],end:s.data?.bars[v.end-1]?.[0],count:v.count,manualY:s.manualY};},syncCursor(date){if(!plot||!s.data||s.gesture||s.lockedDate||measurement)return;const i=s.data.dateIndex.get(date);s.hover=i!==undefined&&i>=plot.start&&i<plot.end?{x:plot.x(i),y:-1}:null;render();},async show(key,date){measurement=null;rememberRange();if(s.lockedDate)clearCursor();subLimits.clear();subAxes.clear();wheelGesture=null;const token=++s.token;s.key=key;s.data=null;s.store=null;s.gesture=null;s.draft=null;s.selected=null;s.manualY=null;s.hover=null;render();try{const raw=await window.loadChartResults(key);if(token!==s.token)return;if(raw.asof!==date)throw Error('Chart/observation snapshot mismatch');const data={...raw,bars:raw.bars.filter(b=>b[0]<=date)};data.dateIndex=new Map(data.bars.map((b,i)=>[b[0],i]));s.data=data;applyRange();const id=key+'|'+data.basis;if(!stores.has(id)){let storage=null;try{storage=window.localStorage;}catch(e){}stores.set(id,new window.CandidateDrawings.Store(storage,key,data.basis,notify,{backupAvailable:!!drawingExport}));}s.store=stores.get(id);s.tool='select';render();}catch(e){if(token===s.token){$('chart-empty').hidden=false;$('chart-empty').textContent='图表结果加载失败';notify('图表结果无法读取，请刷新页面重试。');}}}};
 }};
})();

;
/* Historical display client: receives precomputed values, never executes strategy/model. */
(()=>{'use strict';window.HISTORY_VIEW=true;
const paint=hex=>window.IndustryTheme?.paint(hex)||hex;
const PAGE_MODE=new URLSearchParams(location.search).get('mode')==='concept'?'concept':'industry',IS_CONCEPT=PAGE_MODE==='concept',BOARD_LABEL=IS_CONCEPT?'概念':'行业';
let modeTransfer=null;try{const raw=sessionStorage.getItem('oneview-mode-transfer');if(raw){modeTransfer=JSON.parse(raw);sessionStorage.removeItem('oneview-mode-transfer');}}catch(e){}
// Reuse the family search scorer (code, Chinese and initials); no new dependency.
/* Name initials generated offline from existing pypinyin; no runtime dependency or CDN. */
'use strict';
const SEARCH_PINYIN_GROUPS={"y":"一业严义云亚亦亿以仪伊优佑余依元兖养冶医印压原友叶员喻因园圆域壹央夷奕姚娱婴宇宜寓尤屹屿岩岳幽应延引彦影御怡悦意扬昀易映昱月有杨椰楹毅毓氧永油沿洋浴涌涯液渔渝游源溢演瀛炀炎烟烨焰煜燕玉瑜瑶用甬疫盈益盐眼研禹移粤缘羊羽翼耀育胤艺芸苑英茵药萤营蚁衍裕要誉语谊豫赢越跃迎运远逸遥邑邮野钰铀银阅阳阴院隅雁雅雨音韵页预颖饮验鱼鹞鹰","d":"丁东丹代低典刀动单叠吊地多大对导岛岱帝带店度弟当待得德戴打抖敦斗断旦毒氮渡灯点狄独电登的盾短笛第荻蒂蛋蝶读调豆跌达迪递道都锝锻雕顶顿黛鼎","q":"七乔乾仟企侨全其券前勤区千启器墙奇庆强旗曲期权枪栖桥气氢汽泉洽清潜球琪琴确碁祺秋秦缺群翘腔荃蜻衢起趋趣轻迁钦钱铅青颀驱骐麒黔齐","w":"万丸为五伍伟位务卧卫吴吾味唯围外威娃完尾屋崴巍微我挖文无旺望未武污沃渥温湾潍炜烷物王玩玮瓦皖稳纬维网蔚钨闻雾","s":"三上世丝书事仕兽刷势升厦双受史司售商善四圣塑塞士声宋实室宿寿尚属山崧市帅式思所手搜摄撒收散数斯施时昇是曙朔术杉松树桑森氏水沈沙深溯漱烁熟熵燧狮生申盛省睡石硕示社神税穗算素索绅绳肃胜舍舒舜色苏莎蔬蛇蜀视设识试赛身速邵锁陕隧韶顺食饰饲首驶鼠","x":"下乡享仙休信修像兄先兴协向咸响喜型夏姓学宣小峡希幸序弦形徐心性息悬想戏新旋旭昕星显晓曦械橡欣洗浔消湘溪烯熊熙玄现相矽祥禧秀稀笑纤线细翔芯萧蓄虚血行襄西讯许询谐象贤轩迅选鑫销锈锌锡闲险雄雪霄霞香馨","b":"不丙伯佰保倍八兵冰别办勃包北半博变坝备奔宝宾巴币布帮并彬必报搏播暴本杯板柏标棒榜步比毕波泵渤滨爆版玻病白百碧箔胞般舶芭表被贝贬边邦部铂霸鲍","z":"专中之争仔仲众住佐作债值做兆兹再冢准制助卓只周咨哲嘴噪在圳坐增壮妆姿子字宅宗宙展州左庄座张征志总执折招择指振掌摘支政整斋族昨昭智最柘株桩棕植榨正殖治泽洲浙涨漳炸照猪獐珍珠直真知祖祯种租站章竹筑紫纵纸组织综罩置者职肇自至致臻舟芝装证诊质资赞转轴载造郑重针钟钻铸锗镇长阵阻震","c":"丛乘产从仓传储催充出创初厂厨参叉呈场城处存宠宸崇川常床彩慈成才承抽拆持昌春晟晨朝材村柴楚橙次池沧测淳潮澄灿琛瓷畅础磁程穿窗策纯绸翠臣船茶草菜萃藏触诚财赐赤超车辰郴醋采铖雏餐驰齿","l":"两临丽乐亮仑伦六兰冷凌列利力励勒历垃垒孪岭廊录徕拉料旅朗李来林柳楼榈氯泸洛流浪淋滦潞澜灵炼狼率玲珑理琏璃疗磊磷禄离立类粮纶络绿缆罗羚翎老聆联膦良芦莱莲菱蓝蕾螂螺蠡裸赁路轮辆辽连郎里量铃铝链锂镭陆陇陵隆零雷霖露领骆鲁鹭鹿麟黎龄龙","g":"个乖估供光公共关冈冠刚古告固国工干广归感戈拱改杆构果格桂概歌毂港甘硅管肝股莞葛观规谷贡购贵赣轨钙钢钴锅锆革顾骨高鬼鸽鹄鼓","f":"丰付份伏佛凡凤分反发坊复夫奋孚富封峰帆幅府废房抚放敷方服枫氟汾法泛浮涪烽福粉纺肥芬芳范菲蜂费赋辅辐返钒锋防非风飞饭","j":"举久九井交京今件价佳俊健具冀军净减剑剧加劲匠卷及吉君嘉圾均坚基境季家尖居巨建急憬技据捷接教晋景晶机杰极架检江洁津济激炬焦玑珈琚璟界疆监矩碱积稽窖竞简箭精级纪经结绝继聚胶节荆菌街见觉角解计记近进迦酒酵金钜钧钾锦键镓镜间际降集驾骄骏鸡","n":"乃你内农南囊奈妮娜宁尼年念扭拟泥牛纳纽耐能脑诺酿钠鸟","m":"买免名命墨妙姆媒密帽慕懋摩敏明曼木梅梦棉模母每毛民沐淼满漫煤牡牧猛猫玛盟目盲眉睦码米绵美脉膜芒苗茂茅茗莫蒙蚂蟒贸迈钼铭锚镁门闽面马魅鸣麦麻默","r":"乳人仁任儒冉壤如容嵘戎日染柔榕润热然熔燃瑞睿绒肉若荣蓉蕊融认让软锐闰","e":"二俄儿尔峨恩而耳蒽鄂鹅","k":"亏克凯刻勘卡口可块坤垦客宽库康开快恺抗控旷昆柯棵珂看矿科空肯葵跨酷锴靠","h":"互亨会何凰划化华厚号合后含和哈回壕壶好孩宏寒弘徽恒悍惠慧或户护换昊晖杭核横欢毫氦汇汉沪河泓洪活浩海淮混湖濠瀚灏火焊煌环癀皇皓盒禾红绘翰航花荒葫蒿虹衡豪货贺赫辉霍韩魂鸿鹤麾黄黑","t":"亭他体停兔台同唐团图土坛坦堂塔塘天太头屯岹庭彤态恬托投拓拖探推摊桃桐梯汤泰涛潭炭特田瞳碳童糖统胎腾腿艇蜓螳退透通钛钽铁铜韬题驼","p":"佩匹品啤坪埔培屏帕平庞拼普朋朴泊派浦湃濮片牌珀璞皮盘破票苹莆葡蟠谱配铺频飘鹏","o":"偶欧鸥","a":"傲埃奥安岸敖昂澳爱翱艾阿鞍鳌"};
const SEARCH_PINYIN_NAMES={"ST长方":"stcf","上海银行":"shyh","东财二级行业归属待核对":"dcejhygsdhd","东财二级行业未归类":"dcejhywgl","东阿阿胶":"deej","中信银行":"zxyh","中国银行":"zgyh","中国长城":"zgcc","乐歌股份":"yggf","交通银行":"jtyh","光大银行":"gdyh","兰州银行":"lzyh","兴业银行":"xyyh","其他银行Ⅱ":"qtyh","农业银行":"nyyh","农商行Ⅱ":"nsh","北京银行":"bjyh","北方长龙":"bfcl","华夏银行":"hxyh","南京银行":"njyh","厦门信达":"xmxd","厦门国贸":"xmgm","厦门港务":"xmgw","厦门空港":"xmkg","厦门象屿":"xmxy","厦门钨业":"xmwy","厦门银行":"xmyh","参股银行":"cgyh","哈空调":"hkt","四川长虹":"scch","国有大型银行Ⅱ":"gydxyh","城商行Ⅱ":"csh","奇正藏药":"qzzy","宁波银行":"nbyh","工商银行":"gsyh","常熟银行":"csyh","平安银行":"payh","并购重组概念":"bgczgn","建设银行":"jsyh","成都银行":"cdyh","招商银行":"zsyh","无锡银行":"wxyh","朝阳科技":"zykj","杭州银行":"hzyh","民生银行":"msyh","江苏银行":"jsyh","江阴银行":"jyyh","沪农商行":"hnsh","波长光电":"bcgd","泰永长征":"tycz","浙商银行":"zsyh","浦发银行":"pfyh","渝农商行":"ynsh","瑞丰银行":"rfyh","紫金银行":"zjyh","股份制银行Ⅱ":"gfzyh","苏农银行":"snyh","苏州银行":"szyh","行业龙头":"hylt","西安银行":"xayh","西藏城投":"xzct","西藏天路":"xztl","西藏旅游":"xzly","西藏珠峰":"xzzf","西藏矿业":"xzky","西藏药业":"xzyy","调味发酵品Ⅱ":"twfjp","调味品概念":"twpgn","贵阳银行":"gyyh","邮储银行":"ycyh","郑州银行":"zzyh","重庆啤酒":"cqpj","重庆建工":"cqjg","重庆水务":"cqsw","重庆港":"cqg","重庆燃气":"cqrq","重庆路桥":"cqlq","重庆钢铁":"cqgt","重庆银行":"cqyh","重组蛋白":"czdb","银行Ⅱ":"yh","长久物流":"cjwl","长城军工":"ccjg","长城汽车":"ccqc","长城电工":"ccdg","长城科技":"cckj","长城证券":"cczq","长城退(退)":"cctt","长安汽车":"caqc","长寿药":"csy","长川科技":"cckj","长春一东":"ccyd","长春燃气":"ccrq","长春高新":"ccgx","长期破净":"cqpj","长江三角":"cjsj","长江传媒":"cjcm","长江材料":"cjcl","长江电力":"cjdl","长江证券":"cjzq","长江通信":"cjtx","长沙银行":"csyh","长生退(退)":"cstt","长白山":"cbs","长虹华意":"chhy","长虹美菱":"chml","长青科技":"cqkj","长青股份":"cqgf","长青集团":"cqjt","青农商行":"qnsh","青岛银行":"qdyh","飞乐音响":"fyyx","齐鲁银行":"qlyh"};
const searchCharacters=new Map();for(const [letter,characters] of Object.entries(SEARCH_PINYIN_GROUPS))for(const c of characters)searchCharacters.set(c,letter);
const searchCache=new WeakMap(),searchCollator=new Intl.Collator('zh-CN-u-co-pinyin');
const searchBounds=[['a','阿'],['b','八'],['c','嚓'],['d','搭'],['e','蛾'],['f','发'],['g','噶'],['h','哈'],['j','击'],['k','喀'],['l','垃'],['m','妈'],['n','拿'],['o','哦'],['p','啪'],['q','期'],['r','然'],['s','撒'],['t','塌'],['w','挖'],['x','昔'],['y','压'],['z','匝']];
function searchNormalize(value){return String(value||'').normalize('NFKC').toLowerCase().replace(/\s+/g,'');}
function nameInitials(name){if(SEARCH_PINYIN_NAMES[name])return SEARCH_PINYIN_NAMES[name];let value='';for(const c of searchNormalize(name)){if(/[a-z0-9]/.test(c)){value+=c;continue;}if(searchCharacters.has(c)){value+=searchCharacters.get(c);continue;}if(!/[\u3400-\u9fff]/.test(c))continue;let letter='';for(const pair of searchBounds){if(searchCollator.compare(c,pair[1])<0)break;letter=pair[0];}value+=letter;}return value;}
function searchEntityScore(entity,query){const q=searchNormalize(query);if(!q)return -1;let terms=searchCache.get(entity);if(!terms){const name=searchNormalize(entity.name),code=searchNormalize(entity.code),digits=code.replace(/\D/g,''),initials=nameInitials(entity.name),ticker=code.match(/^(\d{6})\.([a-z]+)$/);terms={name,code,digits,aliases:[name,code,code.replace(/\./g,''),initials,...(ticker?[ticker[2]+ticker[1]]:[])]};searchCache.set(entity,terms);}if(q===terms.name||q===terms.code||q===terms.digits)return 100;const found=terms.aliases.filter(t=>t.includes(q));return found.length?(found.some(t=>t.startsWith(q))?50:10):-1;}
const $=id=>document.getElementById(id),esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c])),valid=v=>typeof v==='number'&&Number.isFinite(v);
const fmt=(v,n=2)=>valid(v)?v.toFixed(n):'—',signed=v=>valid(v)?(v>0?'+':'')+fmt(v):'—',tone=v=>!valid(v)?'missing':v>0?'up':v<0?'down':'';
const factors={pricePower:'领先度',flow:'资金量',flowPower:'资金比',breadth:'相对广度',size:'权重强弱'};
const factorTips={pricePower:'所选区间行业涨幅的分位，不代表提前启动或预测领先',flow:'主动净买入金额的分位，不是金额原值',flowPower:'主动净买入额／普通流通市值的强度分位',breadth:'相对全市场收益中位数的行业上涨广度分位',size:'大市值组减小市值组平均涨幅的分位；按流通市值分组，非指数实际权重。高值表示大市值组相对更强，不保证绝对上涨'};
if(IS_CONCEPT)for(const key of Object.keys(factorTips))factorTips[key]=factorTips[key].replaceAll('行业','概念');
const VIEW_STORAGE=IS_CONCEPT?'concept-table-layout-v1':'industry-table-layout-v1',SW_STORAGE='industry-stock-watchlist-v1';
const activityNames={total:'活跃总值',meanGap:'相对均线',ratio:'活跃占流通比',delta:'活跃净增',deltaRatio:'净增占流通比',change:'活跃涨跌',percentile:'占比历史分位'},activityColumns=Object.keys(activityNames).map(k=>'activity:'+k);
const activityTips={total:'单位：亿元；观察日的既有AMV结果，不是净资金流',meanGap:'单位：%；观察日AMV相对连续10交易日均线的偏离，缺日不拼接',ratio:'单位：%；当日AMV／同范围有效自由流通市值，不使用普通流通市值',delta:'单位：亿元；相邻两日共同有效成员的AMV增减，不把成分进出计作净增',deltaRatio:'单位：%；配对净增／当日同口径自由流通市值',change:'单位：%；配对净增／昨日共同有效成员AMV，非区间总值涨跌',percentile:'0—100；最近250交易日内活跃占比的历史位置，包含当天、相等计半；不向前凑样本'};
const defaults={rank:Object.keys(factors).map(k=>'factor:'+k),performance:['gain','contribution','amv'],stock:['gain','contribution','amv','flow','flowPower'],activity:[...activityColumns],stockActivity:[...activityColumns]};
const defaultSorts={rank:{key:'factor:pricePower',dir:-1},performance:{key:'gain',dir:-1},stock:{key:'gain',dir:-1},activity:{key:'activity:meanGap',dir:-1},stockActivity:{key:'activity:meanGap',dir:-1}};
const defaultPins={b:['rank','performance'],s:['stock']};
let tableView={category:'rank',stockCategory:'stock',pins:JSON.parse(JSON.stringify(defaultPins)),orders:JSON.parse(JSON.stringify(defaults)),sorts:JSON.parse(JSON.stringify(defaultSorts))},viewBlocked=false,viewExpected=null,stockMode='members',swKeys=[],swExpected=null,swBlocked=false,suppressSortUntil=0;
const metrics={gain:'涨幅',contribution:'AMV贡献',amv:'AMV涨跌',flow:'主动资金 亿',flowPower:'资金强度 %'};
const units={gain:'单位：%',contribution:'单位：‰',amv:'单位：%',flow:'单位：亿元',flowPower:'单位：%'};
const presets=[['daily','当日'],['3','3日'],['5','5日'],['10','10日'],['20','20日'],['wave','本轮']];
const WATCH_STORAGE=IS_CONCEPT?'concept-watchlist-v1':'industry-watchlist-v1',TABS=[['tracking','跟踪'],['unselected','落选'],['exited','退出'],['all','全部'],['watchlist','关注']];let watchKeys=[],watchExpected=null,watchBlocked=false;
const STORAGE=IS_CONCEPT?'concept-history-view-v1':'industry-history-view-v1';let meta,catalog,chart,marketChart,boardChart,boards=null,stocks=null,boardToken=0,stockToken=0,chartToken=0,timer,storageBlocked=false;
const S={market:{mode:'preset',preset:'daily',end:'latest'},windows:{},boardKey:null,chartKey:null,boardSort:{key:'gain',dir:-1},stockSort:{key:'gain',dir:-1},group:'tracking'};
let navigationToken=0;function beginNavigation(){tasks.stockContext?.abort();$('search')?.setAttribute('aria-busy','false');return ++navigationToken;}
let stockReverse=null;
const reverseCache=new Map();
const activityCache=new Map(),activityRead={b:{token:0,pending:null,error:null},s:{token:0,pending:null,error:null}};
function activitySelected(kind){return kind==='b'?tableView.category==='activity':tableView.stockCategory==='stockActivity';}
// A compact response carries tie order only within its exact selection.
// Local readers without this capability keep their original 128-key requests.
function listStep(size){return meta?.listOrder?Math.max(1,size):128;}
// Keep even a full-market watchlist within the member gateway's request limit.
function listBody(params,keys){
 if(!keys||keys.length<=128)return null;
 const body=Object.fromEntries(params);
 if(keys.length>4096){
  const index=new Map(meta.catalog.map((row,i)=>[row.key,i]));
  keys=keys.map(key=>index.get(key));
 }
 return {...body,keys};
}
const activitySelections=new WeakMap();
function activityContext(kind){const data=kind==='b'?boards:stocks,w=kind==='b'?S.market:boardWindow(),date=w?.end==='latest'?meta?.asof:w?.end,rows=kind==='b'?data?.boards:data?.stocks;const ready=!!data&&data.end===date&&(kind==='b'||data.kind===stockMode&&(stockMode==='watchlist'||data.key===S.boardKey));
 if(!ready)return {date,ready,keys:[]};
 if(activitySelections.has(data))return activitySelections.get(data);
 const keys=(rows||[]).map(r=>r.key).filter(k=>catalog.has(k)),stamp=date+'|'+keys.join(',');
 const ctx={date,ready,keys,stamp,cacheKey:meta?.listOrder?stamp:date};
 activitySelections.set(data,ctx);return ctx;
}
function activityEntry(row){const kind=row.key.startsWith('b:')?'b':'s',ctx=activityContext(kind);return ctx.ready?activityCache.get(ctx.cacheKey)?.get(row.key):null;}
function cancelMetrics(state){
 ++state.token;
 for(const slot of state.slots||[])tasks[slot]?.abort();
 state.pending=null;
}
function activityStatus(kind){const root=$(kind==='b'?'board-detail':'stock-detail'),nav=$(kind==='b'?'board-metrics':'stock-metrics');root.querySelector('.activity-status')?.remove();const active=activitySelected(kind),s=activityRead[kind],ctx=activityContext(kind);if(active||!selectedObservation(kind))nav.setAttribute('aria-busy',String(active&&(!ctx.ready||!!s.pending)));if(!active)return;const text=!ctx.ready?'活跃指标等待观察日数据':s.error?'活跃指标未读全，点击页签重试':s.pending?'正在读取活跃指标…':s.date===ctx.date&&s.windowDays===0?'该观察日没有AMV历史':'';if(!text)return;const note=document.createElement('span');note.className='activity-status';note.textContent=(root.textContent?' · ':'')+text;note.title=(ctx.date||'')+'；七项均以观察日为准，改变起点不改末日指标；净增和涨跌为相邻两日变化，不是区间累计。'+(s.error?' 本次读取未完成，缺项保持空值。':'');root.append(note);}

let observationSpec={groups:{},definitions:{}};
const observationProfiles={},observationCache=new Map(),observationRead={b:{token:0,pending:null,error:null},s:{token:0,pending:null,error:null}};
function selectedObservation(kind){return observationProfiles[kind==='b'?tableView.category:tableView.stockCategory]?.group||null;}
let metricPinMenu=null,metricPinKind=null;
const baseMetricProfiles={rank:{kind:'b',label:'排名分位',id:'metric-rank'},performance:{kind:'b',label:'实际表现',id:'metric-performance'},activity:{kind:'b',label:'活跃指标',id:'metric-activity'},stock:{kind:'s',label:'实际表现',id:'stock-metric-performance'},stockActivity:{kind:'s',label:'活跃指标',id:'stock-metric-activity'}};
function metricProfile(kind,profile){const base=baseMetricProfiles[profile];if(base)return base.kind===kind?base:null;const extra=observationProfiles[profile];if(extra?.kind!==kind)return null;return {kind,label:observationSpec.groups[extra.group].label,id:(kind==='b'?'metric-':'stock-metric-')+profile};}
function metricProfiles(kind){return Object.keys(defaults).filter(p=>metricProfile(kind,p));}
function metricNav(kind){return $(kind==='b'?'board-metrics':'stock-metrics');}
function metricCurrent(kind){return kind==='b'?tableView.category:tableView.stockCategory;}
function revealMetric(kind,element){if(!element)return;const nav=metricNav(kind),r=element.getBoundingClientRect(),n=nav.getBoundingClientRect();let target=nav.scrollLeft;if(r.left<n.left-.5)target+=r.left-n.left;else if(r.right>n.right+.5)target+=r.right-n.right;else return;const starts=[...nav.querySelectorAll('[role=tab]')].map(b=>b.getBoundingClientRect().left-n.left+nav.scrollLeft),aligned=starts.find(x=>x>=target-.5);nav.scrollLeft=aligned??target;}
function metricButtons(kind,pins,initial=false){
 const board=kind==='b';
 return pins.map((profile,i)=>{
  const {id,label}=metricProfile(kind,profile),active=initial&&i===0;
  const tip=initial&&label==='活跃指标'?label+' · 观察日末日值':label;
  return `<button id="${id}" role="tab" aria-label="${esc(label)}" title="${esc(tip)}" aria-controls="${board?'boards':'stocks'}-scroll" ${board?'data-category':'data-stock-category'}="${profile}" aria-selected="${active}" tabindex="${active?0:-1}">${metricTabLabel(label)}</button>`;
 }).join('');
}
function syncMetricTabs(kind){const nav=metricNav(kind),tabs=nav.querySelector('.metric-tabs');if(!tabs)return;const pins=tableView.pins[kind],stamp=JSON.stringify(pins),first=tabs.dataset.pins===undefined;if(tabs.dataset.pins!==stamp){const left=nav.scrollLeft;tabs.innerHTML=metricButtons(kind,pins);tabs.dataset.pins=stamp;nav.scrollLeft=left;}const selected=metricCurrent(kind);tabs.querySelectorAll('[role=tab]').forEach(button=>{const active=(button.dataset.category||button.dataset.stockCategory)===selected;button.setAttribute('aria-selected',String(active));button.tabIndex=active?0:-1;});if(first)revealMetric(kind,$(metricProfile(kind,selected).id));}
function selectMetric(kind,profile){if(!tableView.pins[kind].includes(profile))return;activityRead[kind].error=null;observationRead[kind].error=null;if(kind==='b'){tableView.category=profile;S.boardSort=tableView.sorts[profile];renderBoards();}else{tableView.stockCategory=profile;S.stockSort=tableView.sorts[profile];renderStocks();}$(kind==='b'?'boards-scroll':'stocks-scroll').scrollLeft=0;revealMetric(kind,$(metricProfile(kind,profile).id));saveTableView();}
function updatePinControls(){if(!metricPinKind)return;const pins=tableView.pins[metricPinKind];metricPinMenu.querySelectorAll('[data-metric-pin]').forEach(input=>{input.checked=pins.includes(input.dataset.metricPin);input.disabled=viewBlocked||(pins.length===1&&input.checked);input.closest('label').title=input.disabled?(viewBlocked?'设置存档暂不可写，原记录保留':'至少保留一个常驻指标组'):input.checked?'取消常驻，不删除排序或列设置':'增加常驻页签';});}
function changeMetricPin(kind,profile,on){if(!metricProfile(kind,profile))return;if(viewBlocked||localStorage.getItem(VIEW_STORAGE)!==viewExpected){viewBlocked=true;notify('常驻设置未保存：存档不可写或已在另一窗口修改，请刷新后重试。');updatePinControls();return;}const pins=tableView.pins[kind],at=pins.indexOf(profile);if(on&&at<0)pins.push(profile);else if(!on&&at>=0){if(pins.length===1){updatePinControls();return;}pins.splice(at,1);if(metricCurrent(kind)===profile){const next=pins[Math.min(at,pins.length-1)];if(kind==='b'){tableView.category=next;S.boardSort=tableView.sorts[next];}else{tableView.stockCategory=next;S.stockSort=tableView.sorts[next];}}}(kind==='b'?renderBoards:renderStocks)();if(on)revealMetric(kind,metricNav(kind).querySelector('.metric-tabs').lastElementChild);else revealMetric(kind,$(metricProfile(kind,metricCurrent(kind)).id));saveTableView();updatePinControls();positionPinMenu();}
function positionPinMenu(){if(!metricPinMenu?.matches(':popover-open'))return;const button=$('metric-add-'+metricPinKind),r=button.getBoundingClientRect();metricPinMenu.style.maxHeight=Math.max(120,Math.min(370,innerHeight-20))+'px';const box=metricPinMenu.getBoundingClientRect(),right=r.right,left=Math.max(10,Math.min(right-box.width,innerWidth-box.width-10)),top=r.bottom+5+box.height<=innerHeight-10?r.bottom+5:Math.max(10,r.top-box.height-5);metricPinMenu.style.left=left+'px';metricPinMenu.style.top=top+'px';}
function openPinMenu(kind){if(metricPinMenu.matches(':popover-open')&&metricPinKind===kind){metricPinMenu.hidePopover();return;}if(metricPinMenu.matches(':popover-open'))metricPinMenu.hidePopover();metricPinKind=kind;metricPinMenu.setAttribute('aria-label',(kind==='b'?'行业':'股票')+'常驻指标组');metricPinMenu.innerHTML='<div class="metric-pin-title">常驻指标组</div><div class="metric-pin-options">'+metricProfiles(kind).map(profile=>'<label><input type="checkbox" data-metric-pin="'+profile+'"><span>'+esc(metricProfile(kind,profile).label)+'</span></label>').join('')+'</div><p class="metric-pin-note">勾选常驻；取消勾选可移除页签。至少保留一组。</p>';updatePinControls();metricPinMenu.showPopover();$('metric-add-'+kind).setAttribute('aria-expanded','true');positionPinMenu();}
function configureObservations(){observationSpec=meta.observationIndicators||observationSpec;for(const kind of ['b','s']){for(const [id,g] of Object.entries(observationSpec.groups).filter(([,g])=>g.kinds.includes(kind))){const profile=(kind==='b'?'extra-':'stockExtra-')+id;observationProfiles[profile]={group:id,kind};defaults[profile]=(kind==='b'?(g.boardFields||g.fields):g.fields).map(f=>'indicator:'+f);defaultSorts[profile]={key:'indicator:'+g.sort,dir:-1};}const nav=metricNav(kind);nav.innerHTML='<div class="metric-track"><div class="metric-tabs" role="tablist" aria-label="'+(kind==='b'?'行业':'股票')+'指标组"></div></div>';const manage=document.createElement('button');manage.id='metric-add-'+kind;manage.className='metric-add';manage.setAttribute('aria-label','管理'+(kind==='b'?'行业':'股票')+'指标页签');manage.title='选择常驻的指标页签';manage.setAttribute('aria-haspopup','dialog');manage.setAttribute('aria-expanded','false');manage.setAttribute('aria-controls','metric-pin-menu');manage.innerHTML='<svg data-icon="tabs-add" viewBox="0 0 20 20" aria-hidden="true"><path d="M2 8h16M3 8V4.5A1.5 1.5 0 0 1 4.5 3h4A1.5 1.5 0 0 1 10 4.5V8m1-5h4.5A1.5 1.5 0 0 1 17 4.5V8M3 8v8a1 1 0 0 0 1 1h5"/><path d="M14 11v6m-3-3h6"/></svg>';nav.after(manage);manage.addEventListener('click',()=>openPinMenu(kind));nav.addEventListener('wheel',event=>{if(event.ctrlKey||event.metaKey||event.deltaX||!event.deltaY||nav.scrollWidth<=nav.clientWidth)return;const before=nav.scrollLeft;nav.scrollLeft+=event.deltaY*(event.deltaMode===1?16:event.deltaMode===2?nav.clientWidth:1);if(nav.scrollLeft!==before)event.preventDefault();},{passive:false});nav.addEventListener('scroll',positionPinMenu,{passive:true});}metricPinMenu=document.createElement('div');metricPinMenu.id='metric-pin-menu';metricPinMenu.className='metric-pin-menu';metricPinMenu.setAttribute('popover','auto');metricPinMenu.setAttribute('role','dialog');document.body.append(metricPinMenu);metricPinMenu.addEventListener('change',event=>{const input=event.target.closest('[data-metric-pin]');if(input)changeMetricPin(metricPinKind,input.dataset.metricPin,input.checked);});metricPinMenu.addEventListener('keydown',event=>{if(event.key==='Escape'){event.preventDefault();event.stopPropagation();metricPinMenu.hidePopover();$('metric-add-'+metricPinKind).focus({preventScroll:true});}});metricPinMenu.addEventListener('toggle',()=>{if(!metricPinMenu.matches(':popover-open'))for(const kind of ['b','s'])$('metric-add-'+kind).setAttribute('aria-expanded','false');});window.addEventListener('resize',positionPinMenu);}
function observationEntry(row){const kind=row.key.startsWith('b:')?'b':'s',group=selectedObservation(kind),ctx=activityContext(kind);return ctx.ready&&group?observationCache.get(group+'|'+ctx.date)?.get(row.key):null;}

function observationStatus(kind){const root=$(kind==='b'?'board-detail':'stock-detail'),nav=$(kind==='b'?'board-metrics':'stock-metrics'),group=selectedObservation(kind),s=observationRead[kind],ctx=activityContext(kind);root.querySelector('.observation-status')?.remove();if(group||!activitySelected(kind))nav.setAttribute('aria-busy',String(!!group&&(!ctx.ready||!!s.pending)));if(!group)return;const label=observationSpec.groups[group].label,tab=nav.querySelector('[aria-selected="true"]');if(tab)tab.title=label+'；截至 '+ctx.date+'；固定周期，不随选区起点变化';const text=!ctx.ready?'等待观察日数据':s.error?label+'未读全，点击页签重试':s.pending?'正在读取'+label+'…':'';if(!text)return;const note=document.createElement('span');note.className='observation-status';note.textContent=(root.textContent?' · ':'')+text;note.title=(ctx.date||'')+'；固定周期截至观察日，不随选区起点变化；缺失显示横线，原因和成员覆盖见单元格提示。';root.append(note);}
function ensureMetrics(kind){
 const group=selectedObservation(kind),activity=activitySelected(kind);
 if(!activity){cancelMetrics(activityRead[kind]);activityStatus(kind);}
 if(!group){cancelMetrics(observationRead[kind]);observationStatus(kind);}
 if(!activity&&!group)return;
 const ctx=activityContext(kind),s=(activity?activityRead:observationRead)[kind];
 const status=activity?activityStatus:observationStatus;
 if(!ctx.ready){cancelMetrics(s);s.error=null;status(kind);return;}
 const caches=activity?activityCache:observationCache;
 const id=activity?ctx.cacheKey:group+'|'+ctx.date;
 const cache=caches.get(id)||new Map();
 caches.delete(id);caches.set(id,cache);
 if(caches.size>(activity?4:10))caches.delete(caches.keys().next().value);
 const stamp=activity?ctx.stamp:group+'|'+ctx.stamp;
 if(s.pending===stamp||s.error?.stamp===stamp){status(kind);return;}
 const missing=ctx.keys.filter(k=>!cache.has(k));
 cancelMetrics(s);s.error=null;
 if(!missing.length){status(kind);return;}
 const token=s.token,step=activity?listStep(missing.length):128;
 const path=activity?'activity-values':'indicator-values';
 // Each lane owns a cancellable slot. An activity list keeps its single tie order.
 s.slots=Array.from({length:Math.min(3,Math.ceil(missing.length/step))},(_,i)=>path+kind+i);
 s.pending=stamp;status(kind);
 let next=0;
 async function readLane(slot){
  while(next<missing.length){
   const keys=missing.slice(next,next+step);next+=step;
   const data=await api(path,{keys:keys.join(','),date:ctx.date,...(group?{group}:{})},slot);
   if(token!==s.token||activityContext(kind).stamp!==ctx.stamp)return;
   if(data.date!==ctx.date||(group&&data.group!==group)||keys.some(k=>!data.items?.[k]))throw Error('指标结果不完整');
   for(const key of keys)cache.set(key,data.items[key]);
   if(activity){s.date=data.date;s.windowDays=data.windowDays;}
  }
 }
 const render=kind==='b'?renderBoards:renderStocks;
 Promise.all(s.slots.map(readLane)).then(()=>{
  if(token===s.token){s.pending=null;render();}
 },error=>{
  if(token!==s.token||error.name==='AbortError')return;
  cancelMetrics(s);s.error={stamp};render();
 });
}
function metricTabLabel(full,short){
 short=short||({'排名分位':'分位','实际表现':'表现','活跃指标':'活跃','量额换手':'量额','内部结构':'结构','趋势技术':'趋势','规模估值':'估值'}[full]||full);
 return `<span class="metric-full">${full}</span><span class="metric-short" aria-hidden="true">${short}</span>`;}
const tasks={},pendingReads=new Map(),controlReads=new Set(['meta','status','update-status']);
const readCaches=new Map(Object.entries({chart:8,trend:12,boards:8,stocks:12,'stock-values':8,'stock-context':16})
 .map(([path,limit])=>[path,{limit,results:new Map()}]));
let cacheEpoch=0;
async function readJSON(url,signal,body){
 const response=body
  ?await fetch(url.split('?')[0],{method:'POST',headers:{'Content-Type':'application/json'},signal,body:JSON.stringify(body)})
  :await fetch(url,{signal});
 const data=await response.json();
 if(!response.ok){
  if(response.status===409){++cacheEpoch;for(const {results} of readCaches.values())results.clear();}
  const error=Error(data.error||'读取失败');error.status=response.status;throw error;
 }
 return data;
}
function requestURL(path,params){
 params.sort();return '/insights/api/'+path+'?'+params;
}
function unpackLanding(data){
 const m=data?.meta;
 if(!m?.snapshotId||!m.asof||(m.mode||'industry')!==PAGE_MODE||!Array.isArray(m.catalog))return null;
 if(Array.isArray(m.catalog[0]))m.catalog=m.catalog.map(([key,name])=>({key,name,code:key.slice(2),kind:key.startsWith('s:')?'stock':'board'}));
 const day={start:m.asof,end:m.asof};
 function seed(path,args,value){
  if(!value)return;
  const params=new URLSearchParams({...args,mode:PAGE_MODE,snapshot:m.snapshotId});
  readCaches.get(path).results.set(requestURL(path,params),value);
 }
 for(const trend of [data.market,data.trend])if(trend)seed('trend',{key:trend.key},trend);
 seed('boards',day,data.boards);
 if(data.stocks)seed('stocks',{...day,key:data.stocks.key},data.stocks);
 seed('chart',{key:data.priceKey},data.chart);
 return m;
}
async function api(path,args={},slot){
 const params=new URLSearchParams({...args,mode:PAGE_MODE});
 if(controlReads.has(path))return readJSON(requestURL(path,params));
 const snapshot=meta?.snapshotId;if(snapshot)params.set('snapshot',snapshot);
 const url=requestURL(path,params),previous=tasks[slot];
 if(previous?.url===url&&!previous.signal.aborted)return previous.result;
 previous?.abort();
 const cache=snapshot?readCaches.get(path):null;
 if(cache?.results.has(url)){
  const data=cache.results.get(url);cache.results.delete(url);cache.results.set(url,data);return data;
 }
 let read=pendingReads.get(url);
 if(!read||read.controller.signal.aborted){
  const controller=new AbortController();read={controller,users:0,result:null};
  const active=read,epoch=cacheEpoch;
  const keys=meta?.listOrder&&(path==='stock-values'||path==='activity-values')?args.keys.split(','):null;
  const body=listBody(params,keys);
  active.result=readJSON(url,controller.signal,body).then(data=>{
   if(cache&&!controller.signal.aborted&&epoch===cacheEpoch&&meta?.snapshotId===snapshot){
    cache.results.set(url,data);
    if(cache.results.size>cache.limit)cache.results.delete(cache.results.keys().next().value);
   }
   return data;
  }).finally(()=>{if(pendingReads.get(url)===active)pendingReads.delete(url);});
  pendingReads.set(url,active);
 }
 read.users++;
 const controller=new AbortController(),task={url,signal:controller.signal,abort:()=>controller.abort(),result:null};
 // Each consumer cancels independently. The transport stops only when nobody is waiting.
 task.result=new Promise((resolve,reject)=>{
  task.signal.addEventListener('abort',()=>reject(task.signal.reason),{once:true});
  read.result.then(resolve,reject);
 }).finally(()=>{
  if(slot&&tasks[slot]===task)delete tasks[slot];
  if(--read.users===0&&pendingReads.get(url)===read)read.controller.abort();
 });
 if(slot)tasks[slot]=task;
 return task.result;
}
function notify(text){$('message').textContent=text;$('message').hidden=false;clearTimeout(timer);timer=setTimeout(()=>$('message').hidden=true,5500);}
let localUpdateTimer=null,availableSnapshot=null,notifiedSnapshot=null;
let memberUpdateRead=null;
function syncMemberPolling(){
 if(localUpdateTimer!==null)clearInterval(localUpdateTimer);
 localUpdateTimer=null;
 if(document.hidden){
  memberUpdateRead?.abort();
  memberUpdateRead=null;
  return;
 }
 pollLocalUpdate();
 localUpdateTimer=setInterval(pollLocalUpdate,60000);
}
async function pollLocalUpdate(){
 if(document.hidden||memberUpdateRead)return;
 const check=new AbortController();
 memberUpdateRead=check;
 const timeout=setTimeout(()=>check.abort(),15000);
 const note=$('local-update-note'),reload=$('local-update-reload');
 try{
  const url=requestURL('update-status',new URLSearchParams({mode:PAGE_MODE}));
  const d=await readJSON(url,check.signal);
  if(check!==memberUpdateRead||check.signal.aborted||document.hidden)return;
  availableSnapshot=d.ready&&d.snapshot_id&&d.snapshot_id!==meta?.snapshotId?d:null;
  const sameDay=d.available_date===meta?.asof;
  const messages={
   disabled:'自动更新未启用',waiting_source:'等待收盘结果',waiting_input:'日更输入待补齐',
   failed:'本次未更新，旧版保留',blocked:'本次未更新，旧版保留',
   prepared:'等待载入',running:'收盘数据更新中'
  };
  note.textContent=availableSnapshot?'':d.loading_snapshot?'新快照校验中':
   messages[d.state]||(d.member_pending_count?'成员待核实':'');
  note.title=d.message||'';
  reload.hidden=!availableSnapshot;
  reload.textContent=sameDay?'刷新载入同日结果':'刷新载入新收盘';
  if(availableSnapshot&&notifiedSnapshot!==d.snapshot_id){
   notifiedSnapshot=d.snapshot_id;
   notify((sameDay?'同日结果已更新':'新收盘已准备至 '+d.available_date)+'，可在页顶刷新载入。');
  }
 }catch(e){
  if(check===memberUpdateRead&&!document.hidden)note.textContent='正在连接数据服务…';
 }finally{
  clearTimeout(timeout);
  if(memberUpdateRead===check)memberUpdateRead=null;
 }
}
function save(){if(storageBlocked)return;try{localStorage.setItem(STORAGE,JSON.stringify({version:1,...S}));}catch(e){storageBlocked=true;notify('当前浏览器无法保存设置，本次操作仍可使用。');}}
function restore(){try{const raw=localStorage.getItem(STORAGE);if(!raw)return;const x=JSON.parse(raw);if(x.version!==1||!x.windows||typeof x.windows!=='object'||Array.isArray(x.windows)||!x.market||!['preset','custom'].includes(x.market.mode)||!x.boardSort||!x.stockSort||![1,-1].includes(x.boardSort.dir)||![1,-1].includes(x.stockSort.dir))throw Error('format');for(const k of Object.keys(S))if(x[k]!==undefined)S[k]=x[k];}catch(e){storageBlocked=true;notify('保存的设置无法读取，已保留原记录；本次使用默认设置。');}}
function loadWatch(){try{const raw=localStorage.getItem(WATCH_STORAGE);watchExpected=raw;if(raw===null){watchKeys=[];watchBlocked=false;return;}const data=JSON.parse(raw);if(data.version!==1||!Array.isArray(data.keys)||!data.keys.every(k=>typeof k==='string'&&/^b:[A-Za-z0-9.]+$/.test(k)))throw Error('format');watchKeys=[...new Set(data.keys)];watchBlocked=false;}catch(e){watchBlocked=true;notify('行业关注存档无法读取或保存，原记录保留；请检查浏览器存储。');}}
const watchSets=new WeakMap();
function watchButton(key,id=''){
 const stock=key?.startsWith('s:'),keys=stock?swKeys:watchKeys;
 if(!watchSets.has(keys))watchSets.set(keys,new Set(keys));
 const on=watchSets.get(keys).has(key),name=catalog?.get(key)?.name||key?.slice(2)||'当前行业',label=stock?'自选':'关注';return `<button ${id?`id="${id}"`:''} class="watch-toggle" data-watch="${esc(key||'')}" aria-pressed="${on}" aria-label="${on?'移出':'加入'}${label}：${esc(name)}" title="${on?'移出':'加入'}${label}：${esc(name)}" ${(stock?swBlocked:watchBlocked)||!key?'disabled':''}><svg viewBox="0 0 20 20" aria-hidden="true"><path d="m10 2 2.4 4.9 5.4.8-3.9 3.8.9 5.4-4.8-2.6-4.8 2.6.9-5.4L2.2 7.7l5.4-.8Z"/></svg></button>`;}
function toggleWatch(key){if(key?.startsWith('s:'))return toggleStockWatch(key);if(watchBlocked||!key)return;if(!watchKeys.includes(key)&&!catalog?.has(key))return;const next=watchKeys.includes(key)?watchKeys.filter(k=>k!==key):[...watchKeys,key];try{if(localStorage.getItem(WATCH_STORAGE)!==watchExpected){loadWatch();renderBoards();notify('另一窗口更新了行业关注，已载入最新名单，请重新操作。');return;}const raw=JSON.stringify({version:1,keys:next});if(watchExpected!==null)localStorage.setItem(WATCH_STORAGE+'-previous',watchExpected);localStorage.setItem(WATCH_STORAGE,raw);watchExpected=raw;watchKeys=next;renderBoards();}catch(e){watchBlocked=true;renderBoards();notify('行业关注未保存，原名单保持不变。');}}
function loadStockWatch(){try{const raw=localStorage.getItem(SW_STORAGE);swExpected=raw;const d=raw===null?{version:1,keys:[]}:JSON.parse(raw);if(d.version!==1||!Array.isArray(d.keys)||!d.keys.every(k=>typeof k==='string'&&/^s:[A-Za-z0-9.]+$/.test(k)))throw Error('format');swKeys=[...new Set(d.keys)];swBlocked=false;}catch(e){swBlocked=true;notify('个股自选存档不可读，原记录保留。');}}
function toggleStockWatch(key){if(swBlocked||(!swKeys.includes(key)&&!catalog.has(key)))return;try{if(localStorage.getItem(SW_STORAGE)!==swExpected){loadStockWatch();refreshStocks();notify('个股自选已在另一窗口更新，请重新操作。');return;}const next=swKeys.includes(key)?swKeys.filter(k=>k!==key):[...swKeys,key],raw=JSON.stringify({version:1,keys:next});if(swExpected!==null)localStorage.setItem(SW_STORAGE+'-previous',swExpected);localStorage.setItem(SW_STORAGE,raw);swKeys=next;swExpected=raw;if(stockMode==='watchlist')refreshStocks();else renderStocks();}catch(e){swBlocked=true;notify('个股自选未保存，原名单保留。');}}
// Manual categories are local lists of existing identities, never synthetic indices.
// Separate storage: no migration of watchlists. Keep the previous raw record before saving.
const CUSTOM_STORAGE=IS_CONCEPT?'concept-custom-lists-v1':'industry-custom-lists-v1';
let customLists={b:[],s:[]},customExpected=null,customBlocked=false,listEditor=null,listDraft=null;
const customMode=g=>'custom:'+g.id;
function customCategory(kind,mode=kind==='b'?S.group:stockMode){return customLists[kind].find(g=>customMode(g)===mode)||null;}
function customTabId(kind,g){return 'custom-tab-'+kind+'-'+g.id;}
function customListName(name){return name.normalize('NFKC').toLocaleLowerCase();}
function loadCustomLists(){try{const raw=localStorage.getItem(CUSTOM_STORAGE),d=raw===null?{version:1,boards:[],stocks:[]}:JSON.parse(raw),ids=new Set();if(d.version!==1)throw Error('format');for(const [kind,field] of [['b','boards'],['s','stocks']]){if(!Array.isArray(d[field]))throw Error('format');const names=new Set();for(const g of d[field]){if(!g||typeof g.id!=='string'||!/^list-[a-zA-Z0-9-]+$/.test(g.id)||ids.has(g.id)||typeof g.name!=='string'||g.name!==g.name.trim()||!g.name||[...g.name].length>24||names.has(customListName(g.name))||!Array.isArray(g.keys)||new Set(g.keys).size!==g.keys.length||g.keys.some(k=>typeof k!=='string'||!new RegExp('^'+kind+':[A-Za-z0-9.]+$').test(k)))throw Error('format');ids.add(g.id);names.add(customListName(g.name));}}customLists={b:d.boards,s:d.stocks};customExpected=raw;customBlocked=false;}catch(e){customBlocked=true;notify('自定义分类存档不可读，原记录保留，不覆盖。');}for(const kind of ['b','s'])$('custom-list-add-'+kind).disabled=customBlocked;}
function revealListTab(kind,button){if(!button)return;const root=$(kind==='b'?'boards-title':'stocks-title'),r=button.getBoundingClientRect(),n=root.getBoundingClientRect();if(r.left<n.left)root.scrollLeft-=n.left-r.left;else if(r.right>n.right)root.scrollLeft+=r.right-n.right;}
function syncCustomTabs(kind){const root=$(kind==='b'?'boards-title':'stocks-title'),groups=customLists[kind];root.classList.toggle('has-custom-lists',groups.length>0);for(const old of root.querySelectorAll('[data-custom-list]'))if(!groups.some(g=>g.id===old.dataset.customList))old.remove();for(const g of groups){let b=$(customTabId(kind,g));if(!b){b=document.createElement('button');b.id=customTabId(kind,g);b.setAttribute('role','tab');b.setAttribute('aria-controls',kind==='b'?'boards-scroll':'stocks-scroll');b.dataset.customList=g.id;b.dataset[kind==='b'?'group':'stockMode']=customMode(g);root.append(b);}b.innerHTML='<span class="tab-label">'+esc(g.name)+'</span> <span class="tab-count">'+g.keys.length+'</span>';b.title=g.name+' · 手工名单；通过右侧＋编辑，或在此按F2／右键';const active=(kind==='b'?S.group:stockMode)===customMode(g);b.setAttribute('aria-selected',String(active));b.tabIndex=active?0:-1;}}
function listAddButton(kind){return '<button id="custom-list-add-'+kind+'" class="list-add-button" aria-label="新建'+(kind==='b'?'自选板块分类':'自定义成分分类')+'" title="新建'+(kind==='b'?'自选板块分类':'自定义成分分类')+'；也可编辑已有分类" aria-haspopup="dialog" aria-expanded="false" aria-controls="custom-list-editor" disabled><svg viewBox="0 0 12 12" aria-hidden="true"><path d="M6 1v10M1 6h10"/></svg></button>';}
function listEditorError(text){$('custom-list-error').textContent=text;$('custom-list-error').hidden=!text;}
function positionListEditor(){if(!listEditor?.matches(':popover-open')||!listDraft)return;const r=$('custom-list-add-'+listDraft.kind).getBoundingClientRect(),box=listEditor.getBoundingClientRect();listEditor.style.left=Math.max(10,Math.min(innerWidth-box.width-10,r.right-box.width))+'px';listEditor.style.top=Math.max(10,Math.min(innerHeight-box.height-10,r.top-box.height-6>=10?r.top-box.height-6:r.bottom+6))+'px';}
function renderListPicked(){if(!listDraft)return;const keys=[...listDraft.keys];$('custom-list-picked-count').textContent='已选 '+keys.length+(keys.length>60?' · 下方显示前60项，可搜索定位其余成员':'');$('custom-list-picked').innerHTML=keys.slice(0,60).map(key=>'<button type="button" data-remove-member="'+esc(key)+'" title="移除 '+esc(catalog.get(key)?.name||key.slice(2))+'" aria-label="移除成员：'+esc(catalog.get(key)?.name||key.slice(2))+'">'+esc(catalog.get(key)?.name||key.slice(2))+'<svg viewBox="0 0 12 12" aria-hidden="true"><path d="m3 3 6 6m0-6-6 6"/></svg></button>').join('');}
function renderListChoices(){if(!listDraft)return;const q=$('custom-list-search').value.trim(),found=listDraft.choices.map((e,i)=>({e,i,score:q?searchEntityScore(e,q):0})).filter(x=>x.score>=0).sort((a,b)=>b.score-a.score||a.i-b.i),shown=found.slice(0,60);$('custom-list-result-note').textContent='匹配 '+found.length+' 项'+(found.length>60?' · 先显示60项，请搜索缩小范围':'');$('custom-list-results').innerHTML=shown.length?shown.map(({e})=>'<label><input type="checkbox" data-list-member="'+esc(e.key)+'" '+(listDraft.keys.has(e.key)?'checked':'')+'><span>'+esc(e.name)+'<small>'+esc(e.code)+'</small></span></label>').join(''):'<p class="custom-list-no-results">没有匹配项，可输入名称、代码或首字母。</p>';}
function prepareListDraft(kind,id=''){const g=customLists[kind].find(g=>g.id===id);listDraft={kind,id:g?.id||'',baseRaw:customExpected,keys:new Set(g?.keys||[])};const choices=[...catalog.values()].filter(e=>e.key.startsWith(kind+':'));for(const key of listDraft.keys)if(!catalog.has(key))choices.push({key,code:key.slice(2),name:key.slice(2)+'（数据未提供）'});listDraft.choices=choices.sort((a,b)=>Number(listDraft.keys.has(b.key))-Number(listDraft.keys.has(a.key)));$('custom-list-name').value=g?.name||'';$('custom-list-search').value='';$('custom-list-editor-title').textContent=(g?'编辑':'新建')+(kind==='b'?'自选板块分类':'自定义成分分类');$('custom-list-select').value=g?.id||'';$('custom-list-hint').textContent=kind==='b'?'手工归类现有板块，不改变跟踪资格或行业排名。':'当前手工成员固定用于历史比较，不代表当时成员；区间沿用中列，不合成组合K线／AMV。';listEditorError('');renderListPicked();renderListChoices();}
function openListEditor(kind,id=''){if(!catalog||customBlocked){notify('自定义分类存档不可写，原记录保留。');return;}if(listEditor.matches(':popover-open'))listEditor.hidePopover();$('custom-list-select').innerHTML='<option value="">新建分类</option>'+customLists[kind].map(g=>'<option value="'+g.id+'">编辑：'+esc(g.name)+'</option>').join('');prepareListDraft(kind,id);listEditor.showPopover();$('custom-list-add-'+kind).setAttribute('aria-expanded','true');positionListEditor();$('custom-list-name').focus({preventScroll:true});}
function saveListDraft(){if(!listDraft)return;const draft=listDraft,name=$('custom-list-name').value.trim(),reserved=draft.kind==='b'?TABS.map(x=>x[1]):['成分','自选'];if(!name||[...name].length>24){listEditorError('请填写1—24字的分类名称。');$('custom-list-name').focus();return;}if(reserved.some(n=>customListName(n)===customListName(name))||customLists[draft.kind].some(g=>g.id!==draft.id&&customListName(g.name)===customListName(name))){listEditorError('这个名称已被使用，请换一个名称。');return;}const next=JSON.parse(JSON.stringify(customLists)),g={id:draft.id||'list-'+crypto.randomUUID(),name,keys:[...draft.keys]},at=next[draft.kind].findIndex(x=>x.id===g.id);if(at>=0)next[draft.kind][at]=g;else next[draft.kind].push(g);try{if(customBlocked||draft.baseRaw!==customExpected||localStorage.getItem(CUSTOM_STORAGE)!==draft.baseRaw){listEditorError('分类已在另一窗口更新。本次未覆盖；请关闭后刷新，再重新编辑。');return;}const raw=JSON.stringify({version:1,boards:next.b,stocks:next.s});if(customExpected!==null)localStorage.setItem(CUSTOM_STORAGE+'-previous',customExpected);localStorage.setItem(CUSTOM_STORAGE,raw);customExpected=raw;customLists=next;}catch(e){listEditorError('分类未能保存，原记录和本次草稿均保留；请检查浏览器存储后重试。');return;}listEditor.hidePopover();if(draft.kind==='b')openGroup(customMode(g));else{stockMode=customMode(g);stocks=null;renderStocks();refreshStocks();}const button=$(customTabId(draft.kind,g));button?.focus({preventScroll:true});revealListTab(draft.kind,button);}
function mountCustomLists(){listEditor=document.createElement('section');listEditor.id='custom-list-editor';listEditor.className='custom-list-editor';listEditor.setAttribute('popover','auto');listEditor.setAttribute('role','dialog');listEditor.setAttribute('aria-labelledby','custom-list-editor-title');listEditor.innerHTML='<div class="custom-list-heading"><h3 id="custom-list-editor-title">新建分类</h3><button id="custom-list-close" type="button" aria-label="关闭，不保存"><svg viewBox="0 0 12 12" aria-hidden="true"><path d="m3 3 6 6m0-6-6 6"/></svg></button></div><label class="custom-list-field">分类<select id="custom-list-select" aria-label="新建或编辑分类"></select></label><label class="custom-list-field">名称<input id="custom-list-name" maxlength="48" placeholder="为这组名单命名，最多24字" autocomplete="off"></label><div id="custom-list-picked-count"></div><div id="custom-list-picked" class="custom-list-picked"></div><label class="custom-list-field">添加成员<input id="custom-list-search" type="search" placeholder="搜索名称、代码、首字母" autocomplete="off"></label><div id="custom-list-result-note"></div><div id="custom-list-results" class="custom-list-results"></div><p id="custom-list-hint"></p><p id="custom-list-error" role="alert" hidden></p><div class="custom-list-actions"><span>保存后生效，关闭不改动原分类</span><button type="button" id="custom-list-cancel">取消</button><button type="button" id="custom-list-save">保存分类</button></div>';document.body.append(listEditor);for(const kind of ['b','s'])$('custom-list-add-'+kind).onclick=()=>openListEditor(kind);$('custom-list-select').onchange=e=>{if(listDraft)prepareListDraft(listDraft.kind,e.target.value);};$('custom-list-search').oninput=renderListChoices;$('custom-list-save').onclick=saveListDraft;for(const id of ['custom-list-close','custom-list-cancel'])$(id).onclick=()=>{const kind=listDraft?.kind;listEditor.hidePopover();if(kind)$('custom-list-add-'+kind).focus({preventScroll:true});};$('custom-list-results').onchange=e=>{const key=e.target.dataset.listMember;if(!key||!listDraft)return;if(e.target.checked)listDraft.keys.add(key);else listDraft.keys.delete(key);renderListPicked();};$('custom-list-picked').onclick=e=>{const b=e.target.closest('[data-remove-member]');if(!b||!listDraft)return;const key=b.dataset.removeMember;listDraft.keys.delete(key);renderListPicked();const input=$('custom-list-results').querySelector('[data-list-member="'+CSS.escape(key)+'"]');if(input)input.checked=false;$('custom-list-search').focus({preventScroll:true});};listEditor.addEventListener('toggle',()=>{const open=listEditor.matches(':popover-open');for(const kind of ['b','s'])$('custom-list-add-'+kind).setAttribute('aria-expanded',String(open&&listDraft?.kind===kind));if(!open)listDraft=null;});listEditor.addEventListener('keydown',e=>{if(e.key==='Escape'){e.preventDefault();e.stopPropagation();$('custom-list-cancel').click();}});window.addEventListener('resize',positionListEditor);for(const kind of ['b','s']){const root=$(kind==='b'?'boards-title':'stocks-title');const edit=e=>{const b=e.target.closest('[data-custom-list]');if(!b)return;e.preventDefault();openListEditor(kind,b.dataset.customList);};root.addEventListener('contextmenu',edit);root.addEventListener('keydown',e=>{if(e.key==='F2')edit(e);});root.addEventListener('wheel',e=>{if(e.ctrlKey||e.metaKey||e.deltaX||!e.deltaY)return;const left=root.scrollLeft;root.scrollLeft+=e.deltaY;if(root.scrollLeft!==left)e.preventDefault();},{passive:false});}}
function loadTableView(){for(const [profile,keys] of Object.entries(defaults)){tableView.orders[profile]??=[...keys];tableView.sorts[profile]??={...defaultSorts[profile]};}try{const raw=localStorage.getItem(VIEW_STORAGE);viewExpected=raw;if(raw){const d=JSON.parse(raw);if(d.version!==1||!['rank','performance','activity',...Object.keys(observationProfiles).filter(k=>observationProfiles[k].kind==='b')].includes(d.category)||!d.orders||!d.sorts)throw Error('format');d.stockCategory??='stock';if(!['stock','stockActivity',...Object.keys(observationProfiles).filter(k=>observationProfiles[k].kind==='s')].includes(d.stockCategory))throw Error('format');for(const k of Object.keys(defaults)){if(['activity','stockActivity',...Object.keys(observationProfiles)].includes(k)&&d.orders[k]===undefined&&d.sorts[k]===undefined){d.orders[k]=[...defaults[k]];d.sorts[k]={...defaultSorts[k]};}const a=d.orders[k],s=d.sorts[k],legacy=['rank','performance'].includes(k)&&Array.isArray(a)&&a.includes('status'),clean=Array.isArray(a)?a.filter(x=>x!=='status'):[];if(!Array.isArray(a)||new Set(a).size!==a.length||clean.length!==defaults[k].length||a.some(x=>!defaults[k].includes(x)&&!(legacy&&x==='status'))||!s||!['name',...a].includes(s.key)||![1,-1].includes(s.dir))throw Error('format');d.orders[k]=clean;if(s.key==='status')d.sorts[k]={key:defaults[k][0],dir:-1};}const pins=d.pins===undefined?JSON.parse(JSON.stringify(defaultPins)):d.pins;if(!pins||typeof pins!=='object')throw Error('format');for(const kind of ['b','s']){const current=kind==='b'?d.category:d.stockCategory;if(!Array.isArray(pins[kind])||!pins[kind].length||new Set(pins[kind]).size!==pins[kind].length||pins[kind].some(profile=>!metricProfile(kind,profile)))throw Error('format');if(d.pins===undefined&&!pins[kind].includes(current))pins[kind].push(current);else if(!pins[kind].includes(current)){if(kind==='b')d.category=pins[kind][0];else d.stockCategory=pins[kind][0];}}tableView={category:d.category,stockCategory:d.stockCategory,pins,orders:d.orders,sorts:d.sorts};}}catch(e){viewBlocked=true;notify('列设置不可读，原记录保留；本次使用默认布局。');}S.boardSort=tableView.sorts[tableView.category];S.stockSort=tableView.sorts[tableView.stockCategory];}
function saveTableView(){if(viewBlocked)return;try{if(localStorage.getItem(VIEW_STORAGE)!==viewExpected){viewBlocked=true;notify('另一窗口修改了列设置，本次不覆盖；刷新可载入。');return;}const raw=JSON.stringify({version:1,...tableView});if(viewExpected!==null)localStorage.setItem(VIEW_STORAGE+'-previous',viewExpected);localStorage.setItem(VIEW_STORAGE,raw);viewExpected=raw;}catch(e){viewBlocked=true;notify('列设置未保存，本次操作仍有效。');}}
function resolve(w){const cal=meta.calendar,end=w.end==='latest'?meta.asof:w.end;let j=cal.indexOf(end);if(j<0)throw Error('结束日不在现有交易日历内');let i;
 if(w.mode==='custom'){i=w.end==='latest'&&Number.isInteger(w.days)?j-w.days+1:cal.indexOf(w.start);if(i<0||i>j)throw Error('起止日期无效或历史长度不足');}
 else if(w.preset==='wave'){const batch=meta.batches.filter(b=>b.start<=end).sort((a,b)=>b.start.localeCompare(a.start))[0];if(!batch||end<meta.stateStart)throw Error('该历史日期没有已确认批次，请用固定周期或手选区间');i=cal.indexOf(batch.start);}
 else{i=j-(w.preset==='daily'?1:Number(w.preset))+1;if(!Number.isFinite(i)||i<0)throw Error('这段历史不足所选交易日数，请缩短区间');}
 return {start:cal[i],end,days:j-i+1};}
const boardWindow=()=>S.windows[S.boardKey]||S.market;
function safeResolve(w){try{return resolve(w);}catch(e){return null;}}
function controls(id,label){return `<section class="range-panel" id="${id}-range"><div class="range-heading"><h2 id="${id}-title">${label}</h2><button id="${id==='board'?'follow-market':'link-market'}" data-link aria-label="区间联动" aria-pressed="false" title="区间联动"><svg viewBox="0 0 20 20" aria-hidden="true"><path d="m8 12 4-4M7 13l-1 1a3 3 0 0 1-4-4l3-3a3 3 0 0 1 4 0m2 6a3 3 0 0 0 4 0l3-3a3 3 0 0 0-4-4l-1 1"/></svg><span>区间联动</span></button></div><div class="range-toolbar" role="group" aria-label="${label}观察周期"><div class="range-presets">${presets.map(([k,n])=>`<button data-window="${id}" data-preset="${k}" aria-pressed="false">${n}</button>`).join('')}</div><div class="range-dates"><label for="${id}-end" class="observation-label">观察日</label><input id="${id}-end" type="date" aria-label="${label}观察日"><span id="${id}-caption" class="range-days sr-only" title="选区包含的交易日数"></span><button data-latest="${id}" aria-label="回到最新数据日" title="回到数据中最新的交易日，并跟随新数据；不代表今日实时数据">最新</button></div></div><div class="range-plot"><div id="${id}-readout" class="amv-readout" aria-live="off"></div><canvas id="${id}-range-chart" tabindex="0" aria-label="${label}曲线，日期输入亦可精确设置选区" title="左键平移 · 右键选区 · 中键单击设观察日 · 滚轮缩放；金色实线是观察日，灰色虚线是光标，青线是MA10；左上读数为单日AMV涨跌，非区间累计"></canvas></div><div class="range-status" id="${id}-status" role="status"></div></section>`;}
function mountSplitters(main, panels){
 const storage='oneview-lite-column-widths-v1',minimum=[220,220,380],media=matchMedia('(min-width:1000px)');
 const defaults=[20,20,60];
 let shares=defaults;
 try{const saved=JSON.parse(localStorage.getItem(storage));if(Array.isArray(saved)&&saved.length===3&&saved.every(x=>Number.isFinite(x)&&x>0)&&saved.join()!=='29,29,42')shares=saved;}catch(e){}
 const persist=()=>{try{localStorage.setItem(storage,JSON.stringify(shares));}catch(e){}};
 const apply=()=>shares.forEach((value,i)=>main.style.setProperty('--lite-width-'+i,value+'fr'));
 const widths=()=>panels.map(p=>p.getBoundingClientRect().width);
 const handles=[];
 const update=()=>{
  if(!media.matches)return;
  const current=widths();handles.forEach((handle,i)=>{
   const total=current[i]+current[i+1];if(total<=0)return;
   const percent=x=>String(Math.round(100*x/total));
   handle.setAttribute('aria-valuenow',percent(current[i]));
   handle.setAttribute('aria-valuemin',percent(minimum[i]));
   handle.setAttribute('aria-valuemax',percent(total-minimum[i+1]));
  });
 };
 const resize=(i,current,delta)=>{
  const total=current[i]+current[i+1],first=Math.min(total-minimum[i+1],Math.max(minimum[i],current[i]+delta));
  if(first<=0||total-first<=0||total<minimum[i]+minimum[i+1])return;
  shares=current.slice();shares[i]=first;shares[i+1]=total-first;apply();update();
 };
 const reset=()=>{shares=defaults;apply();persist();update();};
 ['板块与成分分栏','成分与K线分栏'].forEach((label,i)=>{
  const handle=document.createElement('div');handle.className='column-divider';handle.tabIndex=0;
  handle.setAttribute('role','separator');handle.setAttribute('aria-orientation','vertical');handle.setAttribute('aria-label',label);
  handle.title=label+'：拖动调整宽度，双击恢复默认';panels[i].after(handle);handles.push(handle);
  let drag=null;
  handle.addEventListener('pointerdown',e=>{if(e.button!==0||drag)return;drag={id:e.pointerId,x:e.clientX,widths:widths()};handle.setPointerCapture(e.pointerId);main.classList.add('is-resizing');e.preventDefault();handle.focus({preventScroll:true});});
  handle.addEventListener('pointermove',e=>{if(drag?.id===e.pointerId)resize(i,drag.widths,e.clientX-drag.x);});
  handle.addEventListener('lostpointercapture',()=>{if(drag){drag=null;main.classList.remove('is-resizing');persist();}});
  handle.addEventListener('dblclick',reset);
  handle.addEventListener('keydown',e=>{if(!['ArrowLeft','ArrowRight','Home'].includes(e.key))return;e.preventDefault();if(e.key==='Home'){reset();return;}resize(i,widths(),(e.key==='ArrowLeft'?-1:1)*(e.shiftKey?48:16));persist();});
 });
 apply();new ResizeObserver(update).observe(main);update();
}
function mountStockReverse(){
 $('back-board').insertAdjacentHTML('afterend','<button id="stock-reverse-action" type="button" aria-expanded="false" aria-controls="stock-reverse-panel" hidden>个股反查</button>');
 $('boards-scroll').insertAdjacentHTML('afterend',`<section id="stock-reverse-panel" aria-labelledby="stock-reverse-title" hidden>
  <div class="reverse-heading"><div><h2 id="stock-reverse-title" tabindex="-1">关联板块</h2><p id="stock-reverse-subtitle"></p></div><button id="stock-reverse-exit" type="button">退出反查</button></div>
  <div class="reverse-status"><p id="stock-reverse-status" role="status"></p><button id="stock-reverse-retry" type="button" hidden>重试</button></div>
  <div class="table-scroll" id="stock-reverse-scroll" hidden><table id="stock-reverse-table" aria-labelledby="stock-reverse-title"><thead><tr><th scope="col">${BOARD_LABEL}</th><th scope="col" aria-sort="descending">30日相似度</th></tr></thead><tbody></tbody></table></div>
 </section>`);
 $('stocks-scroll').insertAdjacentHTML('beforebegin','<button id="reverse-stock-pin" type="button" hidden><span>锁定个股</span><strong></strong><small></small></button>');
 $('stock-reverse-action').onclick=()=>stockReverse?exitStockReverse(true):startStockReverse(S.chartKey,true);
 $('stock-reverse-exit').onclick=()=>exitStockReverse();
 $('stock-reverse-retry').onclick=()=>loadStockReverse(true);
 $('reverse-stock-pin').onclick=()=>{if(stockReverse)showChart(stockReverse.anchor.key);};
 $('stock-reverse-table').onclick=event=>{
  const row=event.target.closest('tr[data-reverse-board]');if(!stockReverse||!row)return;
  if(stockMode!=='members'){stockMode='members';stocks=null;renderStocks();}
  selectBoard(row.dataset.reverseBoard);
 };
}
function syncStockReverseControls(){
 const reverse=stockReverse,active=!!reverse,action=$('stock-reverse-action'),pin=$('reverse-stock-pin');
 action.hidden=!active&&!S.chartKey?.startsWith('s:');
 action.textContent=active?'退出反查':'个股反查';action.setAttribute('aria-expanded',String(active));
 pin.hidden=!active;
 if(active){
  const {key,name,code}=reverse.anchor;
  pin.querySelector('strong').textContent=name;pin.querySelector('small').textContent=code;
  pin.title='查看锁定个股 '+name;pin.setAttribute('aria-current',String(S.chartKey===key));
 }
}
function markReverseBoard(){
 if(!stockReverse)return;
 for(const row of $('stock-reverse-table').tBodies[0].rows){
  const selected=row.dataset.reverseBoard===S.boardKey;
  row.classList.toggle('selected',selected);row.querySelector('button').setAttribute('aria-current',String(selected));
 }
}
function renderStockReverse(){
 const panel=$('stock-reverse-panel'),reverse=stockReverse;
 panel.hidden=!reverse;panel.parentElement.toggleAttribute('data-reverse-open',!!reverse);
 syncStockReverseControls();if(!reverse)return;
 const view=reverse.view,items=view?.items||[];
 $('stock-reverse-subtitle').textContent=reverse.anchor.name+(view?' · '+view.date:'');
 let message=view?.error||'正在读取关联板块…';
 if(view?.items){
  const count=items.length;
  message=view.membersKnown?(count?'共 '+count+' 个关联'+BOARD_LABEL:'该观察日没有关联'+BOARD_LABEL):'该观察日的板块归属尚未核定'+(count?'，已知 '+count+' 个关联'+BOARD_LABEL:'');
 }
 $('stock-reverse-status').textContent=message;
 $('stock-reverse-retry').hidden=!view?.error||view.snapshotChanged;
 $('stock-reverse-scroll').hidden=!items.length;
 $('stock-reverse-table').tBodies[0].innerHTML=items.map(({key,name,similarity30})=>`<tr data-reverse-board="${esc(key)}"><td><button type="button" title="${esc(name)}">${esc(name)}</button></td><td title="${similarity30===null?'30日相似度暂无数据':''}">${fmt(similarity30,1)}</td></tr>`).join('');
 markReverseBoard();
}
async function loadStockReverse(retry=false){
 const reverse=stockReverse;if(!reverse||!meta)return;
 const {key}=reverse.anchor,snapshot=meta.snapshotId,date=resolve(S.market).end;
 const identity=JSON.stringify([snapshot,key,date]);
 if(!retry&&reverse.view?.identity===identity)return;
 tasks.stockReverse?.abort();
 const view={identity,date,items:null},cached=reverseCache.get(identity);
 reverse.view=view;
 if(cached&&!retry){Object.assign(view,cached);renderStockReverse();return;}
 renderStockReverse();
 try{
  const value=await api('stock-reverse',{key,date},'stockReverse');
  if(stockReverse!==reverse||reverse.view!==view)return;
  if(value.key!==key||value.date!==date||value.snapshot!==snapshot||value.window!==30||value.method!=='multicomponent-bounded-trial'||typeof value.membersKnown!=='boolean'||!Array.isArray(value.items))throw Error('关联板块与当前快照不一致');
  const seen=new Set(),items=value.items.map(item=>{
   const entity=catalog.get(item.key),score=item.similarity30;
   if(!entity||!entity.key.startsWith('b:')||entity.code!==item.code||entity.name!==item.name||seen.has(entity.key)||(score!==null&&(!valid(score)||score<0||score>100)))throw Error('关联板块数据不一致');
   seen.add(entity.key);return {...entity,similarity30:score,tie:item.tie};
  });
  items.sort((a,b)=>(b.similarity30??-Infinity)-(a.similarity30??-Infinity)||tieOrder(b,'similarity30')-tieOrder(a,'similarity30')||a.key.localeCompare(b.key));
  const result={membersKnown:value.membersKnown,items};reverseCache.set(identity,result);
  if(reverseCache.size>32)reverseCache.delete(reverseCache.keys().next().value);
  Object.assign(view,result);renderStockReverse();
 }catch(error){
  if(stockReverse!==reverse||reverse.view!==view||error.name==='AbortError')return;
  view.snapshotChanged=error.status===409;
  view.error=view.snapshotChanged?'数据版本已更新，刷新页面后再反查':'关联板块未能读取';renderStockReverse();
 }
}
function startStockReverse(key,focus=false){
 if(stockReverse||!key?.startsWith('s:'))return;
 const anchor=catalog?.get(key);if(!anchor)return;
 beginNavigation();cancelMetrics(activityRead.b);cancelMetrics(observationRead.b);
 stockReverse={anchor,view:null};loadStockReverse();
 if(focus)$('stock-reverse-title').focus();
}
function exitStockReverse(fromChart=false){
 if(!stockReverse)return;
 stockReverse=null;tasks.stockReverse?.abort();renderStockReverse();renderBoards();
 const action=$('stock-reverse-action');
 (fromChart&&!action.hidden?action:$('boards-title').querySelector('[aria-selected="true"]'))?.focus({preventScroll:true});
}
let stockExportDraft=null;
function mountStockExport(){
 $('theme-toggle').insertAdjacentHTML('beforebegin',`<button id="stock-export-action" type="button" aria-haspopup="dialog" aria-controls="stock-export-dialog" aria-label="导出名单" title="导出名单 · EBK / TXT" disabled>
  <svg viewBox="0 0 20 20" aria-hidden="true"><path d="M10 2v10M6 8l4 4 4-4M3 12v4a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1v-4"/></svg><span>导出名单</span></button>`);
 document.body.insertAdjacentHTML('beforeend',`<dialog id="stock-export-dialog" aria-labelledby="stock-export-title">
  <div class="stock-export-heading"><h2 id="stock-export-title">导出股票名单</h2><button id="stock-export-close" type="button">关闭</button></div>
  <div class="stock-export-sources">${[['stock','当前股票名单','股票'],['board',BOARD_LABEL+'成分',BOARD_LABEL]].map(([kind,label,term])=>`
   <fieldset data-export-source="${kind}"><legend>${label}</legend><p id="stock-export-${kind}-context"></p>
    <input type="search" aria-label="筛选${term}" placeholder="名称／代码／首字母" autocomplete="off" ${kind==='stock'?'autofocus':''}>
    <div class="stock-export-choices"></div><div class="stock-export-selection"><button type="button" data-export-all>全选筛选结果</button><button type="button" data-export-clear>清空</button></div>
   </fieldset>`).join('')}</div>
  <p class="stock-export-count" id="stock-export-count" aria-live="polite"></p>
  <p class="stock-export-status" id="stock-export-status" role="status"></p>
  <div class="stock-export-actions"><button type="button" data-export-format="ebk">通达信 EBK</button><button type="button" data-export-format="txt">文本 TXT</button></div>
 </dialog>`);
 const dialog=$('stock-export-dialog');
 $('stock-export-action').onclick=openStockExport;$('stock-export-close').onclick=closeStockExport;
 dialog.addEventListener('cancel',event=>{event.preventDefault();closeStockExport();});
 for(const section of dialog.querySelectorAll('[data-export-source]')){
  const kind=section.dataset.exportSource,search=section.querySelector('input[type=search]');
  search.oninput=()=>renderStockExportChoices(section,true);
  section.onchange=event=>{
   const box=event.target.closest('input[data-export-key]');if(!box||!stockExportDraft)return;
   const chosen=stockExportDraft[kind].selected;
   if(box.checked)chosen.add(box.dataset.exportKey);else chosen.delete(box.dataset.exportKey);
   updateStockExportControls();
  };
  section.querySelector('[data-export-all]').onclick=()=>{
   for(const box of section.querySelectorAll('input[data-export-key]'))stockExportDraft[kind].selected.add(box.dataset.exportKey);
   renderStockExportChoices(section);
  };
  section.querySelector('[data-export-clear]').onclick=()=>{stockExportDraft[kind].selected.clear();renderStockExportChoices(section);};
 }
 dialog.querySelector('.stock-export-actions').onclick=event=>{const button=event.target.closest('[data-export-format]');if(button)downloadStockExport(button.dataset.exportFormat);};
}
function openStockExport(){
 if(!meta||stockExportDraft)return;
 const date=resolve(S.market).end,stockDate=resolve(boardWindow()).end,selectedBoard=catalog.get(S.boardKey);
 const stocksReady=stocks?.kind===stockMode&&stocks.end===stockDate&&(stockMode!=='members'||stocks.key===S.boardKey);
 const candidates=boards?.end===date&&boards.stateKnown?boards.boards.filter(row=>row.inPool).map(row=>row.key):[];
 const byKey=keys=>[...new Set(keys)].map(key=>catalog.get(key)).filter(Boolean);
 stockExportDraft={date,stockDate,snapshot:meta.snapshotId,
  stock:{rows:stocksReady?byKey(sort(stocks.stocks,S.stockSort).map(row=>row.key)):[],selected:new Set(),empty:stocksReady?'当前名单没有股票':'当前股票名单尚未就绪'},
  board:{rows:byKey([S.boardKey,...candidates]),selected:new Set(),empty:'该观察日没有可选'+BOARD_LABEL}};
 $('stock-export-stock-context').textContent=[$('member-context').textContent,stocksReady?stockDate:''].filter(Boolean).join(' · ');
 $('stock-export-board-context').textContent=date+' · '+(selectedBoard?'当前及跟踪'+BOARD_LABEL:'跟踪'+BOARD_LABEL);
 $('stock-export-status').textContent='';
 const dialog=$('stock-export-dialog');
 for(const section of dialog.querySelectorAll('[data-export-source]')){section.querySelector('input[type=search]').value='';renderStockExportChoices(section,true);}
 dialog.showModal();
}
function renderStockExportChoices(section,resetScroll=false){
 const {rows,selected,empty}=stockExportDraft[section.dataset.exportSource],q=section.querySelector('input[type=search]').value.trim(),list=section.querySelector('.stock-export-choices');
 const matches=q?rows.filter(row=>searchEntityScore(row,q)>=0):rows;
 list.innerHTML=matches.length?matches.map(({key,name,code})=>`<label><input type="checkbox" data-export-key="${esc(key)}" ${selected.has(key)?'checked':''}><span>${esc(name)}</span><small>${esc(code)}</small></label>`).join(''):`<p>${esc(rows.length?'没有匹配结果':empty)}</p>`;
 if(resetScroll)list.scrollTop=0;updateStockExportControls();
}
function updateStockExportControls(){
 const draft=stockExportDraft;if(!draft)return;
 const dialog=$('stock-export-dialog'),stockCount=draft.stock.selected.size,boardCount=draft.board.selected.size;
 $('stock-export-count').textContent='已选 '+stockCount+' 只股票、'+boardCount+' 个'+BOARD_LABEL;
 for(const section of dialog.querySelectorAll('[data-export-source]')){
  section.disabled=!!draft.request;
  section.querySelector('[data-export-all]').disabled=!section.querySelector('input[data-export-key]:not(:checked)');
  section.querySelector('[data-export-clear]').disabled=!draft[section.dataset.exportSource].selected.size;
 }
 for(const button of dialog.querySelectorAll('[data-export-format]'))button.disabled=!!draft.request||draft.stale||!stockCount&&!boardCount;
}
function closeStockExport(){
 stockExportDraft?.request?.abort();stockExportDraft=null;
 if($('stock-export-dialog').open)$('stock-export-dialog').close();
}
function invalidateStockExport(){
 if(!stockExportDraft||stockExportDraft.date===resolve(S.market).end&&stockExportDraft.stockDate===resolve(boardWindow()).end)return;
 closeStockExport();notify('观察日已变更，请重新选择导出名单');
}
async function downloadStockExport(format){
 const draft=stockExportDraft;if(!draft||draft.request)return;
 const {date,snapshot,stock,board}=draft,status=$('stock-export-status');
 const request=draft.request=new AbortController();status.textContent='正在准备名单…';updateStockExportControls();
 try{
  const response=await fetch('/insights/api/stock-list-export',{method:'POST',headers:{'Content-Type':'application/json'},signal:request.signal,
   body:JSON.stringify({mode:PAGE_MODE,snapshot,date,format,stockKeys:[...stock.selected],boardKeys:[...board.selected]})});
  if(!response.ok){
   if(response.status===409){draft.stale=true;throw Error('数据版本已更新，请刷新页面后重新导出');}
   const data=await response.json().catch(()=>null);throw Error(data?.error||'股票名单未能导出');
  }
  if(!response.headers.get('Content-Disposition')?.startsWith('attachment'))throw Error('股票名单未能导出');
  const content=await response.blob();if(stockExportDraft!==draft)return;
  if(!content.size)throw Error('没有可导出的股票');
  const download=document.createElement('a'),url=URL.createObjectURL(content);download.href=url;
  download.download='OneChart-insights-'+date+'.'+format;download.click();setTimeout(()=>URL.revokeObjectURL(url),1000);
  const count=Number(response.headers.get('X-Stock-Count'));status.textContent=count>0?'已下载 '+count+' 只股票':'已下载股票名单';
 }catch(error){if(stockExportDraft===draft&&!request.signal.aborted)status.textContent=error instanceof TypeError?'暂时无法连接服务，请重试':error.message;}
 finally{if(stockExportDraft===draft){draft.request=null;updateStockExportControls();}}
}
function layout(){
 document.body.classList.add('history-mode');const main=document.querySelector('.three-column'),panel=document.querySelector('.board-panel'),middle=document.querySelector('.right-column'),right=document.querySelector('.center-column');
 const left=document.createElement('div');left.className='history-left';main.insertBefore(left,panel);left.innerHTML=controls('market','One-AMV · 全市场');left.append(panel);
 document.querySelector('.market-panel').remove();middle.insertAdjacentHTML('afterbegin',controls('board','选择行业'));main.append(middle,right);
 mountSplitters(main,[left,middle,right]);
 const heading=panel.querySelector('.panel-heading');heading.innerHTML='<div id="boards-title" class="board-tabs" role="tablist" aria-label="行业名单">'+TABS.map(([key,label])=>`<button id="tab-${key}" role="tab" data-group="${key}" aria-controls="boards-scroll" aria-selected="${key==='tracking'}" tabindex="${key==='tracking'?0:-1}"><span class="tab-label">${label}</span> <span id="${key}-count" class="tab-count">0</span></button>`).join('')+'</div>';
 document.querySelector('.board-controls').remove();$('advanced-filters').remove();$('filter-summary').remove();$('fold-unselected').remove();$('fold-exited').remove();$('boards-scroll').setAttribute('role','tabpanel');$('boards-scroll').setAttribute('aria-labelledby','tab-tracking');
 $('follow-market').insertAdjacentHTML('afterend','<span id="watch-current-slot"></span>');
 // Metric groups change columns above the table; list tabs stay at the panel bottom.
 heading.classList.add('list-footer');panel.append(heading);
 $('boards-scroll').insertAdjacentHTML('beforebegin','<div class="list-head"><div class="public-title"><div id="board-mode" class="board-mode-picker" role="group" aria-label="板块观察模式"><button type="button" data-board-mode="industry" aria-pressed="'+(!IS_CONCEPT)+'">行业</button><button type="button" data-board-mode="concept" aria-pressed="'+IS_CONCEPT+'">概念</button></div><span class="concept-beta" '+(IS_CONCEPT?'':'hidden')+'>Beta</span></div><nav class="metric-nav" id="board-metrics" aria-label="行业指标组，仅切换右侧指标列"><div class="metric-tabs" role="tablist" aria-label="行业指标组">'+metricButtons('b',['rank','performance','activity'],true)+'</div></nav></div>');
 heading.insertAdjacentHTML('beforeend',listAddButton('b'));
 document.querySelector('.stock-panel>.panel-heading').innerHTML='<div id="stocks-title" class="board-tabs" role="tablist" aria-label="股票名单"><button id="tab-members" data-stock-mode="members" role="tab" aria-controls="stocks-scroll" aria-selected="true">成分 <span id="stock-count" class="tab-count"></span></button><button id="tab-stock-watchlist" data-stock-mode="watchlist" role="tab" aria-controls="stocks-scroll" aria-selected="false" tabindex="-1">自选 <span id="stock-watch-count" class="tab-count">0</span></button></div>'+listAddButton('s');
 const stockHeading=document.querySelector('.stock-panel>.panel-heading');stockHeading.classList.add('list-footer');stockHeading.parentElement.append(stockHeading);
 $('stocks-scroll').insertAdjacentHTML('beforebegin','<div class="list-head"><div class="public-title">股票 · 品种排序</div><nav class="metric-nav" id="stock-metrics" aria-label="股票指标组，仅切换右侧指标列"><div class="metric-tabs" role="tablist" aria-label="股票指标组">'+metricButtons('s',['stock','stockActivity'],true)+'</div></nav></div>');
 $('stocks-scroll').setAttribute('role','tabpanel');
 const search=document.querySelector('.search-wrap');
 search.insertAdjacentHTML('afterbegin','<svg viewBox="0 0 20 20" aria-hidden="true"><circle cx="8.5" cy="8.5" r="5.5"/><path d="M12.5 12.5 17 17"/></svg>');
 document.querySelector('.chart-toolbar').append(search);
 document.querySelector('.topbar').remove();
 document.querySelector('.daily-only')?.remove();
 document.querySelector('.historybar').innerHTML='<span id="history-coverage"></span>';
 document.querySelector('.historybar').hidden=true;
 $('notice').textContent='选区仅比较表现，不重跑选股策略；右侧K线独立，光标联动不改变视野。';
 for(const list of [panel,document.querySelector('.stock-panel')])list.querySelector('.list-footer').insertAdjacentHTML('beforebegin','<div class="list-page-base" aria-hidden="true"></div>');
 mountStockReverse();
 window.IndustryTheme.mount();
 document.querySelector('.site-global-tools').insertAdjacentHTML('afterbegin',`<div class="snapshot-status">
  <span id="local-update-note" role="status"></span><button id="local-update-reload" hidden>刷新载入新收盘</button>
  <span id="snapshot-label" class="snapshot-compact">正在读取收盘结果…</span></div>`);
 mountStockExport();
 window.HistoryCalendar?.mount();mountCustomLists();
 $('local-update-reload').onclick=()=>{save();location.reload();};document.body.dataset.layoutReady='true';
}
function windowUI(id){const w=id==='market'?S.market:boardWindow(),r=safeResolve(w);if(!r)return;
 $(id+'-end').value=r.end;$(id+'-end').min=meta.calendar[0];$(id+'-end').max=meta.asof;
 document.querySelectorAll(`[data-window="${id}"]`).forEach(b=>b.setAttribute('aria-pressed',String(w.mode!=='custom'&&b.dataset.preset===w.preset)));
 $(id+'-caption').textContent=r.days+'日';$(id+'-caption').title=`统计区间 ${r.start}—${r.end}，${r.days}个交易日`;
 $(id+'-end').title=$(id+'-caption').title;
 const latest=document.querySelector(`[data-latest="${id}"]`);latest.setAttribute('aria-pressed',String(w.end==='latest'));latest.classList.toggle('active',w.end==='latest');
 const linked=!!S.boardKey&&!S.windows[S.boardKey];document.querySelectorAll('[data-link]').forEach(b=>{b.disabled=!S.boardKey;b.setAttribute('aria-pressed',String(linked));b.title=linked?'区间联动已接通：中列跟随左侧；点击断开':'区间联动未接通：点击让中列采用左侧区间';});
 (id==='market'?marketChart:boardChart)?.setSelection(r.start,r.end);
 if(id==='board'&&chart&&chart.observation().date!==r.end)chart.setObservation(r.end);
}
function setObservation(id,date,fit=true){if(!meta)return;const w=id==='market'?S.market:boardWindow(),r=resolve(w),cal=meta.calendar,latest=date==='latest',end=latest?meta.asof:cal.filter(d=>d<=date).at(-1);if(!date||!end||(!latest&&date>meta.asof)){notify('请选择数据范围内的观察日');windowUI(id);return;}let next={...w,end:latest?'latest':end};if(w.mode==='custom'){const j=cal.indexOf(end),i=j-r.days+1;if(i<0){notify('该观察日前的历史不足原区间长度，请先缩短周期');windowUI(id);return;}next={mode:'custom',start:cal[i],end:latest?'latest':end,days:r.days};}applyWindow(id,next,fit);}
function applyWindow(id,w,fit=true){try{resolve(w);}catch(e){notify(e.message);windowUI(id);return;}beginNavigation();
 if(id==='market'){S.market=w;windowUI('market');if(fit)marketChart.fit(resolve(w));loadStockReverse();refreshBoards();if(!S.windows[S.boardKey]){windowUI('board');if(fit)boardChart.fit(resolve(w));refreshStocks();}}
 else{if(!S.boardKey)return;S.windows[S.boardKey]=w;windowUI('board');if(fit)boardChart.fit(resolve(w));refreshStocks();}invalidateStockExport();save();}
function toggleLink(){if(!meta||!S.boardKey)return;const independent=!!S.windows[S.boardKey];if(independent)delete S.windows[S.boardKey];else{const w=boardWindow(),r=resolve(w);S.windows[S.boardKey]={...w,start:r.start,end:r.end};}windowUI('market');windowUI('board');if(independent){boardChart.fit(resolve(S.market));refreshStocks();}invalidateStockExport();save();}
class RangeChart{
 constructor(id){this.id=id;this.el=$(id+'-range-chart');this.points=new Map();this.ma10=new Map();this.dailyChange=new Map();this.start=0;this.end=0;this.selection=null;this.observation=null;this.hover=null;this.drag=null;
  const c=this.el;c.addEventListener('contextmenu',e=>e.preventDefault());
  c.addEventListener('mousedown',e=>{if(e.button===1)e.preventDefault();});c.addEventListener('auxclick',e=>{if(e.button===1)e.preventDefault();});
  c.addEventListener('pointerdown',e=>{if(e.button===1&&meta){e.preventDefault();this.middle={x:e.clientX,y:e.clientY,index:this.at(e.clientX-c.getBoundingClientRect().left)};c.setPointerCapture(e.pointerId);}});
  c.addEventListener('pointerup',e=>{if(e.button!==1||!this.middle)return;const m=this.middle;this.middle=null;if(Math.hypot(e.clientX-m.x,e.clientY-m.y)<5)setObservation(id,meta.calendar[m.index],false);});
  c.addEventListener('pointerdown',e=>{if(!meta||![0,2].includes(e.button))return;e.preventDefault();c.setPointerCapture(e.pointerId);const x=e.clientX-c.getBoundingClientRect().left,at=this.at(x),a=this.selection?.[0],b=this.selection?.[1],da=a>=this.start&&a<this.end?Math.abs(x-this.x(a)):Infinity,db=b>=this.start&&b<this.end?Math.abs(x-this.x(b)):Infinity;this.drag={x,at,lo:this.start,hi:this.end,range:this.selection?.slice(),mode:e.button===0?'pan':Math.min(da,db)<8?(da<=db?'left':'right'):'new'};c.style.cursor=e.button===0?'grabbing':'crosshair';});
  c.addEventListener('pointermove',e=>{if(!meta)return;const x=e.clientX-c.getBoundingClientRect().left,at=this.at(x),g=this.drag;if(!g&&this.hover===at){syncCursor(meta.calendar[at],id);return;}
   if(g?.mode==='pan'){const n=g.hi-g.lo,d=Math.round((x-g.x)/Math.max(1,c.clientWidth-16)*n);this.start=Math.max(0,Math.min(meta.calendar.length-n,g.lo-d));this.end=this.start+n;}
   else if(g){let a=g.mode==='left'?at:g.mode==='right'?g.range[0]:g.at,b=g.mode==='right'?at:g.mode==='left'?g.range[1]:at;this.selection=[Math.min(a,b),Math.max(a,b)];}
   this.hover=this.at(x);syncCursor(meta.calendar[this.hover],id);this.draw();});
  c.addEventListener('pointerup',()=>{const g=this.drag;this.drag=null;c.style.cursor='';if(g&&g.mode!=='pan'&&this.selection){const [a,b]=this.selection;applyWindow(id,{mode:'custom',start:meta.calendar[a],end:meta.calendar[b]},false);}this.draw();});
  c.addEventListener('pointercancel',()=>{this.middle=null;this.drag=null;c.style.cursor='';windowUI(id);});c.addEventListener('lostpointercapture',()=>{if(this.drag){this.drag=null;c.style.cursor='';windowUI(id);}});
  c.addEventListener('pointerleave',()=>{if(!this.drag){this.hover=null;syncCursor(null,id);this.draw();}});
  c.addEventListener('wheel',e=>{if(!meta)return;e.preventDefault();const n=this.end-this.start,next=Math.max(5,Math.min(meta.calendar.length,Math.round(n*(e.deltaY>0?1.3:.77)))),a=this.at(e.clientX-c.getBoundingClientRect().left),f=(a-this.start)/n;this.start=Math.max(0,Math.min(meta.calendar.length-next,Math.round(a-next*f)));this.end=this.start+next;this.draw();},{passive:false});
  new ResizeObserver(()=>this.draw()).observe(c.parentElement);
  window.addEventListener('industry-theme-change',()=>this.draw());
 }
 setPoints(points,ma10=[],dailyChange=[]){this.points=new Map(points);this.ma10=new Map(ma10);this.dailyChange=new Map(dailyChange);this.draw();}
 setSelection(a,b){this.selection=[meta.calendar.indexOf(a),meta.calendar.indexOf(b)];this.observation=this.selection[1];this.draw();}
 fit(r){const a=meta.calendar.indexOf(r.start),b=meta.calendar.indexOf(r.end),n=Math.max(120,b-a+41);this.end=Math.min(meta.calendar.length,b+21);this.start=Math.max(0,this.end-n);this.draw();}
 x(i){return 8+(i-this.start+.5)/Math.max(1,this.end-this.start)*(this.el.clientWidth-16);}
 at(x){return Math.max(this.start,Math.min(this.end-1,this.start+Math.floor((x-8)/Math.max(1,this.el.clientWidth-16)*(this.end-this.start))));}
 cursor(date){
  const i=date?meta.calendar.indexOf(date):-1,hover=i>=this.start&&i<this.end?i:null;
  if(this.hover===hover)return;
  this.hover=hover;this.draw();
 }
 draw(){const el=this.el,w=el.clientWidth,h=el.clientHeight,dpr=devicePixelRatio||1;const cw=Math.floor(w*dpr),ch=Math.floor(h*dpr);
  if(el.width!==cw)el.width=cw;if(el.height!==ch)el.height=ch;
  const c=el.getContext('2d');c.setTransform(dpr,0,0,dpr,0,0);c.clearRect(0,0,w,h);c.lineWidth=1;if(!meta||this.end<=this.start)return;c.font='10px system-ui';
  const vals=meta.calendar.slice(this.start,this.end).flatMap(d=>[this.points.get(d),this.ma10.get(d)]).filter(valid);let lo=vals.length?Math.min(...vals):0,hi=vals.length?Math.max(...vals):1,pad=(hi-lo)*.1||1;lo-=pad;hi+=pad;const y=v=>17+(hi-v)/(hi-lo)*Math.max(1,h-37);
  c.strokeStyle=paint('#2b3745');for(const t of [.25,.75]){c.beginPath();c.moveTo(8,h*t);c.lineTo(w-8,h*t);c.stroke();}
  if(this.selection){const [a,b]=this.selection,left=this.x(a),right=this.x(b),x1=Math.max(8,left),x2=Math.min(w-8,right);if(x2>=x1){c.fillStyle=paint('#91b6d01c');c.fillRect(x1,2,x2-x1,h-20);}c.strokeStyle=paint('#91b6d0');for(const x of [...new Set([left,right])]){if(x<8||x>w-8)continue;c.beginPath();c.moveTo(x,2);c.lineTo(x,h-18);c.stroke();c.fillStyle=paint('#91b6d0');c.fillRect(x-2,h-21,4,4);}}
  c.save();c.beginPath();c.rect(8,0,w-16,h-16);c.clip();c.strokeStyle=paint('#9fb7c9');c.lineWidth=1.3;c.beginPath();let linked=false;
  for(let i=this.start;i<this.end;i++){let v=this.points.get(meta.calendar[i]);if(!valid(v)){linked=false;continue;}if(linked)c.lineTo(this.x(i),y(v));else c.moveTo(this.x(i),y(v));linked=true;}c.stroke();
  c.strokeStyle=paint('#6bb6b2');c.lineWidth=1.25;c.beginPath();linked=false;for(let i=this.start;i<this.end;i++){const v=this.ma10.get(meta.calendar[i]);if(!valid(v)){linked=false;continue;}if(linked)c.lineTo(this.x(i),y(v));else c.moveTo(this.x(i),y(v));linked=true;}c.stroke();
  if(this.hover!==null&&this.hover>=this.start&&this.hover<this.end){c.setLineDash([3,3]);c.strokeStyle=paint('#c0ccd7');c.beginPath();c.moveTo(this.x(this.hover),0);c.lineTo(this.x(this.hover),h-18);c.stroke();c.setLineDash([]);}c.restore();
  const first=meta.calendar[this.start],last=meta.calendar[this.end-1],short=first.slice(0,4)===last.slice(0,4);c.fillStyle=paint('#a0adbc');c.textAlign='left';c.fillText(short?first.slice(5):first,8,h-3);c.textAlign='right';c.fillText(short?last.slice(5):last,w-8,h-3);
  const observation=this.observation;if(observation>=this.start&&observation<this.end){const px=this.x(observation);c.strokeStyle=paint('#e5bb65');c.lineWidth=1.5;c.setLineDash([]);c.beginPath();c.moveTo(px,18);c.lineTo(px,h-18);c.stroke();c.fillStyle=paint('#e5bb65');c.beginPath();c.moveTo(px-4,h-18);c.lineTo(px+4,h-18);c.lineTo(px,h-13);c.closePath();c.fill();c.textAlign='right';c.fillText('观察 '+meta.calendar[observation].slice(5),w-8,12);}
  const focus=this.hover!==null?this.hover:observation,day=meta.calendar[focus],change=this.dailyChange.get(day),readout=$(this.id+'-readout');readout.innerHTML=`<span>${esc(day||'')}</span> <strong class="${tone(change)}">${signed(change)}${valid(change)?'%':''}</strong>`;readout.dataset.date=day||'';readout.dataset.value=valid(change)?String(change):'';
  if(!vals.length){c.textAlign='center';c.fillText('此段没有AMV数据 · 仍可选择日期',w/2,h/2);}
 }
}
function syncCursor(date,from){if(from!=='market')marketChart?.cursor(date);if(from!=='board')boardChart?.cursor(date);if(from!=='main')chart?.syncCursor(date);}
function group(b){if(boards?.stateKnown&&b.inPool)return 'tracking';if(b.membersKnown&&b.count<5)return 'excluded';if(!boards?.stateKnown)return 'unknown';return b.status==='已退出'?'exited':'unselected';}
function value(row,key){return key.startsWith('indicator:')?observationEntry(row)?.values?.[key.slice(10)]:key.startsWith('activity:')?activityEntry(row)?.values?.[key.slice(9)]:key.startsWith('factor:')?row.factors?.[key.slice(7)]:key==='name'?row.name:key==='status'?row.status:row.values?.[key];}
function tieOrder(row,key){
 if(key.startsWith('activity:'))return activityEntry(row)?.tie?.[key.slice(9)]??0;
 return row.tie?.[key.startsWith('factor:')?key.slice(7):key]??0;
}
function sort(rows,s){
 return rows.slice().sort((a,b)=>{
  const x=value(a,s.key),y=value(b,s.key),nx=x==null,ny=y==null;
  if(nx!==ny)return nx?1:-1;
  if(nx)return a.key.localeCompare(b.key);
  const diff=typeof x==='string'?x.localeCompare(y,'zh-CN'):x-y||tieOrder(a,s.key)-tieOrder(b,s.key);
  return diff*s.dir||a.key.localeCompare(b.key);
 });
}
function columnLabel(key){return key.startsWith('indicator:')?observationSpec.definitions[key.slice(10)]?.name:key.startsWith('activity:')?activityNames[key.slice(9)]:key==='name'?'名称':key==='status'?'状态':key.startsWith('factor:')?factors[key.slice(7)]:metrics[key];}
function header(key,label,s){const tip=key.startsWith('indicator:')?observationSpec.definitions[key.slice(10)]?.unit+'；'+observationSpec.definitions[key.slice(10)]?.tip:key.startsWith('activity:')?activityTips[key.slice(9)]:key.startsWith('factor:')?factorTips[key.slice(7)]:(units[key]||'');return `<th scope="col" data-column="${key}" ${key==='name'?'class="public-name-head"':''} aria-sort="${s.key===key?(s.dir<0?'descending':'ascending'):'none'}"><button data-sort="${key}" ${key!=='name'?'draggable="true"':''} title="${esc(tip+(tip?'；':'')+'点击排序'+(key==='name'?'；名称列固定':'；拖动调整列顺序，也可按 Alt＋左右方向键'))}"><span class="sort-label">${esc(label)}</span><span class="sort-arrow" aria-hidden="true">${s.key===key?(s.dir<0?'↓':'↑'):'↕'}</span></button></th>`;}
function dataCell(r,key){if(key.startsWith('indicator:')){const field=key.slice(10),kind=r.key.startsWith('b:')?'b':'s',entry=observationEntry(r),definition=observationSpec.definitions[field],v=entry?.values?.[field],display=valid(v)&&Math.abs(v)<.005?0:v,pending=!entry&&catalog.has(r.key)&&!observationRead[kind].error,cv=entry?.coverage?.[field],reason=entry?.reasons?.[field]||(!catalog.has(r.key)?'当前快照没有此品种':observationRead[kind].error?'本次读取未完成，点击分组入口重试':pending?'正在读取观察日指标':''),tip=(activityContext(kind).date||'')+'；'+definition.unit+'；'+definition.tip+(cv?'；有效成员或成员日 '+cv[0]+'/'+cv[1]:'')+(reason?'；'+reason:'');return `<td data-value="${key}" class="${definition.signed?tone(display):valid(v)?'':'missing'}" title="${esc(tip)}">${valid(v)?(definition.signed?signed(display):fmt(display)):pending?'…':'—'}</td>`;}if(key.startsWith('activity:')){const field=key.slice(9),kind=r.key.startsWith('b:')?'b':'s',ctx=activityContext(kind),entry=activityEntry(r),v=entry?.values?.[field],change=['meanGap','delta','deltaRatio','change'].includes(field),display=valid(v)&&Math.abs(v)<.005?0:v,pending=!entry&&catalog.has(r.key)&&!activityRead[kind].error,detail=field==='percentile'&&entry?`；近250交易日窗口内有效样本 ${entry.samples} 条`:'',coverage=kind==='b'&&entry?`；AMV有效成员 ${entry.coverage[0]}/${entry.coverage[1]}`:'',reason=entry?.reasons?.[field]||(!catalog.has(r.key)?'当前快照没有此品种':activityRead[kind].error?'本次读取未完成，点击活跃指标页签重试':pending?'正在读取观察日指标':'');return `<td data-value="${key}" class="${change?tone(display):valid(v)?'':'missing'}" title="${esc((ctx.date||'')+'；'+activityTips[field]+detail+coverage+(reason?'；'+reason:''))}">${valid(v)?(change?signed(display):fmt(display)):pending?'…':'—'}</td>`;}if(key==='status')return `<td data-value="status"><span class="badge ${r.inPool?'pool':''}">${esc(r.status==='未入选'?'落选':r.status)}</span></td>`;if(key.startsWith('factor:'))return `<td data-factor="${key.slice(7)}" class="factor-cell">${fmt(r.factors?.[key.slice(7)],1)}</td>`;const v=r.values?.[key],sign=v===0?r.zeroSign?.[key]:0;
 const label=sign?(sign>0?'+':'-')+fmt(0):signed(key==='flow'&&valid(v)?v/10000:v);
 return `<td data-value="${key}" class="${tone(sign||v)}">${label}</td>`;}
const measure=document.createElement('canvas').getContext('2d');
function columns(table,keys){
 const board=table.id==='boards-table',panel=table.closest('.list-panel');
 const available=table.parentElement.clientWidth||panel.clientWidth,narrow=available<240;
 let nameWidth=narrow?88:available<360?98:112;
 if(board){
  const rows=boards?.boards||[],font=getComputedStyle(document.body).fontFamily;
  measure.font='10px '+font;
  const statusWidth=Math.min(48,Math.max(28,Math.ceil(Math.max(0,...rows.map(r=>measure.measureText(statusLabel(r)).width)))+8));
  measure.font='12px '+font;
  const content=Math.max(0,...rows.map(r=>measure.measureText(r.name).width))+24+statusWidth+24;
  nameWidth=Math.max(116,Math.min(158,Math.floor(available*.45),Math.ceil(content)));
  panel.style.setProperty('--status-width',statusWidth+'px');
 }
 const preferred={gain:narrow?60:64,contribution:narrow?68:76,amv:72,flow:84,flowPower:82,
  'activity:total':80,'activity:meanGap':80,'activity:ratio':100,'activity:delta':80,'activity:deltaRatio':100,'activity:change':80,'activity:percentile':100};
 const widths=keys.map(k=>k.startsWith('indicator:')?(observationSpec.definitions[k.slice(10)]?.width||90):
  k.startsWith('factor:')?(narrow?51:available<380?58:68):(preferred[k]||64));
 // Use the spare width for whole values before the horizontal scroll boundary.
 let spare=available-nameWidth,visible=0;
 while(visible<widths.length&&widths[visible]<=spare)spare-=widths[visible++];
 if(visible&&visible<widths.length){
  for(let i=0;i<visible;i++){
   const extra=Math.round(spare/(visible-i));
   widths[i]+=extra;spare-=extra;
  }
 }
 const total=nameWidth+widths.reduce((sum,w)=>sum+w,0);
 table.style.width=table.style.minWidth=total+'px';
 table.querySelector('colgroup')?.remove();
 table.insertAdjacentHTML('afterbegin','<colgroup><col class="col-name" style="width:'+nameWidth+'px">'+keys.map((k,i)=>
  '<col class="'+(k.startsWith('factor:')?'col-rank':'col-value')+'" style="width:'+widths[i]+'px">').join('')+'</colgroup>');
}
function syncMetricBoundary(t){const name=t.querySelector('th[data-column="name"]');if(!name)return;const n=name.getBoundingClientRect().width,panel=t.closest('.list-panel');panel.style.setProperty('--name-col-width',n+'px');panel.style.setProperty('--fixed-col-width',n+'px');const sc=t.parentElement,visible=Math.min(sc.clientWidth,sc.getBoundingClientRect().width-Math.max(0,sc.offsetWidth-sc.clientWidth));panel.style.setProperty('--table-visible-width',visible+'px');panel.style.setProperty('--table-total-width',t.getBoundingClientRect().width+'px');const kind=t.id==='boards-table'?'b':'s',nav=metricNav(kind),last=nav.querySelector('.metric-tabs')?.lastElementChild;nav.style.setProperty('--metric-tail-width',Math.max(0,nav.clientWidth-(last?.getBoundingClientRect().width||0))+'px');revealMetric(kind,nav.querySelector('[aria-selected="true"]'));}
function statusLabel(r){if(r.inPool&&r.status==='保留')return Number.isInteger(r.listDays)&&r.listDays>0?r.listDays+'日':'—';return ({未入选:'落选',观察中:'观察',状态未提供:'未提供',数据未提供:'未提供'})[r.status]||r.status||'未提供';}
function statusKind(r){return ({新增:'new',重入:'reentry',观察中:'observe',观察:'observe',转入:'new'})[r.status]||'steady';}
function nameCell(r,watch=false){const board=r.key.startsWith('b:'),status=board?statusLabel(r):'',tip=board&&r.inPool?(Number.isInteger(r.listDays)?`连续在榜 ${r.listDays} 个交易日；观察期间计数不中断`:'前序状态不足，连续在榜天数未确定'):status;return `<td class="name-cell" title="${esc(r.name)} · ${esc(r.code)}${status?' · '+esc(tip):''}">${watch?`<div class="board-name"><span class="security-identity"><span class="security-name">${esc(r.name)}</span>${watchButton(r.key)}</span>${board?`<span class="board-status status-${statusKind(r)}" title="${esc(tip)}">${esc(status)}</span>`:''}</div>`:esc(r.name)}<span class="code">${esc(r.code)}</span></td>`;}
function tableHeader(t,keys,stock=false){const s=stock?S.stockSort:S.boardSort;t.querySelector('thead').innerHTML='<tr class="field-header">'+header('name','名称',s)+keys.map(k=>header(k,columnLabel(k),s)).join('')+'</tr>';}
function markTableSelection(id,key){
 const body=$(id).tBodies[0],current=body.querySelector('tr.selected');
 if(current?.dataset.key===key)return;
 current?.classList.remove('selected');
 if(key)body.querySelector(`tr[data-key="${CSS.escape(key)}"]`)?.classList.add('selected');
}
function renderBoardSelection(){
 markTableSelection('boards-table',S.boardKey);$('watch-current-slot').innerHTML=watchButton(S.boardKey,'watch-current');
 const board=boards?.boards.find(row=>row.key===S.boardKey);
 $('board-detail').textContent=board&&group(board)==='excluded'?'成分不足5只，不参与'+BOARD_LABEL+'分位统计':'';
}
// Keep the actual row objects for a sort-only reorder, including local missing entries.
const tableRows=new WeakMap();
function renderRows(t,rows,stock){
 const profile=stock?tableView.stockCategory:tableView.category,keys=tableView.orders[profile];
 const selected=stock?S.chartKey:S.boardKey;
 syncMetricTabs(stock?'s':'b');
 columns(t,keys);t.dataset.metrics=profile;tableHeader(t,keys,stock);
 tableRows.set(t,rows);
 t.tBodies[0].innerHTML=sort(rows,stock?S.stockSort:S.boardSort).map(r=>
  `<tr tabindex="0" data-key="${esc(r.key)}" class="${r.key===selected?'selected':''}">${nameCell(r,true)}${keys.map(k=>dataCell(r,k)).join('')}</tr>`
 ).join('');
}
function reorder(t,s){
 const kind=t.id==='boards-table'?'b':'s',render=kind==='b'?renderBoards:renderStocks;
 const group=selectedObservation(kind);
 if(group||activitySelected(kind)){
  // Another table may have evicted this selection. Never sort on missing cache entries.
  const ctx=activityContext(kind),state=(group?observationRead:activityRead)[kind];
  const cache=group?observationCache.get(group+'|'+ctx.date):activityCache.get(ctx.cacheKey);
  if(!ctx.ready||state.pending||state.error||!cache||ctx.keys.some(k=>!cache.has(k)))return render();
 }
 const body=t.tBodies[0],nodes=new Map(Array.from(body.rows,r=>[r.dataset.key,r]));
 const ordered=sort(tableRows.get(t)||[],s);
 if(nodes.size!==ordered.length||ordered.some(row=>!nodes.has(row.key)))return render();
 body.replaceChildren(...ordered.map(row=>nodes.get(row.key)));
 for(const th of t.tHead.rows[0].cells){
  const active=th.dataset.column===s.key;
  th.setAttribute('aria-sort',active?(s.dir<0?'descending':'ascending'):'none');
  th.querySelector('.sort-arrow').textContent=active?(s.dir<0?'↓':'↑'):'↕';
 }
}
function renderBoards(){if(!boards)return;
 const rows=boards.boards,lists={tracking:[],unselected:[],exited:[],all:rows,watchlist:watchKeys};
 for(const row of rows){
  const name=group(row);
  lists[name==='unknown'?'tracking':name]?.push(row);
 }
 const keys=customCategory('b')?.keys||(S.group==='watchlist'?watchKeys:null);
 if(keys){
  const byKey=new Map(rows.map(r=>[r.key,r]));
  lists[S.group]=keys.map(key=>byKey.get(key)||{key,code:key.slice(2),name:catalog.get(key)?.name||key.slice(2),status:'数据未提供',factors:{},values:{},membersKnown:false});
 }
 if(!TABS.some(([k])=>k===S.group)&&!customCategory('b'))S.group='tracking';
 if(!boards.stateKnown&&['tracking','unselected','exited'].includes(S.group))S.group='all';
 for(const [g,label] of TABS){const tab=$('tab-'+g),unavailable=!boards.stateKnown&&['tracking','unselected','exited'].includes(g);tab.disabled=unavailable;tab.setAttribute('aria-selected',String(S.group===g));tab.tabIndex=S.group===g?0:-1;tab.querySelector('.tab-label').textContent=g==='tracking'&&!boards.stateKnown?'状态未核':label;$(g+'-count').textContent=unavailable?'—':String(lists[g].length);tab.title=unavailable?'该日期没有已保存的策略状态':g==='exited'?'本轮已退出板块':g==='watchlist'?'手工关注，不改变策略结果':'';}
 syncCustomTabs('b');const manual=customCategory('b');renderRows($('boards-table'),lists[S.group],false);syncMetricBoundary($('boards-table'));$('boards-table').dataset.listMode=S.group;$('boards-scroll').hidden=false;$('boards-scroll').setAttribute('aria-labelledby',(manual?customTabId('b',manual):'tab-'+S.group)+' '+metricProfile('b',tableView.category).id);$('boards-empty').hidden=lists[S.group].length>0;$('boards-empty').textContent=manual?'此分类尚无板块。通过右下角＋选择该分类，添加成员。':S.group==='watchlist'?(watchBlocked?'关注存档暂不可读，原记录保留，未覆盖。':'暂无关注。点击'+BOARD_LABEL+'行或中列名称旁的星标加入。'):'该页暂无'+BOARD_LABEL;
 renderBoardSelection();$('boards-title').title=`状态截至 ${boards.end}；排名区间 ${boards.start}—${boards.end}；${boards.rankedIndustries}个${BOARD_LABEL}参与分位`;
 $('market-status').textContent=!boards.stateKnown?'该日期无策略状态，仅比较已有数据':!boards.rankedIndustries?'该区间完整指标不足，分位暂不可用':'';
 $('board-metrics').title='排名分位：同区间有效'+BOARD_LABEL+'分别排名；实际表现：区间数值；活跃指标：观察日末日值，日增减使用相邻两日共同有效成员';
 if(!stockReverse){ensureMetrics('b');}
}
function renderStocks(){const manual=customCategory('s'),rows=stocks?.stocks||[],t=$('stocks-table');t.dataset.listMode=stockMode;renderRows(t,rows,true);$('stock-count').textContent=stockMode==='members'&&stocks?.kind==='members'?rows.length:'';$('stock-watch-count').textContent=swKeys.length;$('stocks-empty').hidden=!!rows.length;$('stocks-empty').textContent=manual?(manual.keys.length?($('stocks-table').dataset.readError==='true'?'组合指标未能读取，点击此分类重试；成员存档未改动。':'正在读取组合成员指标…'):'此组合尚无标的。通过右下角＋选择该分类，添加成员。'):stockMode==='watchlist'?(swBlocked?'个股自选存档暂不可读，原记录保留。':'暂无自选。点击股票行的星标加入，也可先搜索股票定位对应行。'):(stocks?.membersKnown?'该日期没有可用成分股':'该日期没有历史成员，未以当前名单回填');syncCustomTabs('s');document.querySelectorAll('[data-stock-mode]').forEach(b=>{b.setAttribute('aria-selected',String(b.dataset.stockMode===stockMode));b.tabIndex=b.dataset.stockMode===stockMode?0:-1;});$('stocks-scroll').setAttribute('aria-labelledby',(manual?customTabId('s',manual):stockMode==='members'?'tab-members':'tab-stock-watchlist')+' '+metricProfile('s',tableView.stockCategory).id);syncMetricBoundary(t);$('member-context').textContent=manual?manual.name:stockMode==='watchlist'?'全局个股自选':catalog.get(S.boardKey)?.name||'未选择板块';$('stock-detail').textContent=manual?'手工名单 · 非历史成分快照':'';$('stocks-title').title=stocks?`${manual?manual.name+'，手工成员，不随行业切换':stocks.kind==='watchlist'?'全局个股自选，不受当前行业成员限制':'行业成分'}；指标区间 ${stocks.start}—${stocks.end}`:'选择行业';ensureMetrics('s');}
function openGroup(g){if(!boards)return;if(!TABS.some(([k])=>k===g)&&!customCategory('b',g))g='tracking';if(!boards.stateKnown&&['tracking','unselected','exited'].includes(g))return;S.group=g;renderBoards();$('boards-scroll').scrollTop=0;revealListTab('b',$('boards-title').querySelector('[aria-selected="true"]'));save();}
async function refreshBoards(){
 const token=++boardToken,range=resolve(S.market),panel=document.querySelector('.board-panel');
 let initialBoard=null;
 panel.setAttribute('aria-busy','true');
 if((activitySelected('b')||selectedObservation('b'))&&boards)renderBoards();
 $('market-status').textContent='正在计算选区…';
 try{
  const data=await api('boards',{start:range.start,end:range.end},'boards');if(token!==boardToken)return;
  const firstDisplay=!boards;boards=data;renderBoards();document.body.dataset.boardsReady='true';
  if(firstDisplay)revealListTab('b',$('boards-title').querySelector('[aria-selected="true"]'));
  if(!S.boardKey){
   const groupName=data.stateKnown?'tracking':'unknown';
   initialBoard=sort(data.boards.filter(row=>group(row)===groupName),S.boardSort)[0]||data.boards[0];
  }
 }catch(error){
  if(token!==boardToken||error.name==='AbortError')return;
  $('market-status').textContent=boards?`未完成；表格仍为 ${boards.start}—${boards.end}`:'该区间未完成，尚无结果';
  notify(error.message);activityStatus('b');observationStatus('b');
 }finally{if(token===boardToken)panel.setAttribute('aria-busy','false');}
 if(initialBoard)await selectBoard(initialBoard.key,{priceKey:S.chartKey||initialBoard.key,keepIntent:true});
}
async function refreshStocks(){if(!S.boardKey)return;if(stockMode.startsWith('custom:')&&!customCategory('s'))stockMode='members';const key=S.boardKey,t=++stockToken,r=resolve(boardWindow()),mode=stockMode,manual=customCategory('s');$('stocks-table').dataset.readError='false';$('board-status').textContent='正在计算选区…';document.querySelector('.stock-panel').setAttribute('aria-busy','true');if(activitySelected('s')||selectedObservation('s')||manual)renderStocks();try{let data;if(mode==='watchlist'||manual){const selected=[...(manual?manual.keys:swKeys)],known=selected.filter(k=>catalog.has(k)),rows=[];if(!known.length)tasks.stocks?.abort();for(let i=0,step=listStep(known.length);i<known.length;i+=step){const part=await api('stock-values',{keys:known.slice(i,i+step).join(','),start:r.start,end:r.end},'stocks');if(t!==stockToken)return;if(part.start!==r.start||part.end!==r.end)throw Error('名单指标日期不一致，请重试。');rows.push(...part.stocks);}for(const k of selected.filter(k=>!catalog.has(k)))rows.push({key:k,code:k.slice(2),name:k.slice(2)+'（数据未提供）',values:{}});data={key,start:r.start,end:r.end,stocks:rows,membersKnown:true,kind:mode};}else{data={...await api('stocks',{key,start:r.start,end:r.end},'stocks'),kind:'members'};}if(t!==stockToken||key!==S.boardKey||mode!==stockMode)return;stocks=data;renderStocks();$('board-status').textContent=data.membersKnown?'':'该日期无历史成员，未以当前名单回填';activityStatus('s');observationStatus('s');}catch(e){if(t===stockToken&&mode===stockMode&&e.name!=='AbortError'){$('stocks-table').dataset.readError='true';if(manual)renderStocks();$('board-status').textContent=stocks?`未完成；仍为${stocks.kind==='watchlist'?'个股自选':stocks.kind?.startsWith('custom:')?'自定义组合':catalog.get(stocks.key)?.name||'此前板块'} ${stocks.start}—${stocks.end}`:'该区间未完成，尚无结果';notify(e.message);activityStatus('s');observationStatus('s');}}finally{if(t===stockToken)document.querySelector('.stock-panel').setAttribute('aria-busy','false');}}
let chartPending=null;
async function showChart(key,keepIntent=false){
 if(!keepIntent)beginNavigation();
 if(!catalog.has(key)){notify('当前数据未提供该品种，名单记录保留。');return;}
 if(chartPending?.key===key)return chartPending.result;
 S.chartKey=key;const entity=catalog.get(key);
 $('chart-name').textContent=entity.name;$('chart-code').textContent=entity.code;
 $('chart-name').title=$('chart-code').title=entity.name+' · '+entity.code;
 $('context').textContent='独立K线，不随比较选区移动';
 $('back-board').hidden=!key.startsWith('s:')||!S.boardKey;
 syncStockReverseControls();markTableSelection('stocks-table',key);save();
 const pending={key,result:null};chartPending=pending;
 pending.result=chart.show(key,meta.asof).finally(()=>{if(chartPending===pending)chartPending=null;});
 return pending.result;
}
async function selectBoard(key,{priceKey=key,keepIntent=false}={}){
 if(!keepIntent)beginNavigation();
 if(!catalog.has(key)){notify('该'+BOARD_LABEL+'不在当前数据目录，关注记录仍保留。');return;}
 const changed=S.boardKey!==key;S.boardKey=key;markReverseBoard();
 if(changed)boardChart.setPoints([],[],[]);
 $('board-title').textContent=catalog.get(key).name+' · AMV';
 windowUI('board');boardChart.fit(resolve(boardWindow()));
 if(boards&&$('boards-table').dataset.listMode!==S.group)renderBoards();
 else{renderBoardSelection();if(!stockReverse){activityStatus('b');observationStatus('b');}}
 save();
 const token=++chartToken;
 api('trend',{key},'boardTrend').then(data=>{
  if(token===chartToken)boardChart.setPoints(data.points,data.ma10,data.dailyChange);
 }).catch(error=>{if(token===chartToken&&error.name!=='AbortError')notify(error.message);});
 const chartWork=priceKey&&(S.chartKey!==priceKey||!chart.view().count)?showChart(priceKey,true):null;
 await Promise.all([refreshStocks(),chartWork]);
}
function locateBoard(key){if(stockReverse||!boards)return;const row=boards.boards.find(b=>b.key===key);if(!row)return;const g=group(row),contained=S.group==='all'||(S.group==='watchlist'?watchKeys.includes(key):customCategory('b')?customCategory('b').keys.includes(key):S.group===g);if(!contained)S.group=TABS.some(([k])=>k===g)?g:'all';if(g==='excluded')notify('该'+BOARD_LABEL+'当前成分不足，不参与榜单；已显示板块背景，未改变名单。');}
async function selectSearchStock(key){if(stockReverse){await showChart(key);return;}const navigation=beginNavigation(),date=resolve(S.market).end;$('search').setAttribute('aria-busy','true');try{const result=await api('stock-context',{key,date,...(IS_CONCEPT?{preferred:S.boardKey}:{})},'stockContext');if(navigation!==navigationToken||date!==resolve(S.market).end)return;if(IS_CONCEPT&&result.resolution==='multiple'){await showChart(key,true);notify('该股票属于多个概念；已显示个股K线，当前概念上下文保持。');return;}if(result.resolution!=='unique'){notify(({none:'该观察日未找到所属行业，已保留原视图。',multiple:'该观察日存在多个同级行业归属，暂不自动选择，原视图保留。',unknown:'该观察日行业成员依据不足，已保留原视图。'})[result.resolution]||'所属行业暂不可确认，原视图保留。');return;}const board=result.industries[0].key,target=resolve(S.windows[board]||S.market);if(target.end!==date){const other=await api('stock-context',{key,date:target.end,...(IS_CONCEPT?{preferred:board}:{})},'stockContext');if(navigation!==navigationToken)return;if(other.resolution!=='unique'||other.industries[0].key!==board){notify('该行业保存的独立观察日与搜索归属不一致，请先统一区间后重试；原设置保留。');return;}}if(!boards||boards.end!==date){notify('当前名单仍在更新，请完成后重试；原选择保留。');return;}locateBoard(board);stockMode='members';stocks=null;await selectBoard(board,{priceKey:key,keepIntent:true});if(navigation!==navigationToken||S.chartKey!==key)return;document.querySelector('#boards-table tr.selected')?.scrollIntoView({block:'nearest',inline:'nearest'});document.querySelector('#stocks-table tr.selected')?.scrollIntoView({block:'nearest',inline:'nearest'});}catch(e){if(e.name!=='AbortError')notify(e.message);}finally{if(navigation===navigationToken)$('search').setAttribute('aria-busy','false');}}
function bindColumnDrag(t){let source=null,target=null,after=false;const clear=()=>t.querySelectorAll('.drop-before,.drop-after').forEach(h=>h.classList.remove('drop-before','drop-after'));const profile=()=>t.id==='stocks-table'?tableView.stockCategory:tableView.category;const rerender=()=>t.id==='stocks-table'?renderStocks():renderBoards();function move(key,to,end){const list=tableView.orders[profile()],from=list.indexOf(key);if(from<0||key===to||['name','status'].includes(key)||['name','status'].includes(to))return;const next=list.filter(k=>k!==key),at=next.indexOf(to);if(at<0)return;next.splice(at+(end?1:0),0,key);tableView.orders[profile()]=next;rerender();saveTableView();t.querySelector(`[data-sort="${key}"]`)?.focus();}
 t.addEventListener('dragstart',e=>{const b=e.target.closest('[data-sort][draggable]');if(!b)return;source={key:b.dataset.sort,profile:profile()};e.dataTransfer.setData('text/plain',source.key);e.dataTransfer.effectAllowed='move';});
 t.addEventListener('dragover',e=>{const h=e.target.closest('th[data-column]');if(!source||source.profile!==profile()||!h||['name','status'].includes(h.dataset.column))return;e.preventDefault();target=h.dataset.column;const r=h.getBoundingClientRect();after=e.clientX>r.x+r.width/2;clear();h.classList.add(after?'drop-after':'drop-before');const sc=t.parentElement,box=sc.getBoundingClientRect();if(e.clientX>box.right-24)sc.scrollLeft+=12;else if(e.clientX<box.left+120)sc.scrollLeft-=12;});
 t.addEventListener('drop',e=>{if(!source||source.profile!==profile())return;e.preventDefault();const h=e.target.closest('th[data-column]');if(h&&h.dataset.column===target&&!['name','status'].includes(target)){suppressSortUntil=performance.now()+250;move(source.key,target,after);}source=null;clear();});t.addEventListener('dragend',()=>{source=null;clear();suppressSortUntil=performance.now()+250;});
 t.addEventListener('keydown',e=>{const b=e.target.closest('[data-sort]');if(!b||!e.altKey||!['ArrowLeft','ArrowRight'].includes(e.key))return;e.preventDefault();const key=b.dataset.sort,list=tableView.orders[profile()],i=list.indexOf(key),j=i+(e.key==='ArrowRight'?1:-1);if(i>=0&&j>=0&&j<list.length)move(key,list[j],j>i);});}
// Start only on a primary mouse press. A click joins the exact pinned request.
// Scrolling, hovering, touch gestures and watch buttons never trigger a read.
function pressRow(event){
 if(event.button!==0||event.pointerType!=='mouse'||event.target.closest('button')||!meta?.listOrder)return;
 const key=event.target.closest('tr[data-key]')?.dataset.key;
 if(!key||!catalog.has(key))return;
 const start=(path,args)=>api(path,args,'press-'+path).catch(()=>{});
 if(key!==S.chartKey)start('chart',{key});
 if(key.startsWith('b:')&&key!==S.boardKey){
  start('trend',{key});
  const range=safeResolve(S.windows[key]||S.market);
  if(stockMode==='members'&&range)start('stocks',{key,start:range.start,end:range.end});
 }
}
function events(){
 const modePicker=$('board-mode');modePicker.addEventListener('click',event=>{const button=event.target.closest('[data-board-mode]');if(!button)return;const next=button.dataset.boardMode;if(next===PAGE_MODE)return;closeStockExport();save();try{sessionStorage.setItem('oneview-mode-transfer',JSON.stringify({market:S.market,chartRange:chart?.rangeIntent(),reverseKey:stockReverse?.anchor.key}));}catch(e){}const target=new URL(location.href);if(next==='concept')target.searchParams.set('mode','concept');else target.searchParams.delete('mode');location.assign(target.href);});
 document.addEventListener('click',e=>{if(!meta)return;const cat=e.target.closest('button[data-category],button[data-stock-category]');if(cat){const stock=!!cat.dataset.stockCategory;selectMetric(stock?'s':'b',stock?cat.dataset.stockCategory:cat.dataset.category);return;}const mode=e.target.closest('[data-stock-mode]');if(mode&&(stockMode!==mode.dataset.stockMode||$('stocks-table').dataset.readError==='true')){stockMode=mode.dataset.stockMode;stocks=null;renderStocks();refreshStocks();revealListTab('s',mode);return;}const preset=e.target.closest('[data-preset]');if(preset){const id=preset.dataset.window,w=id==='market'?S.market:boardWindow();applyWindow(id,{mode:'preset',preset:preset.dataset.preset,end:w.end});return;}const latest=e.target.closest('[data-latest]');if(latest){if(availableSnapshot){setObservation(latest.dataset.latest,'latest',false);location.reload();return;}setObservation(latest.dataset.latest,'latest');return;}if(e.target.closest('[data-link]'))toggleLink();const watch=e.target.closest('#watch-current');if(watch){const id=watch.id;toggleWatch(watch.dataset.watch);if(e.detail===0)$(id)?.focus({preventScroll:true});}});
 for(const id of ['market','board'])$(id+'-end').addEventListener('change',()=>setObservation(id,$(id+'-end').value));
 for(const id of ['boards-table','stocks-table']){const t=$(id),stock=id==='stocks-table';t.addEventListener('pointerdown',pressRow);t.onclick=e=>{const watch=e.target.closest('[data-watch]');if(watch){e.stopPropagation();const key=watch.dataset.watch;toggleWatch(key);if(e.detail===0)t.querySelector(`[data-watch="${CSS.escape(key)}"]`)?.focus({preventScroll:true});return;}const b=e.target.closest('[data-sort]');if(b){if(performance.now()<suppressSortUntil)return;const s=stock?S.stockSort:S.boardSort;s.dir=s.key===b.dataset.sort?-s.dir:(['name','status'].includes(b.dataset.sort)?1:-1);s.key=b.dataset.sort;reorder(t,s);save();saveTableView();if(!b.isConnected)t.querySelector(`[data-sort="${s.key}"]`)?.focus();else if(document.activeElement!==b)b.focus();return;}const row=e.target.closest('[data-key]');if(row){if(stock)showChart(row.dataset.key);else selectBoard(row.dataset.key);}};t.onkeydown=e=>{const row=e.target;if(!row.matches('tr[data-key]'))return;
   if(['Enter',' '].includes(e.key)){e.preventDefault();row.click();return;}
   const next=({ArrowDown:row.nextElementSibling,ArrowUp:row.previousElementSibling,Home:row.parentElement.firstElementChild,End:row.parentElement.lastElementChild})[e.key];
   if(next){e.preventDefault();next.focus({preventScroll:true});next.scrollIntoView({block:'nearest',inline:'nearest'});}
  };bindColumnDrag(t);const sc=t.parentElement;let lastLeft=sc.scrollLeft,scrollTimer;sc.addEventListener('scroll',()=>{if(sc.scrollLeft===lastLeft)return;lastLeft=sc.scrollLeft;sc.classList.add('is-hscrolling');clearTimeout(scrollTimer);scrollTimer=setTimeout(()=>sc.classList.remove('is-hscrolling'),750);},{passive:true});new ResizeObserver(()=>{columns(t,stock?tableView.orders[tableView.stockCategory]:tableView.orders[tableView.category]);syncMetricBoundary(t);}).observe(t.parentElement);}
 for(const id of ['board-metrics','stock-metrics'])$(id).onkeydown=e=>{if(!['ArrowLeft','ArrowRight','Home','End'].includes(e.key))return;const tabs=[...$(id).querySelectorAll('[role=tab]')],i=tabs.indexOf(e.target);if(i<0)return;e.preventDefault();const j=e.key==='Home'?0:e.key==='End'?tabs.length-1:(i+(e.key==='ArrowRight'?1:-1)+tabs.length)%tabs.length;tabs[j].click();tabs[j].focus({preventScroll:true});revealMetric(id==='board-metrics'?'b':'s',tabs[j]);};
 $('boards-title').onclick=e=>{const tab=e.target.closest('[data-group]');if(tab&&!tab.disabled)openGroup(tab.dataset.group);};
 $('boards-title').onkeydown=e=>{if(!['ArrowLeft','ArrowRight','Home','End'].includes(e.key))return;const tabs=[...document.querySelectorAll('[data-group]:not(:disabled)')],i=tabs.indexOf(e.target);if(i<0)return;e.preventDefault();const j=e.key==='Home'?0:e.key==='End'?tabs.length-1:(i+(e.key==='ArrowRight'?1:-1)+tabs.length)%tabs.length;openGroup(tabs[j].dataset.group);tabs[j].focus({preventScroll:true});};
 $('stocks-title').onkeydown=e=>{if(!['ArrowLeft','ArrowRight','Home','End'].includes(e.key))return;const tabs=[...$('stocks-title').querySelectorAll('[data-stock-mode]')];if(!tabs.includes(e.target))return;e.preventDefault();const i=tabs.indexOf(e.target),j=e.key==='Home'?0:e.key==='End'?tabs.length-1:(i+(e.key==='ArrowRight'?1:-1)+tabs.length)%tabs.length,b=tabs[j];b.click();b.focus({preventScroll:true});revealListTab('s',b);};
 window.addEventListener('storage',e=>{if(e.key===WATCH_STORAGE){loadWatch();renderBoards();}if(e.key===SW_STORAGE){loadStockWatch();if(stockMode==='watchlist')refreshStocks();else renderStocks();}if(e.key===CUSTOM_STORAGE){loadCustomLists();if(boards)renderBoards();if(stockMode.startsWith('custom:')){if(!customCategory('s'))stockMode='members';stocks=null;renderStocks();refreshStocks();}else renderStocks();if(listDraft)listEditorError('分类存档已在另一窗口更新。当前草稿未丢失，但不能覆盖；请关闭后重新编辑。');}});
 $('back-board').onclick=()=>{if(S.boardKey)showChart(S.boardKey);};
 let searchActive=-1,searchComposing=false;const closeSearch=()=>{$('search-results').hidden=true;$('search').setAttribute('aria-expanded','false');$('search').removeAttribute('aria-activedescendant');searchActive=-1;};
 $('search').setAttribute('role','combobox');$('search').setAttribute('aria-autocomplete','list');
 const updateSearch=()=>{if(!catalog)return;const q=$('search').value.trim(),rows=q?[...catalog.values()].map((e,i)=>({e,i,score:searchEntityScore(e,q)})).filter(x=>x.score>=0).sort((a,b)=>b.score-a.score||a.i-b.i).slice(0,60).map(x=>x.e):[];searchActive=-1;$('search').removeAttribute('aria-activedescendant');$('search-results').innerHTML=rows.length?rows.map((e,i)=>`<button id="search-option-${i}" role="option" aria-selected="false" tabindex="-1" data-search-key="${esc(e.key)}">${esc(e.name)} <small>${esc(e.code)}</small></button>`).join(''):(q?'<div class="search-no-results" role="status">没有匹配的行业或股票</div>':'');$('search-results').hidden=!q;$('search').setAttribute('aria-expanded',String(!!q));};
 $('search').placeholder='搜索';
 $('search').title='搜索'+BOARD_LABEL+'或股票的名称、代码或首字母';
 $('search').setAttribute('aria-label',$('search').title);
 $('search').oninput=e=>{if(!searchComposing&&!e.isComposing)updateSearch();};$('search').addEventListener('compositionstart',()=>{searchComposing=true;});$('search').addEventListener('compositionend',()=>{searchComposing=false;updateSearch();});
 const editing=target=>target instanceof Element&&(target.isContentEditable||!!target.closest('input,textarea,select,[role="textbox"]'));
 const blocked=()=>!!document.querySelector('dialog[open],[popover]:popover-open,[aria-modal="true"]');
 const focusSearch=()=>{$('search').focus({preventScroll:true});$('search').setSelectionRange(0,$('search').value.length);const r=$('search').getBoundingClientRect();if(r.top<0||r.bottom>innerHeight)$('search').scrollIntoView({block:'nearest'});};
 document.addEventListener('keydown',e=>{if(!catalog||e.defaultPrevented||e.ctrlKey||e.metaKey||e.altKey||editing(e.target)||blocked()||e.target.closest?.('#price-axis')&&e.key==='0')return;if(e.key==='Process'||e.keyCode===229||e.isComposing){focusSearch();return;}if(/^[\p{L}\p{N}]$/u.test(e.key))focusSearch();},true);
 document.addEventListener('compositionstart',e=>{if(catalog&&!editing(e.target)&&!blocked()){searchComposing=true;focusSearch();}},true);
 document.addEventListener('compositionend',e=>{if(!editing(e.target)&&document.activeElement===$('search')){searchComposing=false;if(e.data)$('search').value=e.data;updateSearch();}},true);
 $('search-results').onclick=e=>{const b=e.target.closest('[data-search-key]');if(!b)return;const key=b.dataset.searchKey;if(key.startsWith('b:')){locateBoard(key);stockMode='members';selectBoard(key);}else selectSearchStock(key);closeSearch();$('search').value='';$('search').focus({preventScroll:true});};
 $('search').onkeydown=e=>{if(searchComposing||e.isComposing||e.keyCode===229)return;if(e.key==='Escape'){e.stopPropagation();closeSearch();return;}const rows=[...$('search-results').querySelectorAll('[data-search-key]')];if(['ArrowDown','ArrowUp'].includes(e.key)&&rows.length){e.preventDefault();$('search-results').hidden=false;$('search').setAttribute('aria-expanded','true');searchActive=searchActive<0?(e.key==='ArrowDown'?0:rows.length-1):(searchActive+(e.key==='ArrowDown'?1:-1)+rows.length)%rows.length;rows.forEach((b,i)=>b.setAttribute('aria-selected',String(i===searchActive)));$('search').setAttribute('aria-activedescendant',rows[searchActive].id);rows[searchActive].scrollIntoView({block:'nearest'});}if(e.key==='Enter'&&!$('search-results').hidden){e.preventDefault();(rows[searchActive]||rows[0])?.click();}};
 document.addEventListener('click',e=>{if(!e.target.closest('.search-wrap'))closeSearch();});document.querySelector('.search-wrap').addEventListener('focusout',e=>{if(!e.currentTarget.contains(e.relatedTarget))closeSearch();});
}
async function start(){
 layout();marketChart=new RangeChart('market');boardChart=new RangeChart('board');events();
 const initial=unpackLanding(await window.insightsLanding);
 delete window.insightsLanding;
 if(initial)return ready(initial);
 const status=await api('status');
 if(status.ready)return ready();
 $('snapshot-label').textContent=status.stage;$('chart-name').textContent='收盘结果准备中';
 $('chart-empty').textContent=status.stage;setTimeout(boot,5000);
}
async function boot(){try{const s=await api('status');$('snapshot-label').textContent=s.stage;$('chart-empty').textContent=s.stage;if(s.ready)await ready();else setTimeout(boot,5000);}catch(e){$('snapshot-label').textContent='正在连接数据服务…';setTimeout(boot,5000);}}
async function ready(initial){meta=initial||await api('meta');if(IS_CONCEPT&&meta.mode!=='concept')throw Error('概念数据尚未就绪，行业模式保持可用');window.HistoryCalendar?.setDates(meta.calendar);catalog=new Map(meta.catalog.map(x=>[x.key,x]));window.CHART_META={asof:meta.asof,series:meta.series,maxBars:meta.calendar.length,calendar:meta.calendar};window.loadChartResults=key=>api('chart',{key},'priceChart');
 configureObservations();restore();if(modeTransfer?.market)S.market=modeTransfer.market;S.group='tracking';loadWatch();loadStockWatch();loadCustomLists();loadTableView();if(!safeResolve(S.market)){S.market={mode:'preset',preset:'daily',end:'latest'};storageBlocked=true;notify('原观察日期不在本次数据范围，已显示最新；未改写原存档。');}for(const [k,w] of Object.entries(S.windows))if(!safeResolve(w)){storageBlocked=true;delete S.windows[k];}if(!catalog.has(S.boardKey))S.boardKey=null;if(!catalog.has(S.chartKey))S.chartKey=null;
 chart=window.DailyChart.create({notify,onCursor:d=>syncCursor(d,'main'),initialRange:modeTransfer?.chartRange});$('snapshot-label').textContent='数据截至 '+meta.asof;$('history-coverage').textContent='行情 '+meta.calendar[0]+' 起 · 已有状态 '+meta.stateStart+' 起';$('history-coverage').title=IS_CONCEPT?'概念 Beta；早期采用首版成员快照，之后保存真实成员；未返回时按最近记录沿用并后台核实':'最多可查看最近 250 个交易日；早期状态含历史重建，不是当年实盘存档';$('snapshot-label').title=$('history-coverage').textContent+'；'+$('history-coverage').title+'。选区仅比较表现，不重跑策略。';
 windowUI('market');windowUI('board');marketChart.fit(resolve(S.market));boardChart.fit(resolve(boardWindow()));
 if(modeTransfer?.reverseKey){
  startStockReverse(modeTransfer.reverseKey);
  if(stockReverse)S.chartKey=stockReverse.anchor.key;
 }
 api('trend',{key:'market'}).then(data=>marketChart.setPoints(data.points,data.ma10,data.dailyChange)).catch(error=>notify(error.message));
 const boardRows=refreshBoards(),restored=S.boardKey?selectBoard(S.boardKey,{priceKey:S.chartKey||S.boardKey,keepIntent:true}):null;
 await Promise.all([boardRows,restored]);
 $('stock-export-action').disabled=false;document.body.dataset.ready='true';document.addEventListener('visibilitychange',syncMemberPolling);syncMemberPolling();
 window.HistoryView={getState:()=>JSON.parse(JSON.stringify(S)),chartView:()=>chart.view(),setCursor:d=>syncCursor(d,'market'),observation:()=>chart.observation(),rangeView:id=>{const r=id==='market'?marketChart:boardChart;return {start:r.start,end:r.end,observation:r.observation===null?null:meta.calendar[r.observation],ma10Points:r.ma10.size,selection:r.selection?.map(i=>({date:meta.calendar[i],x:r.x(i)})),hover:r.hover===null?null:{date:meta.calendar[r.hover],x:r.x(r.hover)}};}};
}
start().catch(e=>{if(document.body.dataset.layoutReady!=='true'){notify('页面初始化未完成，请刷新后重试；原设置未改动。');return;}notify('正在等待数据服务就绪，已保留原设置。');$('snapshot-label').textContent='正在连接数据服务…';setTimeout(boot,5000);});
})();
