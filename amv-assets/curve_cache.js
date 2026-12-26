'use strict';
// Lossless curve snapshots survive view switches; directory identities never mix.
const curveSnapshots=new Map();
function clearCurveSnapshots(){curveSnapshots.clear();}
function curveFamily(route,query){return JSON.stringify([route,Object.entries(query).filter(([k])=>!['version','quote_revision','amv_revision','archive_generation','async','cursor'].includes(k)).sort()]);}
function curvePatch(base,operations){let value=structuredClone(base);for(const op of operations){if(!Array.isArray(op.path)||op.path.some(k=>['__proto__','constructor','prototype'].includes(k)))throw Error('曲线增量路径无效');let parent=value;for(const key of op.path.slice(0,-1)){if(parent==null||!Object.hasOwn(parent,key))throw Error('曲线增量基准缺失');parent=parent[key];}const key=op.path.at(-1),old=op.path.length?parent[key]:value;let next;if(op.op==='tail'){if(!Array.isArray(old)||!Number.isInteger(op.from)||op.from<0||op.from>old.length)throw Error('曲线增量范围无效');next=old.slice(0,op.from).concat(op.items);}else if(op.op==='set')next=op.value;else if(op.op==='remove'){delete parent[key];continue;}else throw Error('曲线增量操作无效');if(op.path.length)parent[key]=next;else value=next;}return value;}
function curveAccept(family,envelope){let data;if(envelope.curveFull)data=envelope.curveFull;else{const prior=curveSnapshots.get(family);if(!prior||prior.token!==envelope.curveBase)throw Error('曲线缓存基准已变化');data=curvePatch(prior.data,envelope.curvePatch);}curveSnapshots.delete(family);curveSnapshots.set(family,{token:envelope.curveToken,data});while(curveSnapshots.size>48)curveSnapshots.delete(curveSnapshots.keys().next().value);return data;}
function waitCurve(ms,signal){return new Promise((resolve,reject)=>{const abort=()=>{clearTimeout(timer);reject(new DOMException('请求已取消','AbortError'));},timer=setTimeout(()=>{signal.removeEventListener('abort',abort);resolve();},ms);signal.addEventListener('abort',abort,{once:true});if(signal.aborted)abort();});}
async function fetchCurve(route,query,signal,{deferCache=false,background=false,deadline}={}){
 const family=curveFamily(route,query);
 const prior=deferCache?null:curveSnapshots.get(family);
 const q={...query,async:'1',cursor:prior?.token||''};
 for(;;){
  deadline?.check();
  const {response,data:envelope}=typeof readWorkbenchJSON==='function'?
   await readWorkbenchJSON(route,q,signal,background):await readCurveJSON(route,q,signal);
  signal.throwIfAborted();
  if(!response.ok)return {response,data:envelope};
  deadline?.check();
  if(response.status===202){
   if(!['evolution','major-index'].includes(route)||envelope?.pending!==true||envelope.error||envelope.refresh)
    throw Error('图表准备状态异常，请重试');
   if(envelope.generation!==undefined&&envelope.generation!==q.generation)throw Error('数据目录已更新，请刷新页面');
   const pinned=q.view==='live'||q.view==='intraday';
   if(pinned&&q.version&&envelope.liveVersion!==undefined&&envelope.liveVersion!==q.version)
    throw Error('快照版本不一致，请重试');
   // Legacy pending responses may still poll, but cannot extend the timeout.
   const confirmed=q.generation&&envelope.generation===q.generation&&(!pinned||q.version&&envelope.liveVersion===q.version);
   const delay=envelope.retryAfterMs??1000;
   if(!Number.isSafeInteger(delay)||delay<=0||delay>10000)throw Error('图表等待时间异常，请重试');
   const elapsed=confirmed&&!background?deadline?.pending()||0:0;
   // Keep well inside the server's 15 s pending-interest window.
   const interval=elapsed>=30000?5000:elapsed>=10000?2000:300;
   await waitCurve(Math.max(interval,delay)+(elapsed>=10000?Math.random()*400:0),signal);
   continue;
  }
  if(envelope?.pending===true)throw Error('图表准备状态异常，请重试');
  if(deferCache){
   if(!envelope.curveToken)return {response,data:envelope,remember:()=>curveSnapshots.delete(family)};
   if(!envelope.curveFull)throw Error('曲线缓存基准已变化');
   return {response,data:envelope.curveFull,remember:()=>curveAccept(family,envelope)};
  }
  if(!envelope.curveToken){
   curveSnapshots.delete(family);
   return {response,data:envelope};
  }
  try{return {response,data:curveAccept(family,envelope)};}
  catch(error){if(!q.cursor)throw error;q.cursor='';}
 }
}
async function readCurveJSON(route,q,signal){
 const response=await fetch('/api/'+route+'?'+new URLSearchParams(q),{signal});
 return {response,data:await response.json()};
}
