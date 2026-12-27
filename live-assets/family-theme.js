/* Industry-history route only. No data, storage migration or cross-site writes. */
(()=>{'use strict';
 const root=document.documentElement,KEY='onechart-theme';
 let initial='dark';try{const saved=localStorage.getItem(KEY);if(['light','dark'].includes(saved))initial=saved;}catch(_){}
 root.dataset.theme=window.OneChartTheme?.mode||initial;
 // Read once per theme, never query computed styles inside a canvas loop.
 const palettes=new Map();
 function palette(){
  const theme=root.dataset.theme;
  if(!palettes.has(theme)){
   const style=getComputedStyle(root),tone=name=>style.getPropertyValue('--'+name).trim();
   const p={};
   for(const role of ['text','muted','neutral','accent','gold','cyan','purple','up','down','grid','cursor','axis','observation'])p[role]=tone(role);
   const first=tone('series-first'),second=tone('series-second'),chartUp=tone('chart-up');
   palettes.set(theme,{...p,chartUp,chartDown:tone('chart-down'),popup:tone('selected'),popupText:p.text,surface:tone('plot'),
    selection:p.accent,draw:p.accent,drawStrong:p.text,label:tone('panel'),main:chartUp,average:p.text,reference:p.axis,
    momentum:tone('momentum'),MA5:first,MA10:second,MA20:p.gold,EMA12:first,EMA50:second,BBI:p.purple,AMV:chartUp,AMV_LINE10:p.text,
    AMV_LINE20:p.cyan,DIF:p.gold,DEA:p.accent,J:p.purple,RSI3:p.accent});
  }
  return palettes.get(theme);
 }
 const roles={'#2b3745':'grid','#a0adbc':'muted','#d8e1eb':'text','#ed797f':'up','#68bc9b':'down','#eef2f6':'neutral','#e5bb65':'observation','#8193a7':'cursor','#526376':'axis','#34495b':'popup','#edf2f7':'popupText','#91b6d0':'selection','#8bb5cf':'selection','#425163':'grid','#8797a8':'reference','#19222d':'surface','#b3d5ed':'drawStrong','#85b1ce':'draw','#182633':'label','#9fb7c9':'main','#6bb6b2':'average','#c0ccd7':'cursor'};
 function paint(hex){const key=hex.toLowerCase(),base=key.slice(0,7),role=roles[base];return role?palette()[role]+key.slice(7):hex;}
 function updateButton(){const b=document.getElementById('theme-toggle');if(!b)return;const light=root.dataset.theme==='light';b.title=b.ariaLabel='切换至'+(light?'夜间':'日间')+'模式';b.setAttribute('aria-pressed',String(light));}
 function setTheme(theme,persist=false){if(!['light','dark'].includes(theme))return;root.dataset.theme=theme;updateButton();if(persist)try{localStorage.setItem(KEY,theme);}catch(_){document.getElementById('theme-toggle').title+='（本次有效，浏览器未保存）';}window.dispatchEvent(new Event('industry-theme-change'));}
 function mount(){
  const workspace=document.querySelector('.workspace');
  if(window.OneChartTheme){
   window.addEventListener('onechart-theme-change',()=>setTheme(window.OneChartTheme.mode));
  }else{
   document.getElementById('theme-toggle').onclick=()=>setTheme(root.dataset.theme==='light'?'dark':'light',true);
  }
  updateButton();
  const foot=document.createElement('footer');foot.className='page-footer';foot.innerHTML='<span>OneChart · 板块洞察</span><span>仅供学习研究，不构成任何投资建议</span>';workspace.append(foot);
 }
 if(!window.OneChartTheme)window.addEventListener('storage',e=>{if(e.key===KEY&&['light','dark'].includes(e.newValue))setTheme(e.newValue);});
 window.IndustryTheme={paint,series:key=>palette()[key],seriesText:key=>root.dataset.theme==='dark'&&key==='AMV'?palette().up:palette()[key],palette,mount};
})();
