// Private, durable email draft recovery. Local text is saved synchronously;
// IndexedDB mirrors the text and holds large attachments; Supabase keeps immutable versions.
const CHUNK = 262144;
const VERSION_TABLE = 'dflandscape_email_draft_versions';
const ATTACHMENT_TABLE = 'dflandscape_email_draft_attachment_chunks';
const LATEST_VIEW = 'dflandscape_email_drafts';
const newer = (a,b) => !b || a.saved_at > b.saved_at ||
  (a.saved_at === b.saved_at && a.version_id > b.version_id);
const uid = () => crypto.randomUUID();
export function createDraftBackup(supabase,userId,{onStatus=()=>{}}={}) {
  const prefix = 'dfl_draft_v2:' + userId + ':';
  const records = new Map(), pending = new Map(), attachmentMemory = new Map(), attachmentWrites = new Map();
  const synced = new Set(), uploaded = new Set(), flights = new Map();
  let dbPromise, initPromise, syncPromise, lastTimestamp=0;
  const key = (type,id) => prefix + type + ':' + id;
  function db(){
    if(!dbPromise) dbPromise=new Promise((resolve,reject)=>{
      if(!globalThis.indexedDB) return reject(new Error('Device file storage unavailable'));
      const req=indexedDB.open('dfl_email_draft_backup_v2',1);
      req.onupgradeneeded=()=>req.result.createObjectStore('backups');
      req.onsuccess=()=>resolve(req.result);
      req.onerror=()=>reject(req.error);
      req.onblocked=()=>reject(new Error('Device storage blocked'));
    }).catch(error=>{dbPromise=undefined;throw error});
    return dbPromise;
  }
  async function idbWrite(k,value){
    const d=await db();
    await new Promise((resolve,reject)=>{
      const tx=d.transaction('backups','readwrite');
      tx.objectStore('backups').put(value,k);
      tx.oncomplete=resolve;tx.onerror=()=>reject(tx.error);tx.onabort=()=>reject(tx.error);
    });
  }
  async function idbRead(k){
    const d=await db();
    return new Promise((resolve,reject)=>{
      const req=d.transaction('backups','readonly').objectStore('backups').get(k);
      req.onsuccess=()=>resolve(req.result);req.onerror=()=>reject(req.error);
    });
  }
  async function idbRecords(){
    const d=await db();
    return new Promise((resolve,reject)=>{
      const found=[];const req=d.transaction('backups','readonly').objectStore('backups').openCursor(IDBKeyRange.bound(prefix+'record:',prefix+'record:\uffff'));
      req.onsuccess=()=>{const c=req.result;if(!c)return resolve(found);found.push(c.value);c.continue()};
      req.onerror=()=>reject(req.error);
    });
  }
  function lsSet(k,value){try{localStorage.setItem(k,JSON.stringify(value));return true}catch{return false}}
  function lsGet(k){try{return JSON.parse(localStorage.getItem(k)||'null')}catch{return null}}
  function remember(row,dirty=false){
    if(!row||row.user_id!==userId||!row.draft_id||!row.payload)return;
    if(newer(row,records.get(row.draft_id)))records.set(row.draft_id,row);
    lastTimestamp=Math.max(lastTimestamp,Date.parse(row.saved_at)||0);
    if(dirty&&records.get(row.draft_id)?.version_id===row.version_id && !synced.has(row.version_id))pending.set(row.draft_id,row);
  }
  function persisted(row){
    remember(row,true);
    const textOK=lsSet(key('record',row.draft_id),row);
    const mirror=idbWrite(key('record',row.draft_id),row).then(()=>true,()=>false);
    return textOK?Promise.resolve(true):mirror;
  }
  function stamp(){lastTimestamp=Math.max(Date.now(),lastTimestamp+1);return new Date(lastTimestamp).toISOString()}
  function attachmentMeta(a){
    if(!a.backupId)a.backupId=uid();
    const base64=a.base64||String(a.dataUrl||'').split(',')[1]||'';
    if(!attachmentWrites.has(a.backupId) && (base64||Number(a.size)===0)){
      attachmentMemory.set(a.backupId,base64);
      const write=idbWrite(key('attachment',a.backupId),base64).then(()=>true,()=>lsSet(key('attachment',a.backupId),base64));
      attachmentWrites.set(a.backupId,write);
      write.then(ok=>{if(!ok)attachmentWrites.delete(a.backupId)});
    }
    return {id:a.backupId,filename:a.filename||'Attachment',mimeType:a.mimeType||'application/octet-stream',size:Number(a.size)||0,parts:Math.max(1,Math.ceil(base64.length/CHUNK))};
  }
  async function localAttachment(meta){
    if(attachmentMemory.has(meta.id))return attachmentMemory.get(meta.id);
    let b;try{b=await idbRead(key('attachment',meta.id))}catch{}
    if(typeof b!=='string')b=lsGet(key('attachment',meta.id));
    if(typeof b==='string'){attachmentMemory.set(meta.id,b);return b}
    return null;
  }
  function create(payload,attachments=[],previous=null,status='draft'){
    const data={...payload,attachments:attachments.map(attachmentMeta)};
    const mailbox=String(payload.from||previous?.mailbox_email||'').toLowerCase();
    // Programmatic closes/blur do not create redundant versions.
    if(previous&&previous.status===status&&JSON.stringify(previous.payload)===JSON.stringify(data))
      return {row:previous,local:ensureLocal(previous)};
    const row={version_id:uid(),draft_id:previous?.draft_id||uid(),user_id:userId,mailbox_email:mailbox,status,saved_at:stamp(),payload:data};
    const text=persisted(row);
    return {row,local:Promise.all([text,...data.attachments.map(m=>attachmentWrites.get(m.id)||localAttachment(m).then(v=>typeof v==='string'))]).then(xs=>xs.every(Boolean))};
  }
  async function ensureLocal(row){
    const meta=await persisted(row);
    const files=await Promise.all((row.payload.attachments||[]).map(async m=>{
      const pendingWrite=attachmentWrites.get(m.id);
      if(pendingWrite)return pendingWrite;
      let v;try{v=await idbRead(key('attachment',m.id))}catch{};if(typeof v!=='string')v=lsGet(key('attachment',m.id));return typeof v==='string';
    }));
    return meta&&files.every(Boolean);
  }
  function mark(previous,status,changes={}){
    const row={...previous,version_id:uid(),saved_at:stamp(),status,payload:{...previous.payload,...changes}};
    return {row,local:persisted(row)};
  }
  async function timed(query,ms=15000){
    const controller=new AbortController();
    const timer=setTimeout(()=>controller.abort(),ms);
    try{return await query.abortSignal(controller.signal)}finally{clearTimeout(timer)}
  }
  async function uploadAttachment(meta){
    if(uploaded.has(meta.id))return;
    const b=await localAttachment(meta);
    if(b===null){
      const {count,error}=await timed(supabase.from(ATTACHMENT_TABLE).select('part',{count:'exact',head:true}).eq('user_id',userId).eq('attachment_id',meta.id));
      if(error||count!==meta.parts)throw new Error('Attachment backup incomplete: '+meta.filename);
      uploaded.add(meta.id);return;
    }
    if(Math.max(1,Math.ceil(b.length/CHUNK))!==meta.parts)throw new Error('Attachment backup size mismatch');
    for(let i=0;i<meta.parts;i+=3){
      const rows=[];
      for(let j=i;j<Math.min(i+3,meta.parts);j++)rows.push({user_id:userId,attachment_id:meta.id,part:j,base64:b.slice(j*CHUNK,(j+1)*CHUNK)});
      const {error}=await timed(supabase.from(ATTACHMENT_TABLE).upsert(rows,{onConflict:'user_id,attachment_id,part',ignoreDuplicates:true}),30000);
      if(error)throw error;
    }
    uploaded.add(meta.id);
  }
  async function sync(row){
    if(!row)return false;
    if(synced.has(row.version_id))return true;
    if(flights.has(row.version_id))return flights.get(row.version_id);
    const flight=(async()=>{
      try{
        // Text must reach the server first, even if an attachment upload later fails.
        const {error}=await timed(supabase.from(VERSION_TABLE).upsert(row,{onConflict:'version_id',ignoreDuplicates:true}));
        if(error)throw error;
        for(const a of row.payload.attachments||[])await uploadAttachment(a);
        synced.add(row.version_id);
        lsSet(key('ack',row.draft_id),row.version_id);
        if(pending.get(row.draft_id)?.version_id===row.version_id)pending.delete(row.draft_id);
        onStatus(row,true);return true;
      }catch(error){onStatus(row,false,error);return false}
      finally{flights.delete(row.version_id)}
    })();
    flights.set(row.version_id,flight);
    return flight;
  }
  async function init(){
    if(initPromise)return initPromise;
    initPromise=(async()=>{
      try{
        for(const k of Object.keys(localStorage)){
          if(k.startsWith(prefix+'record:'))remember(lsGet(k),true);
        }
      }catch{}
      try{for(const row of await idbRecords())remember(row,true)}catch{}
      for(const row of records.values()){
        if(lsGet(key('ack',row.draft_id))===row.version_id){synced.add(row.version_id);pending.delete(row.draft_id)}
      }
      // Preserve legacy on-device copies; never delete the old draft key.
      const legacyPrefix='dfl_email_draft_v1:'+userId+':';
      try{
        for(const k of Object.keys(localStorage)){
          if(!k.startsWith(legacyPrefix)||lsGet(key('imported',k)))continue;
          const old=lsGet(k); if(!old||!old.from||!['to','cc','bcc','subject','body'].some(f=>String(old[f]||'').trim()))continue;
          const {row,local}=create(old,[]);if(await local)lsSet(key('imported',k),row.draft_id);
        }
      }catch{}
    })();
    return initPromise;
  }
  async function flush(){
    await init();
    if(syncPromise)return syncPromise;
    syncPromise=(async()=>{
      for(const row of [...pending.values()])await sync(row);
    })().finally(()=>{syncPromise=null});
    return syncPromise;
  }
  async function list(){
    await init();
    let connected=false;
    try{
      // View is one latest row per draft; immutable earlier revisions remain recoverable in SQL.
      const {data,error}=await timed(supabase.from(LATEST_VIEW).select('version_id,draft_id,user_id,mailbox_email,status,saved_at,payload').eq('user_id',userId).order('saved_at',{ascending:false}).limit(500),8000);
      if(error)throw error;
      for(const row of data||[]){
        remember(row,false);
        // Don't mark partial attachment uploads as confirmed; local pending records must retry.
        if(!pending.has(row.draft_id))synced.add(row.version_id);
      }
      connected=true;
    }catch{}
    return {rows:[...records.values()].sort((a,b)=>b.saved_at.localeCompare(a.saved_at)),connected};
  }
  async function restoreAttachments(row){
    const result=[];
    for(const meta of row.payload.attachments||[]){
      let b=await localAttachment(meta);
      if(b===null){
        const data=[];
        for(let i=0;i<meta.parts;i+=4){
          const {data:parts,error}=await timed(supabase.from(ATTACHMENT_TABLE).select('part,base64').eq('user_id',userId).eq('attachment_id',meta.id).gte('part',i).lt('part',i+4).order('part'),20000);
          if(error||!parts)throw new Error('Unable to recover attachment: '+meta.filename);
          data.push(...parts);
        }
        if(data.length!==meta.parts||data.some((p,i)=>p.part!==i))throw new Error('Unable to recover attachment: '+meta.filename);
        b=data.map(p=>p.base64).join('');
      }
      if(Math.max(1,Math.ceil(b.length/CHUNK))!==meta.parts)throw new Error('Attachment backup incomplete: '+meta.filename);
      result.push({backupId:meta.id,filename:meta.filename,mimeType:meta.mimeType,size:meta.size,base64:b,dataUrl:'data:'+meta.mimeType+';base64,'+b});
    }
    return result;
  }
  return {init,create,mark,sync,flush,list,restoreAttachments,ensureLocal,isSynced:row=>!!row&&synced.has(row.version_id)};
}

