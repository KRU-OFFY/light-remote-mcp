import {sanitizeForMcp} from './response-sanitizer.mjs';

const DESKTOP_RESULT_OPS=new Set(['windows','frame','observe','live-open']);
const MAX_DESKTOP_RESULT_BYTES=1024*1024;

// Only the authorized job-read path opts in. Never persist desktop payloads.
function desktopResultView(j,state){
  const isDesktop=j.toolMeta?.kind==='desktop';
  if(!isDesktop&&j.workerClass!=='desktop')return {};
  if(isDesktop&&!DESKTOP_RESULT_OPS.has(j.toolMeta.op))return {};
  if(!j.finishedAt&&['running','queued'].includes(state))return {resultState:'pending'};
  if(state!=='ok'||!j.finishedAt||j.exitCode!==0||!isDesktop||
     !j.resultData||typeof j.resultData!=='object'||Array.isArray(j.resultData)||j.resultData.ok===false)
    return {resultState:'unavailable'};
  if(Buffer.byteLength(JSON.stringify(j.resultData),'utf8')>MAX_DESKTOP_RESULT_BYTES)
    return {resultState:'too_large'};
  const data=sanitizeForMcp(j.resultData);
  if(Buffer.byteLength(JSON.stringify(data),'utf8')>MAX_DESKTOP_RESULT_BYTES)
    return {resultState:'too_large'};
  return {resultState:'available',data};
}

// Shared shape for live and durable Gold job views.
// A recovered `interrupted` job has an unknown OS effect; do not present it
// as either definitely running or definitely stopped.
export function cleanJob(j={}, {includeDesktopResult=false}={}){
  const state=j.state||j.status||null;
  const effectUnknown=state==='interrupted'||state==='unknown';
  const stopRequestedAt=Number.isSafeInteger(j.stopRequestedAt)&&j.stopRequestedAt>0?j.stopRequestedAt:null;
  return {
    jobId:j.jobId,
    state,
    running:effectUnknown?null:!j.finishedAt,
    ...(effectUnknown?{effectUnknown:true}:{}),
    ...(stopRequestedAt?{stopRequestedAt,
      stopRequestVerified:state==='cancelled'&&j.exitCode===130}:{}),
    exitCode:j.exitCode??null,
    ...(includeDesktopResult?desktopResultView(j,state):{})
  };
}
