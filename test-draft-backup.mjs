import assert from 'node:assert/strict';
import {createDraftBackup} from './draft-backup.js';
function local(){return {setItem(k,v){Object.defineProperty(this,k,{value:String(v),writable:true,enumerable:true,configurable:true})},getItem(k){return typeof this[k]==='string'?this[k]:null},removeItem(k){delete this[k]}}}
globalThis.localStorage=local();
const server={versions:new Map(),chunks:new Map(),online:true,from(table){
 let operation='select',rows,filter=[],head=false;
 const b={upsert(x){operation='insert';rows=Array.isArray(x)?x:[x];return b},select(_,opts){head=!!opts?.head;return b},eq(k,v){filter.push(x=>x[k]===v);return b},gte(k,v){filter.push(x=>x[k]>=v);return b},lt(k,v){filter.push(x=>x[k]<v);return b},order(){return b},limit(){return b},abortSignal(){if(!server.online)return Promise.resolve({error:new Error('offline')});
 if(operation==='insert'){for(const r of rows){const map=table.endsWith('versions')?server.versions:server.chunks;const key=r.version_id||[r.user_id,r.attachment_id,r.part].join(':');if(!map.has(key))map.set(key,structuredClone(r))}return Promise.resolve({error:null})}
 let data;if(table==='dflandscape_email_drafts'){const latest=new Map();for(const row of server.versions.values()){const p=latest.get(row.draft_id);if(!p||row.saved_at>p.saved_at)latest.set(row.draft_id,row)}data=[...latest.values()]}else data=[...server.chunks.values()];
 data=data.filter(r=>filter.every(f=>f(r))).sort((a,b)=>(a.part||0)-(b.part||0));return Promise.resolve({data:head?null:data,count:data.length,error:null})}};return b}};
const user='aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const store=createDraftBackup(server,user);
await store.init();
const data={from:'don@dflandscape.com',to:'test@example.invalid',subject:'test draft',body:'first text'};
const attachment={filename:'test.txt',size:4,mimeType:'text/plain',base64:'dGVzdA=='};
const a=store.create(data,[attachment]);assert.equal(await a.local,true);assert.equal(await store.sync(a.row),true);
assert.equal(server.versions.size,1);assert.equal(server.chunks.size,1);
server.online=false;
const b=store.create({...data,body:'offline text'},[attachment],a.row);assert.equal(await b.local,true);assert.equal(await store.sync(b.row),false);
assert.ok(Object.keys(localStorage).some(k=>k.includes(':record:')&&localStorage[k].includes('offline text')));
const reopened=createDraftBackup(server,user);await reopened.init();assert.equal((await reopened.list()).rows[0].payload.body,'offline text');
server.online=true;await reopened.flush();assert.equal(server.versions.size,2);
const queued=reopened.mark(b.row,'queued');assert.equal(await queued.local,true);assert.equal(await reopened.sync(queued.row),true);
const undo=reopened.mark(queued.row,'draft');assert.equal(await undo.local,true);assert.equal(await reopened.sync(undo.row),true);
const unknown=reopened.mark(undo.row,'delivery_unknown');await unknown.local;await reopened.sync(unknown.row);
assert.equal((await reopened.list()).rows[0].status,'delivery_unknown');
const sent=reopened.mark(unknown.row,'sent');await sent.local;await reopened.sync(sent.row);
assert.equal(server.versions.size,6);
globalThis.localStorage=local();const fresh=createDraftBackup(server,user);const remote=await fresh.list();assert.equal(remote.rows[0].status,'sent');assert.equal(remote.rows[0].payload.body,'offline text');
const files=await fresh.restoreAttachments(remote.rows[0]);assert.equal(files[0].base64,'dGVzdA==');
console.log('PASS: immediate local copy, server backup, offline restart/retry, immutable revisions, queued, undo, unknown delivery, sent backup, remote attachment restore.');
