import assert from 'node:assert/strict'
import fs from 'node:fs'
import vm from 'node:vm'
const code=fs.readFileSync(new URL('./update-manager.js',import.meta.url),'utf8')
async function scenario(server,{safe=true}={}){
  let notices=0,removed=0,reloaded=0,fetches=0,callbacks={},intervals=[],anchor
  let body={append(el){notices++;anchor=el}}
  const doc={querySelector(q){if(q.includes('dfl-app-version'))return{content:'2026.12.16.1'};return null},querySelectorAll(){return[]},createElement(){return {setAttribute(){},querySelector(q){return callbacks[q]||(callbacks[q]={})},remove(){removed++}}},body,addEventListener(){},activeElement:null}
  const env={document:doc,window:{dflCanApplyUpdate:()=>safe,addEventListener(){}},navigator:{onLine:true},location:{href:'https://example.test/mail.html',replace(){reloaded++}},history:{replaceState(){}},URL,Date,fetch:async()=>{fetches++;if(server==='network')throw Error('offline');return {ok:server!=='http-fail',json:async()=>({version:server})}},setInterval(fn){intervals.push(fn)},setTimeout(fn){callbacks.initial=fn}}
  vm.runInNewContext(code,env)
  await callbacks.initial()
  return {get notices(){return notices},get removed(){return removed},get reloaded(){return reloaded},get fetches(){return fetches},later(){callbacks['[data-later]'].onclick()},apply(){return callbacks['[data-update]'].onclick()},setSafe(v){safe=v;intervals.at(-1)()}}
}
for(const version of ['network','http-fail','invalid','2026.12.16.1','2026.12.15.9']){
 const s=await scenario(version);assert.equal(s.notices,0);assert.equal(s.reloaded,0)
}
const next=await scenario('2026.12.16.2',{safe:false})
assert.equal(next.notices,0)
next.setSafe(true);assert.equal(next.notices,1)
next.later();next.setSafe(true);assert.equal(next.notices,1)
const approve=await scenario('2026.12.17.1')
assert.equal(approve.notices,1);assert.equal(approve.reloaded,0)
await approve.apply();assert.equal(approve.reloaded,1)
console.log('PASS: same version, network failure, invalid version, real newer release, postpone, dismiss, explicit reload.')
