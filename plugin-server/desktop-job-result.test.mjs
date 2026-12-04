import test from 'node:test';
import assert from 'node:assert/strict';
import {cleanJob} from './job-view.mjs';

const completed=(op,data)=>({jobId:'test-job',status:'ok',finishedAt:1,exitCode:0,toolMeta:{kind:'desktop',op},resultData:data});
const read=j=>cleanJob(j,{includeDesktopResult:true});

test('completed asynchronous windows job returns sanitized result',()=>{
  const result=read(completed('windows',{windows:[{title:'Test window',pid:5}],accountId:'internal',token:'synthetic'}));
  assert.equal(result.resultState,'available');
  assert.deepEqual(result.data,{windows:[{title:'Test window'}]});
});
test('live-open returns its semantic session identifier',()=>{
  assert.deepEqual(read(completed('live-open',{semanticSessionId:'test-session'})).data,{semanticSessionId:'test-session'});
});
test('bounded frame and observe return results',()=>{
  for(const op of ['frame','observe']) assert.equal(read(completed(op,{frame:{width:640}})).resultState,'available');
});
test('running job does not expose result',()=>{
  const r=read({...completed('windows',{windows:[]}),finishedAt:null,status:'running',exitCode:null});
  assert.equal(r.resultState,'pending'); assert.equal('data' in r,false);
});
test('failed or interrupted jobs do not expose payload',()=>{
  for(const status of ['error','cancelled','interrupted','unknown','timeout']){
    const r=read({...completed('windows',{private:'test'}),status,exitCode:1});
    assert.equal('data' in r,false); assert.equal(r.resultState,'unavailable');
  }
});
test('metadata-only durable job reports unavailable, without storing payload',()=>{
  const r=read({jobId:'test',workerClass:'desktop',status:'ok',finishedAt:1,exitCode:0});
  assert.equal(r.resultState,'unavailable'); assert.equal('data' in r,false);
});
test('non-desktop and desktop input operations keep old metadata contract',()=>{
  for(const j of [{...completed('windows',{x:1}),toolMeta:{kind:'filesystem',op:'read'}},completed('act',{x:1})]){
    assert.deepEqual(read(j),cleanJob(j)); assert.equal('data' in read(j),false);
  }
});
test('shared default view does not expose payload',()=>{
  assert.equal('data' in cleanJob(completed('windows',{windows:[]})),false);
});
test('oversized result fails closed without partial data',()=>{
  const r=read(completed('frame',{image:'x'.repeat(1024*1024+1)}));
  assert.equal(r.resultState,'too_large'); assert.equal('data' in r,false);
});
test('missing payload is not represented as successful data',()=>{
  const r=read(completed('windows',null));
  assert.equal(r.resultState,'unavailable'); assert.equal('data' in r,false);
});
