import { baseUrl } from '../support/base-url.mjs';
import assert from 'node:assert/strict';
import {startBrowser} from '../support/cdp-browser.mjs';
const base=baseUrl;
async function json(path,init){const r=await fetch(base+path,{...init,signal:AbortSignal.timeout(60000)});return{response:r,data:await r.json()};}
const patch=dailyLimit=>json('/api/ai/settings',{method:'PATCH',headers:{'content-type':'application/json'},body:JSON.stringify({dailyLimit})});
const patchOffPeak=body=>json('/api/ai/settings',{method:'PATCH',headers:{'content-type':'application/json'},body:JSON.stringify(body)});
const original=(await json('/api/ai/settings')).data, before=(await json('/api/ai/status')).data;
const progress=(await json('/api/sync/progress')).data;
assert(!['running','cancelling'].includes(progress.run?.status),'Wait for the current sync before changing settings in this test.');
let browser;
try{
 for(const dailyLimit of [-1,2.5,'250',true])assert.equal((await patch(dailyLimit)).response.status,400);
 for(const dailyLimit of [0,250,null,original.dailyLimit]){
  const result=await patch(dailyLimit);assert.equal(result.response.status,200,JSON.stringify(result.data));
  assert.equal(result.data.dailyBudget.limit,dailyLimit);assert.equal(result.data.dailyBudget.used,before.dailyBudget.used);
  assert.equal(result.data.dailyBudget.remaining,dailyLimit===null?null:Math.max(0,dailyLimit-before.dailyBudget.used));
  assert.equal((await json('/api/ai/settings')).data.dailyLimit,dailyLimit);
 }
 // Off-peak review: validation, saving, and the status it reports.
 for(const body of [{offPeakOnly:'yes',peakWindows:[]},{offPeakOnly:true,peakWindows:['25:00-26:00']},{offPeakOnly:true,peakWindows:['04:00-01:00']},{offPeakOnly:true}])assert.equal((await patchOffPeak(body)).response.status,400,JSON.stringify(body));
 const offPeak=await patchOffPeak({offPeakOnly:true,peakWindows:['00:00-24:00']});assert.equal(offPeak.response.status,200,JSON.stringify(offPeak.data));
 const weekday=[1,2,3,4,5].includes(new Date().getUTCDay());
 assert.equal(offPeak.data.dailyBudget.peakNow,weekday,'a whole-day window is peak on weekdays');assert.deepEqual(offPeak.data.dailyBudget.peakWindows,['00:00-24:00']);
 const restoredPeak=await patchOffPeak({offPeakOnly:original.offPeakOnly,peakWindows:original.peakWindows});assert.equal(restoredPeak.response.status,200);
 assert.deepEqual((await json('/api/ai/settings')).data.peakWindows,original.peakWindows);
 // Exercise queue accounting with AI explicitly paused: only local rules/caches may run.
 await patch(0);
 const review=await json('/api/sync?reviewOnly=1',{method:'POST'});assert.equal(review.response.status,200);assert(!review.data.error,review.data.error);
 const screened=(await json('/api/ai/status')).data;
 assert.equal(screened.latestScreening.id,review.data.runId);assert.equal(screened.latestScreening.ai_requests,0);
 assert.equal(screened.dailyBudget.used,before.dailyBudget.used);
 await patch(original.dailyLimit);
 browser=await startBrowser('ai-settings-browser');
 const {targetId}=await browser.call('Target.createTarget',{url:'about:blank'});
 const {sessionId}=await browser.call('Target.attachToTarget',{targetId,flatten:true});
 const call=(method,params={})=>browser.call(method,params,sessionId);
 const errors=[];browser.listeners.add(m=>{if(m.sessionId===sessionId&&m.method==='Runtime.exceptionThrown')errors.push(m.params.exceptionDetails.text);});
 await call('Page.enable');await call('Runtime.enable');
 async function evaluate(expression){const d=await call('Runtime.evaluate',{expression,returnByValue:true,awaitPromise:true});if(d.exceptionDetails)throw new Error(d.exceptionDetails.text);return d.result.value;}
 async function until(expression,label){for(let i=0;i<120;i++){if(await evaluate(expression))return;await new Promise(r=>setTimeout(r,100));}throw new Error('Timed out: '+label);}
 async function fill(value){await evaluate(`(()=>{const input=document.querySelector('#daily-ai-limit');Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(input,${JSON.stringify(String(value))});input.dispatchEvent(new Event('input',{bubbles:true}));input.dispatchEvent(new Event('change',{bubbles:true}));})()`);}
 const submit=()=>evaluate(`document.querySelector('form[aria-label="每日 AI 筛选额度设置"]').requestSubmit()`);
 await call('Page.navigate',{url:base+'/settings/screening'});await until(`!!document.querySelector('#daily-ai-limit')`,'settings form');
 if(await evaluate(`document.querySelector('form[aria-label="每日 AI 筛选额度设置"] input[type=checkbox]').checked`))await evaluate(`document.querySelector('form[aria-label="每日 AI 筛选额度设置"] input[type=checkbox]').click()`);
 await fill(250);await submit();await until(`document.querySelector('section[aria-label="AI 筛选状态"]').textContent.includes('每日上限 250 ·')`,'save chosen quota');
 await call('Page.reload');await until(`document.querySelector('#daily-ai-limit')?.value==='250'`,'quota survives reload');
 await evaluate(`document.querySelector('form[aria-label="每日 AI 筛选额度设置"] input[type=checkbox]').click()`);await submit();
 await until(`document.querySelector('section[aria-label="AI 筛选状态"]').textContent.includes('每日上限 不限 ·')`,'unlimited mode');
 assert(await evaluate(`document.querySelector('#daily-ai-limit').disabled`));
 await evaluate(`document.querySelector('form[aria-label="每日 AI 筛选额度设置"] input[type=checkbox]').click()`);await fill(0);await submit();
 await until(`document.querySelector('section[aria-label="AI 筛选状态"]').textContent.includes('每日上限 0 ·')`,'pause mode');
 assert.equal((await json('/api/ai/settings')).data.dailyLimit,0);
 // Off-peak form: toggle and save from the page; the status badge is shown.
 assert(await evaluate(`!!document.querySelector('form[aria-label="错峰审核设置"] [role=status]')`),'peak / off-peak badge');
 const toggleOffPeak=async()=>{await evaluate(`document.querySelector('#off-peak-only').click()`);await evaluate(`document.querySelector('form[aria-label="错峰审核设置"]').requestSubmit()`);};
 await toggleOffPeak();await until(`[...document.querySelectorAll('form[aria-label="错峰审核设置"] [role=status]')].some(e=>e.textContent.includes('已保存'))`,'save off-peak');
 assert.equal((await json('/api/ai/settings')).data.offPeakOnly,!original.offPeakOnly);
 await toggleOffPeak();await until(`document.querySelector('#off-peak-only').checked===${original.offPeakOnly}`,'off-peak back');
 for(let i=0;i<50&&(await json('/api/ai/settings')).data.offPeakOnly!==original.offPeakOnly;i++)await new Promise(r=>setTimeout(r,100));
 assert.equal((await json('/api/ai/settings')).data.offPeakOnly,original.offPeakOnly);
 await call('Emulation.setDeviceMetricsOverride',{width:414,height:896,deviceScaleFactor:1,mobile:true});
 await call('Page.navigate',{url:base+'/settings/screening'});await until(`document.querySelector('#daily-ai-limit')?.value==='0'`,'mobile persistence');
 assert(await evaluate('document.documentElement.scrollWidth<=innerWidth+2'),'Settings should fit mobile width');
 assert.equal(errors.length,0,JSON.stringify(errors));
 console.log(JSON.stringify({pass:true,invalidInput:true,offPeak:true,configurableQuota:true,unlimited:true,paused:true,reload:true,mobile:true,coarseRequests:screened.latestScreening.ai_requests}));
}finally{
 const restored=await patch(original.dailyLimit);assert.equal(restored.response.status,200,'Restore the original quota');
 assert.equal((await patchOffPeak({offPeakOnly:original.offPeakOnly,peakWindows:original.peakWindows})).response.status,200,'Restore off-peak settings');
 if(browser)await browser.close();
}
const after=(await json('/api/ai/status')).data;
assert.equal(after.dailyBudget.limit,original.dailyLimit);assert.equal(after.dailyBudget.used,before.dailyBudget.used);
assert.equal(after.usage.reduce((n,r)=>n+r.calls,0),before.usage.reduce((n,r)=>n+r.calls,0));
console.log(JSON.stringify({restoredLimit:after.dailyBudget.limit,usedUnchanged:after.dailyBudget.used,paidAiRequestsAdded:0}));
