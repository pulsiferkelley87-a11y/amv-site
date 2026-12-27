'use strict';
// Asia/Shanghai is UTC+8 for current A-share sessions; no browser-local weekday guesses.
function tradingRefreshPhase(calendar,now){
 const day=new Date(now+28800000).toISOString().slice(0,10),at=(date,time='00:00')=>Date.parse(date+'T'+time+':00+08:00'),tomorrow=new Date(now+28800000+86400000).toISOString().slice(0,10),dates=new Map();
 if(calendar?.source==='Tushare trade_cal'&&calendar.exchange==='SSE'&&Array.isArray(calendar.dates))for(const row of calendar.dates){if(Array.isArray(row)&&/^\d{4}-\d{2}-\d{2}$/.test(row[0])&&[0,1].includes(row[1]))dates.set(row[0],row[1]);}
 let mode='unknown',label='日历待确认 · 约每小时检查',boundary=at(tomorrow);
 if(dates.get(day)===0){mode='off';label='非交易日 · 自动刷新暂停';const next=[...dates].filter(([date,flag])=>date>day&&flag===1).map(([date])=>date).sort()[0],last=[...dates.keys()].sort().at(-1);boundary=next?at(next):last?at(new Date(at(last)+86400000+28800000).toISOString().slice(0,10)):at(tomorrow);}
 else if(dates.get(day)===1){
  if(now<at(day,'09:30')){mode='hourly';label='盘前 · 约每小时自动刷新';boundary=at(day,'09:30');}
  else if(now<at(day,'11:30')){mode='trading';label='每2分钟自动刷新';boundary=at(day,'11:30');}
  else if(now<at(day,'13:00')){mode='lunch';label='午休 · 约每30分钟自动刷新';boundary=at(day,'13:00');}
  else if(now<at(day,'15:00')){mode='trading';label='每2分钟自动刷新';boundary=at(day,'15:00');}
  else{mode='hourly';label='盘后 · 约每小时自动刷新';}
 }
 return {mode,label,boundary,key:day+'|'+mode+'|'+boundary};
}
function autoRefreshPlan(calendar,now,random=Math.random(),afterRead=false){
 const phase=tradingRefreshPhase(calendar,now),r=Math.min(.999999,Math.max(0,random));
 if(phase.mode==='off')return {...phase,kind:'replan',delay:Math.max(500,Math.min(86400000,phase.boundary-now))};
 const wait=phase.mode==='trading'?(afterRead?120000:r*120000):phase.mode==='lunch'?(afterRead?1800000:r*1800000):1800000+r*3600000;
 return {...phase,kind:phase.boundary-now<=wait?'replan':'refresh',delay:Math.max(500,Math.floor(Math.min(wait,phase.boundary-now)))};
}
