// Multi-mailbox patch for mail.js.
// Replace the existing account bootstrap/callMailFunction usage with this version,
// or use this file as a full replacement if your current UI element IDs match mail.html.
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2'
import { mountEmail, plainEmail } from './email-renderer.js?v=2026.12.16.2'
import { createDraftBackup } from './draft-backup.js?v=20261215-hostinger-v4'
const SUPABASE_URL='https://wfxuxrvygyzonkflpwoq.supabase.co'
const SUPABASE_PUBLISHABLE_KEY='sb_publishable_e2h4t8AvCobzftt36UrDbw_NJGq8qlJ'
const supabase=createClient(SUPABASE_URL,SUPABASE_PUBLISHABLE_KEY)
const {data:{session}}=await supabase.auth.getSession()
if(!session?.user){location.replace('index.html');throw new Error('Not authenticated')}

let accounts=[],activeAccount=null,activeFolder='Inbox',activeMessageId=null,currentMessages=[],activeMessage=null
let allInboxesMode=true
let viewLoadedKey='', activeListRequest=0, listScrollByView=new Map(), readerRequest=0, mailboxPages={}
let conversationView=localStorage.getItem('dfl_conversations_v1:'+session.user.id)==='true'
const dateCompare=(a,b)=>((Date.parse(a.date)||0)-(Date.parse(b.date)||0))*(mailSort?.value==='oldest'?1:-1)
const combinedFolder=()=>activeFolder==='Inbox'||activeFolder==='Sent'
const combinedFolderActive=()=>combinedFolder()&&allInboxesMode
const folderHeading=()=>combinedFolderActive()?(activeFolder==='Sent'?'All sent':'All inboxes'):(activeFolder==='Junk'?'Spam':activeFolder)
const folderAddress=()=>combinedFolderActive()?accounts.map(a=>a.email).join(' · '):(activeAccount?.email||'')
function updateMailboxAddress(){
  const full=folderAddress()
  mailboxAddress.replaceChildren()
  const desktop=document.createElement('span')
  desktop.className='mailbox-address-full';desktop.textContent=full
  const compact=document.createElement('span')
  compact.className='mailbox-address-compact'
  compact.textContent=combinedFolderActive()?accounts.length+' '+(accounts.length===1?'mailbox':'mailboxes'):full
  mailboxAddress.append(desktop,compact)
}

const sessionMailboxCache=new Map()
function sessionMailboxCacheKey(mailbox=activeAccount?.email,folder=activeFolder){
  if(allInboxesMode&&(folder==='Inbox'||folder==='Sent'))return `ALL|${folder}|${mailSort?.value||'newest'}`
  return mailbox?`${mailbox}|${folder}|${mailSort?.value||'newest'}`:''
}
function saveSessionMailboxCache(){
  if(!activeAccount||(searchInput?.value||'').trim()||viewLoadedKey!==listViewKey())return
  const key=sessionMailboxCacheKey()
  if(!key)return
  sessionMailboxCache.set(key,{
    messages:currentMessages.map(message=>({...message})),
    hasMore:mailHasMore, page:mailPage, cursor:mailboxPages
  })
}
function restoreSessionMailboxCache(){
  const key=sessionMailboxCacheKey()
  const cached=key?sessionMailboxCache.get(key):null
  if(!cached)return false
  currentMessages=(cached.messages||[]).map(message=>({...message}))
  mailHasMore=cached.hasMore===true
  mailPage=cached.page||1
  mailboxPages=cached.cursor||{}
  viewLoadedKey=listViewKey()
  return true
}
function updateOpenMessageUrl(mailbox='',folder='',uid=''){
  const url=new URL(location.href)

  if(mailbox)url.searchParams.set('mailbox',mailbox)
  else url.searchParams.delete('mailbox')

  if(folder)url.searchParams.set('folder',folder)
  else url.searchParams.delete('folder')

  if(uid)url.searchParams.set('uid',String(uid))
  else url.searchParams.delete('uid')

  url.searchParams.set('viewFolder',activeFolder)
  url.searchParams.set('viewMailbox',activeAccount?.email||'')
  url.searchParams.set('viewCombined',allInboxesMode?'1':'0')
  history.replaceState(history.state||{},'',url.pathname+url.search+url.hash)
}
function saveOpenMessage(){
  if(!activeMessageId)return
  const row=findMessage(activeMessageId)
  const mailbox=activeMessage?.mailbox_email||row?.mailbox_email||activeAccount?.email||''
  const uid=activeMessage?.uid||row?.uid||messageUid(activeMessageId)
  updateOpenMessageUrl(
    mailbox,
    activeMessage?.sourceFolder||row?.sourceFolder||activeFolder,
    uid
  )
}
function clearOpenMessage(){
  const url=new URL(location.href)
  url.searchParams.delete('mailbox')
  url.searchParams.delete('folder')
  url.searchParams.delete('uid')
  url.searchParams.set('viewFolder',activeFolder)
  url.searchParams.set('viewMailbox',activeAccount?.email||'')
  url.searchParams.set('viewCombined',allInboxesMode?'1':'0')
  history.replaceState({...history.state,mailReaderEntry:false},'',url.pathname+url.search+url.hash)
}
function getSavedOpenMessage(){
  const params=new URLSearchParams(location.search)
  const mailbox=params.get('mailbox')||''
  const folder=params.get('folder')||''
  const uid=params.get('uid')||''
  const viewFolder=params.get('viewFolder')
  const viewMailbox=params.get('viewMailbox')
  const viewCombined=params.get('viewCombined')
  return mailbox||folder||uid||viewFolder?{mailbox,folder,uid,viewFolder,viewMailbox,viewCombined}:null
}
let selectedIds=new Set(),selectionMode=false,longPressTimer=null
let mailPage=0,mailPageSize=20,mailHasMore=false,mailLoading=false,searchTimer=null
const accountList=document.getElementById('accountList'),mailboxHeading=document.getElementById('mailboxHeading'),mailboxAddress=document.getElementById('mailboxAddress')
const messageList=document.getElementById('messageList'),readerPanel=document.getElementById('readerPanel'),searchInput=document.getElementById('searchInput'),mailFilter=document.getElementById('mailFilter'),mailSort=document.getElementById('mailSort'),loadMoreWrap=document.getElementById('loadMoreWrap'),loadMoreBtn=document.getElementById('loadMoreBtn'),pullRefreshIndicator=document.getElementById('pullRefreshIndicator'),composeModal=document.getElementById('composeModal'),composeFrom=document.getElementById('composeFrom')
const composeTo=document.getElementById('composeTo'),composeCc=document.getElementById('composeCc'),composeBcc=document.getElementById('composeBcc'),composeSubject=document.getElementById('composeSubject'),composeBody=document.getElementById('composeBody'),composeDraftNote=document.getElementById('composeDraftNote')
const composeAttachmentInput=document.getElementById('composeAttachmentInput'),composeAttachmentList=document.getElementById('composeAttachmentList'),attachmentPreviewModal=document.getElementById('attachmentPreviewModal'),attachmentPreviewBody=document.getElementById('attachmentPreviewBody'),attachmentPreviewTitle=document.getElementById('attachmentPreviewTitle')
let composeAttachments=[]
let composeDirty=false,draftSaveTimer=null,composeOpenedFromDraft=false,composeMailboxBeforeChange=''
let composeDraftRecord=null,restoringDraft=false,attachmentReads=0,activeSendingDraftId=null,composeLocalSaved=false,composeRequiresReview=false,sendInProgress=false,sendPreparing=false,providerDraftsMode=false,showDeletedDrafts=false
let draftRows=[],draftListRequest=0,draftSyncTimer=null
window.dflCanApplyUpdate=()=>!sendPreparing&&!sendInProgress&&!attachmentReads&&!pendingUndoPayload&&composeModal?.classList.contains('hidden')&&!readerPanel?.classList.contains('mobile-open')&&emailFullscreenModal?.classList.contains('hidden')&&attachmentPreviewModal?.classList.contains('hidden')
const providerDraftQueue=new Map(),providerDraftAck=new Map()
let providerMirrorsRunning=false,providerSentRunning=false,providerMirrorTimer=null
function mirrorKey(row){return row.mailbox_email+'|'+row.draft_id}
function queueProviderDraft(row){
  if(!row||!['draft','delivery_unknown','sent','discarded'].includes(row.status))return
  const key=mirrorKey(row)
  if(providerDraftAck.get(key)===row.version_id)return
  const old=providerDraftQueue.get(key)
  if(!old||old.row.saved_at<=row.saved_at)providerDraftQueue.set(key,{row,ready:Date.now()+1800})
  if(!providerMirrorTimer)providerMirrorTimer=setTimeout(()=>{providerMirrorTimer=null;void flushProviderDrafts()},1900)
}
function providerDraftNote(row){
  if(composeDraftRecord?.version_id!==row.version_id||composeModal?.classList.contains('hidden'))return
  if(composeDraftNote)composeDraftNote.textContent=providerDraftAck.get(mirrorKey(row))===row.version_id
    ?(composeLocalSaved?'Saved on device, Supabase and Hostinger':'Saved on both servers · device backup unavailable')
    :(composeLocalSaved?'Saved on device and Supabase · Hostinger syncing…':'Supabase saved · Hostinger syncing…')
}
async function flushProviderDrafts(){
  if(providerMirrorsRunning||!navigator.onLine)return
  providerMirrorsRunning=true
  try{
    for(const [key,item] of [...providerDraftQueue]){
      if(item.ready>Date.now()||!accounts.some(a=>a.email.toLowerCase()===item.row.mailbox_email.toLowerCase()))continue
      try{
        const result=await callMailFunction({action:'sync_draft',mailbox_email:item.row.mailbox_email,draft_id:item.row.draft_id})
        if(['synced','removed'].includes(result?.status)&&result.versionId){
          providerDraftAck.set(key,result.versionId)
          if(providerDraftQueue.get(key)?.row.version_id===result.versionId||providerDraftQueue.get(key)===item)providerDraftQueue.delete(key)
          providerDraftNote(item.row)
        }else if(result?.status==='not_found'){
          if(providerDraftQueue.get(key)===item)providerDraftQueue.delete(key)
        }else if(providerDraftQueue.get(key)===item)item.ready=Date.now()+10000
      }catch(error){
        if(providerDraftQueue.get(key)===item)item.ready=Date.now()+15000
        if(composeDraftRecord?.version_id===item.row.version_id&&composeDraftNote&&!composeModal?.classList.contains('hidden'))composeDraftNote.textContent='Draft preserved in Supabase · Hostinger sync pending. '+readableMailError(error).message
      }
      // Don't run several expensive IMAP operations simultaneously.
      break
    }
  }finally{providerMirrorsRunning=false}
}
async function syncProviderSent(){
  if(providerSentRunning||!navigator.onLine||!accounts.length)return
  providerSentRunning=true
  try{
    for(const account of accounts){
      try{
        const result=await callMailFunction({action:'sync_sent',mailbox_email:account.email})
        if(result?.synced>0){
          for(const key of sessionMailboxCache.keys())if(key.includes('|Sent|'))sessionMailboxCache.delete(key)
          clearFullSearchCache()
        }
      }catch{}
    }
  }finally{providerSentRunning=false}
}
async function discoverProviderDrafts(){
  const {rows}=await draftBackup.list()
  for(const row of rows)if(draftBackup.isSynced(row))queueProviderDraft(row)
  void flushProviderDrafts()
}
const draftBackup=createDraftBackup(supabase,session.user.id,{onStatus:(row,ok,error)=>{
  if(ok)queueProviderDraft(row)
  if(composeDraftRecord?.version_id!==row.version_id||composeModal?.classList.contains('hidden'))return
  if(ok)providerDraftNote(row)
  else if(composeDraftNote)composeDraftNote.textContent=(composeLocalSaved?'Saved on device · server backup pending. ':'Backup not confirmed · keep this window open. ')+(navigator.onLine?(mailErrorCode(error)==='session_expired'?'Sign in again in a new tab.':'Server backup will retry.'):'Reconnect to Wi-Fi or cellular data.')
}})
const mobileMenuBtn=document.getElementById('mobileMenuBtn'),mobileMenuClose=document.getElementById('mobileMenuClose'),mobileMenuOverlay=document.getElementById('mobileMenuOverlay'),mailSidebar=document.getElementById('mailSidebar')
const manageEmailsLink=document.getElementById('manageEmailsLink')
const bulkToolbar=document.getElementById('bulkToolbar'),bulkCount=document.getElementById('bulkCount'),bulkSelectAllBtn=document.getElementById('bulkSelectAllBtn'),headerSelectAllBtn=document.getElementById('headerSelectAllBtn')
const networkBanner=document.getElementById('networkBanner')
const emailFullscreenModal=document.getElementById('emailFullscreenModal'),emailFullscreenBody=document.getElementById('emailFullscreenBody'),closeEmailFullscreenBtn=document.getElementById('closeEmailFullscreen')
const NOTIFY_ENABLED_KEY='dfl_email_notifications_enabled',NOTIFY_SOUND_KEY='dfl_email_notification_sound',NOTIFY_NEVER_ASK_KEY='dfl_email_notifications_never_ask'
const notificationTopbarBtn=document.getElementById('notificationTopbarBtn'),notificationTopbarLabel=document.getElementById('notificationTopbarLabel'),notificationPrompt=document.getElementById('notificationPrompt'),notificationPromptEnable=document.getElementById('notificationPromptEnable'),notificationPromptLater=document.getElementById('notificationPromptLater'),notificationPromptNever=document.getElementById('notificationPromptNever')
let backgroundMailRunning=false
let backgroundCheckTimer=null,mailRules=[],snoozedMessageKeys=new Set(),pendingUndoTimer=null,pendingUndoCountdownTimer=null,pendingUndoPayload=null,sendToastHideTimer=null

function snoozedKey(mailbox,folder,uid){
  return `${mailbox}|${folder}|${uid}`
}
async function loadSnoozedState(){
  snoozedMessageKeys=new Set()
  if(!activeAccount)return
  const now=new Date().toISOString()

  try{
    await supabase
      .from('dflandscape_snoozed_mail')
      .delete()
      .eq('user_id',session.user.id)
      .lte('snooze_until',now)

    let query=supabase
      .from('dflandscape_snoozed_mail')
      .select('mailbox_email,folder,uid,snooze_until')
      .eq('user_id',session.user.id)
      .gt('snooze_until',now)

    if(activeFolder!=='Inbox'){
      query=query.eq('mailbox_email',activeAccount.email)
    }

    const {data,error}=await query
    if(error)throw error
    ;(data||[]).forEach(row=>snoozedMessageKeys.add(snoozedKey(row.mailbox_email,row.folder,row.uid)))
  }catch(error){
    console.error('Unable to load snoozed mail',error)
  }
}
function snoozeDateFromChoice(choice){
  const now=new Date()
  if(choice==='1h')return new Date(now.getTime()+60*60*1000)
  if(choice==='3d')return new Date(now.getTime()+3*24*60*60*1000)
  if(choice==='1w')return new Date(now.getTime()+7*24*60*60*1000)
  if(choice==='tomorrow'){
    const d=new Date(now)
    d.setDate(d.getDate()+1)
    d.setHours(9,0,0,0)
    return d
  }
  return null
}
async function snoozeActiveMessage(choice){
  if(!activeMessage)return
  const until=snoozeDateFromChoice(choice)
  if(!until)return
  const mailbox=activeMessage.mailbox_email||messageMailbox(activeMessageId)
  const folder=activeMessage.sourceFolder||messageFolder(activeMessageId)||activeFolder
  const payload={
    user_id:session.user.id,
    mailbox_email:mailbox,
    folder,
    uid:String(activeMessage.uid),
    subject:activeMessage.subject||'',
    sender:activeMessage.from||activeMessage.sender||'',
    snooze_until:until.toISOString()
  }
  const {error}=await supabase.from('dflandscape_snoozed_mail').upsert(payload,{onConflict:'user_id,mailbox_email,folder,uid'})
  if(error){alert(error.message||'Unable to snooze email.');return}
  snoozedMessageKeys.add(snoozedKey(mailbox,folder,activeMessage.uid))
  currentMessages=currentMessages.filter(m=>messageKey(m)!==String(activeMessageId))
  closeMobileReader()
  renderReader()
  renderMessages()
}
async function loadMailRulesForUser(){
  try{
    const {data,error}=await supabase
      .from('dflandscape_mail_rules')
      .select('*')
      .eq('user_id',session.user.id)
      .eq('enabled',true)
    if(error)throw error
    mailRules=data||[]
  }catch(error){
    console.error('Unable to load mail rules',error)
    mailRules=[]
  }
}
function ruleMatches(rule,message,mailbox){
  if(rule.mailbox_email&&String(rule.mailbox_email).toLowerCase()!==String(mailbox).toLowerCase())return false
  const source=rule.field==='subject'?String(message.subject||''):String(message.from||message.sender||'')
  const wanted=String(rule.match_value||'')
  if(rule.operator==='equals')return source.trim().toLowerCase()===wanted.trim().toLowerCase()
  return source.toLowerCase().includes(wanted.toLowerCase())
}
async function applyRulesToMessages(mailbox,messages){
  if(!mailRules.length||!messages?.length)return
  for(const message of messages){
    for(const rule of mailRules){
      if(!ruleMatches(rule,message,mailbox))continue
      try{
        const base={mailbox_email:mailbox,folder:'Inbox',uid:String(message.uid)}
        if(rule.action==='mark_read')await callMailFunction({action:'mark_read',...base})
        if(rule.action==='star')await callMailFunction({action:'star',...base})
        if(rule.action==='archive')await callMailFunction({action:'archive',...base})
        if(rule.action==='junk')await callMailFunction({action:'move',target:'Junk',...base})
      }catch(error){console.error('Mail rule failed',rule?.name,error)}
    }
  }
}

/* Batch 4: signatures follow the signed-in USER, regardless of mailbox. */
const composeSignature=document.getElementById('composeSignature')
const composeSignaturePreview=document.getElementById('composeSignaturePreview')
let userSignatureRows=[]
let activeSignatureId=''
let composerKind='new'
const sigEsc=s=>String(s||'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]))
function activeUserSignature(){return userSignatureRows.find(r=>r.id===activeSignatureId)||null}
function signedSignaturePlain(row){return String(row?.content_text||'').trim()}
function signedSignatureHtml(row){
 if(!row)return ''
 const allowed=new Set(['DIV','P','BR','SPAN','B','STRONG','I','EM','U','S','A','IMG','TABLE','TBODY','TR','TD','TH','UL','OL','LI','FONT','BLOCKQUOTE'])
 const styles=new Set(['color','background-color','font-weight','font-style','text-decoration','font-size','font-family','text-align','vertical-align','width','height','max-width','border','border-collapse','padding','padding-left','padding-right'])
 const source=new DOMParser().parseFromString('<div>'+String(row.content_html||'')+'</div>','text/html').body.firstElementChild
 const out=document.createElement('div')
 function clean(parent,node){
  if(node.nodeType===Node.TEXT_NODE){parent.appendChild(document.createTextNode(node.textContent||''));return}
  if(node.nodeType!==Node.ELEMENT_NODE)return
  const tag=node.tagName.toUpperCase()
  if(['SCRIPT','STYLE','IFRAME','SVG','FORM','INPUT','BUTTON','OBJECT','EMBED','VIDEO','AUDIO','META','LINK'].includes(tag))return
  const accepted=allowed.has(tag)
  const element=accepted?document.createElement(tag.toLowerCase()):parent
  if(accepted){
   if(tag==='A'){
    try{const u=new URL(node.getAttribute('href')||'');if(['https:','http:','mailto:','tel:'].includes(u.protocol))element.setAttribute('href',u.href)}catch{}
   }
   if(tag==='IMG'){
    try{const u=new URL(node.getAttribute('src')||'');if(u.protocol!=='https:')return;element.setAttribute('src',u.href)}catch{return}
    element.setAttribute('alt',(node.getAttribute('alt')||'Signature image').slice(0,120))
    element.setAttribute('width',String(Math.min(600,Math.max(20,Number(node.getAttribute('width'))||200))))
   }
   for(const declaration of String(node.getAttribute('style')||'').split(';')){
    const index=declaration.indexOf(':');if(index<0)continue
    const key=declaration.slice(0,index).trim().toLowerCase(),value=declaration.slice(index+1).trim()
    if(styles.has(key)&&value.length<100&&!/url\s*\(|expression\s*\(|[<>]/i.test(value))element.style.setProperty(key,value)
   }
   parent.appendChild(element)
  }
  for(const child of [...node.childNodes])clean(element,child)
 }
 for(const node of [...source.childNodes])clean(out,node)
 return out.innerHTML||sigEsc(signedSignaturePlain(row)).replace(/\n/g,'<br>')
}
function renderComposeSignature(){
 const row=activeUserSignature()
 if(!composeSignaturePreview)return
 composeSignaturePreview.hidden=!row
 composeSignaturePreview.innerHTML=row?signedSignatureHtml(row):''
}
function selectComposeSignature(id){
 activeSignatureId=userSignatureRows.some(r=>r.id===id)?id:''
 if(composeSignature)composeSignature.value=activeSignatureId
 renderComposeSignature()
 scheduleDraftSave()
}
function defaultComposeSignature(kind='new'){
 const field=kind==='new'?'is_default_new':'is_default_reply'
 selectComposeSignature(userSignatureRows.find(r=>r[field])?.id||'')
}
async function fetchUserSignatures(){
 const {data,error}=await supabase.from('dflandscape_user_signatures')
  .select('id,name,content_html,content_text,is_default_new,is_default_reply')
  .eq('user_id',session.user.id).order('created_at',{ascending:true})
 if(error){console.warn('Unable to load personal signatures',error);return}
 userSignatureRows=data||[]
 if(composeSignature){
  composeSignature.innerHTML='<option value="">None</option>'+userSignatureRows.map(r=>'<option value="'+sigEsc(r.id)+'">'+sigEsc(r.name)+'</option>').join('')
  composeSignature.value=activeSignatureId
 }
 renderComposeSignature()
}
composeSignature?.addEventListener('change',()=>selectComposeSignature(composeSignature.value))
fetchUserSignatures()
function emailBodyHtml(message,signature){
 const text=sigEsc(message).replace(/\r?\n/g,'<br>')
 const signatureHtml=signedSignatureHtml(signature)
 return '<!doctype html><html><body><div style="font:14px Arial,sans-serif;white-space:normal">'+text+'</div>'+
 (signature?'<div style="margin-top:18px">'+signatureHtml+'</div>':'')+'</body></html>'
}

function composeSendPayload(){
  return {
    mailbox_email:composeFrom.value,
    to:composeTo.value.trim(),
    cc:composeCc?.value.trim()||'',
    bcc:composeBcc?.value.trim()||'',
    subject:composeSubject.value.trim(),
    body:composeBody.value+(activeUserSignature()?"\n\n-- \n"+signedSignaturePlain(activeUserSignature()):""),
    html:emailBodyHtml(composeBody.value,activeUserSignature()),
    attachments:composeAttachments.map(a=>({
      filename:safeAttachmentName(a.filename),
      mimeType:a.mimeType||'application/octet-stream',
      size:Number(a.size)||0,
      base64:a.base64||String(a.dataUrl||'').split(',')[1]||''
    }))
  }
}
function hideComposeAfterBackup(){
  clearTimeout(draftSaveTimer)
  composeModal?.classList.add('hidden')
  composeDraftRecord=null
  composeDirty=false
  composeLocalSaved=false
  composeRequiresReview=false
  // The actual outgoing snapshot and all attachments were saved before hiding.
  composeAttachments=[]
  document.getElementById('composeForm')?.reset()
  renderComposeAttachments()
  document.getElementById('ccRow')?.classList.add('hidden')
  document.getElementById('bccRow')?.classList.add('hidden')
}
function updateSendToast(text,undo=false,hideAfter=0){
  const toast=document.getElementById('undoSendToast')
  if(!toast)return
  clearTimeout(sendToastHideTimer)
  sendToastHideTimer=null
  toast.querySelector('span').textContent=text
  const btn=document.getElementById('undoSendBtn')
  if(btn)btn.hidden=!undo
  toast.hidden=false
  if(hideAfter)sendToastHideTimer=setTimeout(()=>{
    toast.hidden=true
    sendToastHideTimer=null
  },hideAfter)
}
function clearPendingUndoTimers(){
  clearTimeout(pendingUndoTimer)
  clearInterval(pendingUndoCountdownTimer)
  pendingUndoTimer=null
  pendingUndoCountdownTimer=null
}
function startUndoCountdown(){
  clearPendingUndoTimers()
  if(!pendingUndoPayload)return
  const queued=pendingUndoPayload
  const deadline=performance.now()+7000
  let lastSeconds=null
  const tick=()=>{
    if(pendingUndoPayload!==queued)return
    const seconds=Math.max(0,Math.ceil((deadline-performance.now())/1000))
    if(seconds===0){
      void sendPendingUndoMessage()
      return
    }
    if(seconds!==lastSeconds){
      lastSeconds=seconds
      updateSendToast('Email will send in '+seconds+' second'+(seconds===1?'':'s')+'.',true)
    }
  }
  tick()
  pendingUndoCountdownTimer=setInterval(tick,100)
  pendingUndoTimer=setTimeout(()=>{
    if(pendingUndoPayload===queued)void sendPendingUndoMessage()
  },7000)
}
async function reopenIfIdle(row){
  if(composeModal?.classList.contains('hidden'))await openSavedDraft(row,{allowActive:true})
  else updateSendToast('Message saved in Drafts. Open it there to continue.',false,6500)
  if(activeFolder==='Drafts'&&!providerDraftsMode)void renderSavedDraftList()
}
const clearSendAttempt={send_attempt_id:null,attempt_mailbox:null}
function sendStatus(row){
  const attempt=row?.payload?.send_attempt_id
  if(!attempt)return Promise.resolve(null)
  return callMailFunction({action:'send_status',mailbox_email:row.payload.attempt_mailbox||row.mailbox_email,attempt_id:attempt,draft_id:row.draft_id})
}
function definitelyNotSent(receipt){return ['failed_before_data','rejected'].includes(receipt?.status)}
async function finishAccepted(row,receipt,payload){
  const same=receipt.attemptId===row.payload.send_attempt_id
  const sent=draftBackup.mark(row,'sent',{send_attempt_id:receipt.attemptId||row.payload.send_attempt_id,send_message_id:receipt.messageId||null,send_error_code:null,send_error_ref:null})
  await sent.local
  void draftBackup.sync(sent.row)
  if(same)rememberRecipients([payload.to,payload.cc,payload.bcc].join(','))
  updateSendToast(same?(receipt.sentSaved?'Sent · Hostinger copy saved':'Sent · Hostinger history syncing'):'Earlier send already accepted · no new send',false,7500)
  if(!receipt.sentSaved)void syncProviderSent()
  for(const key of sessionMailboxCache.keys())if(key.startsWith('ALL|Sent|')||key.includes('|Sent|'))sessionMailboxCache.delete(key)
  try{for(const key of Object.keys(localStorage))if(key.includes('Sent')&&key.includes('dfl'))localStorage.removeItem(key)}catch{}
  clearFullSearchCache()
  if(activeFolder==='Sent')void refreshMailboxKeepingSelection().catch(()=>{})
  if(activeFolder==='Drafts'&&!providerDraftsMode)void renderSavedDraftList()
}
async function sendPendingUndoMessage(){
  if(!pendingUndoPayload||sendInProgress)return
  const pending=pendingUndoPayload
  pendingUndoPayload=null
  clearPendingUndoTimers()
  sendInProgress=true
  activeSendingDraftId=pending.row.draft_id
  updateSendToast('Sending…',false)
  let row=pending.row,receipt=null,started=false,requestError=null
  try{
    const sending=draftBackup.mark(row,'sending')
    row=sending.row
    if(!await sending.local||!await draftBackup.sync(row))throw new Error('Send backup not confirmed')
    started=true
    receipt=await callMailFunction({action:'send',...pending.payload,attempt_id:row.payload.send_attempt_id,draft_id:row.draft_id})
  }catch(error){
    requestError=error
    // Client timeout/disconnect does not imply that SMTP failed. Look up the
    // durable receipt, never start a new attempt automatically.
    if(started)try{receipt=await sendStatus(row)}catch{}
  }
  try{
    if(receipt?.ok===true&&receipt.status==='accepted'){
      await finishAccepted(row,receipt,pending.payload)
      return
    }
    const safe=definitelyNotSent(receipt)||!started
    const errorCode=receipt?.errorCode||(!started?'backup_unavailable':requestError?.errorCode)||null
    const errorRef=receipt?.errorRef||requestError?.errorRef||(receipt?.attemptId||null)||null
    const saved=draftBackup.mark(row,safe?'draft':'delivery_unknown',{...(safe?clearSendAttempt:{}),send_error_code:errorCode,send_error_ref:errorRef})
    const localOK=await saved.local
    const sync=draftBackup.sync(saved.row)
    const savedOK=localOK||await sync
    const reason=SEND_ERROR_LABELS[errorCode]
    const message=(safe?'Not sent':'Delivery unconfirmed')+(reason?': '+reason:'')+(savedOK?' · saved back to Drafts':' · recovery backup retained; sync pending')
    const explain=lastSendProblem(errorCode,errorRef,!safe)+(savedOK?' Your draft is preserved.':' Your previous backup is retained; the latest sync is pending.')
    updateSendToast(message,false,10000)
    await reopenIfIdle(saved.row)
    if(composeDraftRecord?.draft_id===saved.row.draft_id){
      const status=document.getElementById('composeStatus')
      if(status)status.textContent=explain
    }
    updateSendToast(composeDraftRecord?.draft_id===saved.row.draft_id?message:explain,false,15000)
  }finally{sendInProgress=false;activeSendingDraftId=null}
}
async function queueUndoSend(){
  if(attachmentReads)throw new Error('Wait until attachments finish loading and backing up.')
  if(pendingUndoPayload||sendInProgress||sendPreparing)throw new Error('Another message is already being prepared or sent.')
  const payload=composeSendPayload()
  if(!payload.to&&!payload.cc&&!payload.bcc)throw new Error('Enter at least one recipient.')
  sendPreparing=true
  const form=document.getElementById('composeForm')
  // Prevent editing or closing while recording the exact send snapshot.
  const controls=[...(form?.querySelectorAll('input,textarea,select,button')||[])].filter(x=>!x.disabled)
  controls.forEach(x=>x.disabled=true)
  try{
    let attemptId=crypto.randomUUID()
    const previous=composeDraftRecord
    if(previous?.payload?.send_attempt_id){
      if((previous.payload.attempt_mailbox||previous.mailbox_email).toLowerCase()!==payload.mailbox_email.toLowerCase())throw new Error('Check this draft’s previous send from its original mailbox before changing the sender.')
      const receipt=await sendStatus(previous)
      if(receipt?.status==='accepted')throw new Error('The earlier email was accepted by the mail server. No new email was sent. Open its Sent backup to create a new copy if needed.')
      if(receipt?.status==='not_received')attemptId=previous.payload.send_attempt_id
      else if(!definitelyNotSent(receipt))throw new Error('The previous send may still be delivering. Your draft is safe. Check Hostinger Sent or delivery history. Do not resend until you confirm what happened.')
    }else if(composeRequiresReview&&!confirm('This older send has no tracking receipt. Have you checked Hostinger and confirmed it was not sent?')){
      throw new Error('Draft preserved. No new email was sent.')
    }
    const created=saveDraftNow()
    if(!created||!await created.local||!await draftBackup.sync(created.row))throw new Error('Draft backup not yet confirmed on both device and server. Message has not been sent. Keep this window open and reconnect.')
    const queued=draftBackup.mark(created.row,'queued',{send_attempt_id:attemptId,attempt_mailbox:payload.mailbox_email,send_error_code:null,send_error_ref:null})
    composeDraftRecord=queued.row
    if(!await queued.local||!await draftBackup.sync(queued.row)){
      const recovered=draftBackup.mark(queued.row,'draft')
      composeDraftRecord=recovered.row
      await recovered.local
      void draftBackup.sync(recovered.row)
      throw new Error('Could not safely queue this message. The draft has been preserved.')
    }
    pendingUndoPayload={payload,row:queued.row}
    hideComposeAfterBackup()
    startUndoCountdown()
  }finally{controls.forEach(x=>x.disabled=false);sendPreparing=false}
}
async function undoPendingSend(){
  if(!pendingUndoPayload)return
  // Stop the countdown and remove the pending send before awaiting storage.
  clearPendingUndoTimers()
  const pending=pendingUndoPayload
  pendingUndoPayload=null
  updateSendToast('Send cancelled · saving back to Drafts…',false)
  const saved=draftBackup.mark(pending.row,'draft')
  const localOK=await saved.local
  const serverSync=draftBackup.sync(saved.row)
  const savedOK=localOK||await serverSync
  if(!pendingUndoPayload&&!sendInProgress){
    updateSendToast(savedOK?'Send cancelled · saved back to Drafts.':'Send cancelled · draft backup retained; update pending.',false,6500)
  }
  // Restore the original composer without modifying the backup, and refresh
  // Drafts if already visible. Do not overwrite the confirmation toast.
  if(composeModal?.classList.contains('hidden')&&!pendingUndoPayload&&!sendInProgress){
    await openSavedDraft(saved.row,{allowActive:true})
  }
  if(activeFolder==='Drafts'&&!providerDraftsMode)void renderSavedDraftList()
}

// Human-readable explanations and support codes for mail-service errors.
const MAIL_ERROR_TEXT={
  mailbox_auth:'Hostinger could not sign in to this mailbox. Contact your email administrator; changing your website password will not fix this.',
  mailbox_setup:'This mailbox is not set up on the mail server. Contact your email administrator.',
  mail_timeout:'The mail server took too long to respond. Check your connection and try again.',
  mail_connection:'Could not connect to the mail server. Check your internet connection and try again.',
  mail_busy:'The mail server is temporarily busy. Wait a few minutes and try again.',
  invalid_recipient:'Check the To, Cc and Bcc fields. Enter at least one valid email address.',
  recipient_rejected:'The mail server rejected a recipient address. Check the addresses and try again.',
  sender_rejected:'The mail server rejected the sending mailbox. Contact your email administrator.',
  message_rejected:'The mail server refused this message. Check its contents and attachments or contact your email administrator.',
  attachment_too_large:'The mail server reported a size or storage limit. Remove or compress attachments; the total attachment limit is 12 MB.',
  attachment_missing:'An attachment could not be found or fully saved. Reattach the file or open the saved draft.',
  message_missing:'This email may have been moved or deleted. Refresh your mailbox.',
  mailbox_unavailable:'This mailbox is no longer active. Contact your email administrator.',
  backup_unavailable:'Could not safely save the message to the server. Keep the composer open and reconnect.',
  invalid_request:'The mail request could not be completed. Refresh the page and try again.',
  session_expired:'Your website sign-in expired. Open a new tab and sign in again.',
  access_denied:'You do not have permission to use this mailbox. Contact your email administrator.',
  offline:'You are offline. Reconnect to Wi-Fi or cellular data and try again.',
  mail_unknown:'The mail service could not complete this request. Try again in a moment, or contact your email administrator.'
}
function mailErrorCode(error,status=0){
  if(error?.errorCode&&Object.hasOwn(MAIL_ERROR_TEXT,error.errorCode))return error.errorCode
  const msg=String(error?.message||error?.error||'')
  if(!navigator.onLine)return 'offline'
  if(/AUTHENTICATIONFAILED|authentication failed|mailbox password rejected|535\b/i.test(msg))return 'mailbox_auth'
  if(/missing secret|not provisioned|not set up on the mail server/i.test(msg))return 'mailbox_setup'
  if(status===401||/session expired|not signed in|invalid jwt|jwt expired/i.test(msg))return 'session_expired'
  if(status===403||/permission denied|no mailbox access/i.test(msg))return 'access_denied'
  if(status===413||/attachment.*too large|attachments can total|size exceeds/i.test(msg))return 'attachment_too_large'
  if(/invalid recipient|enter at least one recipient/i.test(msg))return 'invalid_recipient'
  if(/attachment not found|attachment backup incomplete|attachment backup size mismatch/i.test(msg))return 'attachment_missing'
  if(/mailbox is not active|mailbox .*does not exist/i.test(msg))return 'mailbox_unavailable'
  if(status===404||/message not found/i.test(msg))return 'message_missing'
  if(error?.name==='AbortError'||status===504||/timed out|timeout/i.test(msg))return 'mail_timeout'
  if(status===429||status===503)return 'mail_busy'
  if(/failed to fetch|load failed|network|connection closed|could not connect/i.test(msg))return 'mail_connection'
  if(/SMTP error/i.test(msg))return 'message_rejected'
  if(status===400)return 'invalid_request'
  return 'mail_unknown'
}
const SEND_ERROR_LABELS={mailbox_auth:'Mailbox sign-in failed',mailbox_setup:'Mailbox not configured',mail_timeout:'Mail server timed out',mail_connection:'Connection failed',mail_busy:'Mail server busy',invalid_recipient:'Invalid email address',recipient_rejected:'Recipient rejected',sender_rejected:'Sender rejected',message_rejected:'Message rejected',attachment_too_large:'Attachment size limit',attachment_missing:'Attachment missing',backup_unavailable:'Backup could not be confirmed',session_expired:'Sign-in expired',access_denied:'Mailbox access denied',offline:'Offline',mail_unknown:'Mail service error'}
function supportCode(ref){
  return typeof ref==='string'&&/^[0-9a-f-]{36}$/i.test(ref)?' Support code: '+ref.slice(0,8).toUpperCase()+'.':''
}
function readableMailError(error,status=0){
  const errorCode=mailErrorCode(error,status)
  const ref=error?.errorRef||null
  const formatted=new Error(MAIL_ERROR_TEXT[errorCode]+supportCode(ref))
  formatted.errorCode=errorCode;formatted.errorRef=ref
  return formatted
}
function lastSendProblem(code,ref,uncertain=false){
  const known=code&&Object.hasOwn(MAIL_ERROR_TEXT,code)
  const detail=known?MAIL_ERROR_TEXT[code]:'The mail server did not accept the email. Try again or contact your email administrator.'
  if(uncertain)return (SEND_ERROR_LABELS[code]?SEND_ERROR_LABELS[code]+'. ':'')+'Delivery is not confirmed. Check Sent before trying again to avoid sending twice.'+supportCode(ref)
  return 'Not sent. '+detail+supportCode(ref)
}
async function callMailFunction(payload){
  let s
  try{const {data,error}=await supabase.auth.getSession();if(error)throw error;s=data?.session}catch(error){throw readableMailError(error)}
  if(!s?.access_token)throw readableMailError({errorCode:'session_expired'})

  const controller=new AbortController()
  const slowAction=['get','get_attachment','send','move','delete','archive'].includes(String(payload?.action||''))
  const timeoutMs=['send','sync_draft','sync_sent'].includes(payload?.action)?120000:(payload?.action==='list'?(['Sent','Drafts'].includes(payload?.folder)?65000:30000):(slowAction?30000:10000))
  const timer=setTimeout(()=>controller.abort(),timeoutMs)

  try{
    const res=await fetch(`${SUPABASE_URL}/functions/v1/dflandscape-mail`,{
      method:'POST',
      headers:{
        'Content-Type':'application/json',
        'Authorization':`Bearer ${s.access_token}`,
        'apikey':SUPABASE_PUBLISHABLE_KEY
      },
      body:JSON.stringify(payload),
      signal:controller.signal
    })

    let result={}
    try{
      result=await res.json()
    }catch{
      throw readableMailError({},res.status)
    }

    if(!res.ok)throw readableMailError({message:result?.error||result?.message,errorCode:result?.errorCode,errorRef:result?.errorRef},res.status)
    return result.data
  }catch(error){
    throw error?.errorCode?error:readableMailError(error)
  }finally{
    clearTimeout(timer)
  }
}

function mailboxSnapshotKey(mailbox,folder){
  return `dfl_mail_snapshot_v2:${session.user.id}:${combinedFolderActive()?'ALL':mailbox}:${folder}:${mailSort?.value||'newest'}`
}
function getMailboxSnapshot(mailbox=activeAccount?.email,folder=activeFolder){
  if(!mailbox)return null
  try{
    const raw=localStorage.getItem(mailboxSnapshotKey(mailbox,folder))
    if(!raw)return null
    const cached=JSON.parse(raw)
    return Array.isArray(cached.messages)?cached:null
  }catch{return null}
}
function saveMailboxSnapshot(){
  if(!activeAccount)return
  if((searchInput?.value||'').trim())return
  try{
    localStorage.setItem(mailboxSnapshotKey(activeAccount.email,activeFolder),JSON.stringify({
      messages:currentMessages,
      hasMore:mailHasMore,
      page:mailPage,
      cursor:mailboxPages,
      savedAt:new Date().toISOString()
    }))
  }catch{}
}
function restoreMailboxSnapshot(){
  const cached=getMailboxSnapshot()
  if(!cached)return false
  currentMessages=cached.messages
  mailHasMore=cached.hasMore===true
  mailPage=cached.page||1
  mailboxPages=cached.cursor||{}
  viewLoadedKey=listViewKey()
  renderMessages()
  updateLoadMore()
  return true
}
function renderMessageListSkeleton(count){
  const total=2
  const mailboxLabel=activeFolder==='Inbox'&&allInboxesMode
    ?'all inboxes'
    :(activeAccount?.email?esc(activeAccount.email):'mailbox')

  messageList.innerHTML=Array.from({length:total},(_,i)=>`
    <div class="mail-skeleton-row" aria-hidden="true">
      <span class="mail-skeleton-circle"></span>
      <span class="mail-skeleton-star"></span>
      <span class="mail-skeleton-copy">
        <span class="mail-skeleton-line mail-skeleton-sender" style="--skeleton-delay:${i*35}ms"></span>
        <span class="mail-skeleton-line mail-skeleton-subject" style="--skeleton-delay:${i*35+20}ms"></span>
        <span class="mail-skeleton-line mail-skeleton-preview" style="--skeleton-delay:${i*35+40}ms"></span>
      </span>
      <span class="mail-skeleton-line mail-skeleton-time" style="--skeleton-delay:${i*35+10}ms"></span>
    </div>
  `).join('')+`<div class="empty-reader" style="height:auto;min-height:72px;padding:18px 20px"><strong>Loading mail…</strong><span>Connecting to ${mailboxLabel}</span></div>`
}
function renderReaderSkeleton(){
  if(!readerPanel)return
  readerPanel.innerHTML=`
    <article class="reader reader-rich reader-skeleton"><button class="mobile-reader-back" id="mobileReaderBack" type="button">← Back to ${esc(folderHeading())}</button>
      <div class="reader-skeleton-actions">
        <span></span><span></span><span></span><span></span>
      </div>
      <div class="mail-skeleton-line reader-skeleton-eyebrow"></div>
      <div class="mail-skeleton-line reader-skeleton-title"></div>
      <div class="mail-skeleton-line reader-skeleton-meta"></div>
      <div class="mail-skeleton-line reader-skeleton-meta short"></div>
      <div class="reader-skeleton-divider"></div>
      <div class="mail-skeleton-line reader-skeleton-body"></div>
      <div class="mail-skeleton-line reader-skeleton-body medium"></div>
      <div class="mail-skeleton-line reader-skeleton-body short"></div>
    </article>
  `
  document.getElementById('mobileReaderBack')?.addEventListener('click',closeMobileReader)
  if((window.matchMedia('(max-width:900px)').matches||isMobileMenuMode()))readerPanel.classList.add('mobile-open')
}
function updateNetworkBanner(){
  if(!networkBanner)return
  networkBanner.hidden=navigator.onLine
  networkBanner.textContent=navigator.onLine?'':'You’re offline. Showing the last saved mailbox.'
}
async function setAppUnreadBadge(total){
  try{
    if('setAppBadge' in navigator){
      if(total>0)await navigator.setAppBadge(total)
      else if('clearAppBadge' in navigator)await navigator.clearAppBadge()
    }
  }catch{}
}
function notificationsEnabled(){
  return localStorage.getItem(NOTIFY_ENABLED_KEY)==='true'&&'Notification' in window&&Notification.permission==='granted'
}
function notificationPromptSuppressed(){
  return localStorage.getItem(NOTIFY_NEVER_ASK_KEY)==='true'
}
function refreshNotificationButton(){
  if(!notificationTopbarBtn)return
  const enabled=notificationsEnabled()
  notificationTopbarBtn.classList.toggle('enabled',enabled)
  if(notificationTopbarLabel)notificationTopbarLabel.textContent=enabled?'Notifications on':'Enable notifications'
  notificationTopbarBtn.title=enabled?'Notifications are enabled':'Enable notifications'
}
function openNotificationPrompt(){
  if(!notificationPrompt)return
  if(!('Notification' in window)){
    alert('Notifications are not supported in this browser.')
    return
  }
  if(Notification.permission==='denied'){
    alert('Notifications are blocked for this site. Enable them in your browser or device settings, then reload the app.')
    return
  }
  notificationPrompt.classList.remove('hidden')
}
function closeNotificationPrompt(){
  notificationPrompt?.classList.add('hidden')
}
function urlBase64ToUint8Array(base64String){
  const padding='='.repeat((4-base64String.length%4)%4)
  const base64=(base64String+padding).replace(/-/g,'+').replace(/_/g,'/')
  const rawData=atob(base64)
  return Uint8Array.from([...rawData].map(char=>char.charCodeAt(0)))
}
async function pushFunction(payload){
  const {data:{session:s}}=await supabase.auth.getSession()
  if(!s?.access_token)throw new Error('Your session expired. Please sign in again.')
  const response=await fetch(`${SUPABASE_URL}/functions/v1/dflandscape-web-push-subscribe`,{
    method:'POST',
    headers:{
      'Content-Type':'application/json',
      'Authorization':`Bearer ${s.access_token}`,
      'apikey':SUPABASE_PUBLISHABLE_KEY
    },
    body:JSON.stringify(payload)
  })
  const result=await response.json().catch(()=>({}))
  if(!response.ok)throw new Error(result?.error||'Unable to configure push notifications.')
  return result
}
async function registerPushSubscription(){
  if(!('serviceWorker' in navigator)||!('PushManager' in window)){
    throw new Error('Background push notifications are not supported on this device/browser.')
  }

  const reg=await navigator.serviceWorker.ready
  const keyResult=await pushFunction({action:'public_key'})
  const publicKey=String(keyResult?.public_key||'')
  if(!publicKey)throw new Error('Push notifications are not configured on the server yet.')

  let subscription=await reg.pushManager.getSubscription()
  if(!subscription){
    subscription=await reg.pushManager.subscribe({
      userVisibleOnly:true,
      applicationServerKey:urlBase64ToUint8Array(publicKey)
    })
  }

  await pushFunction({
    action:'register',
    subscription:subscription.toJSON()
  })

  return subscription
}
async function unregisterPushSubscription(){
  try{
    const reg=await navigator.serviceWorker?.ready
    const subscription=await reg?.pushManager?.getSubscription?.()
    if(subscription){
      await pushFunction({
        action:'unregister',
        endpoint:subscription.endpoint
      }).catch(()=>{})
      await subscription.unsubscribe().catch(()=>{})
    }
  }catch{}
}
async function enableMailNotifications(){
  if(!('Notification' in window)){
    closeNotificationPrompt()
    refreshNotificationButton()
    return false
  }

  const permission=Notification.permission==='granted'
    ?'granted'
    :await Notification.requestPermission()

  if(permission!=='granted'){
    localStorage.setItem(NOTIFY_ENABLED_KEY,'false')
    closeNotificationPrompt()
    refreshNotificationButton()
    return false
  }

  try{
    await registerPushSubscription()
    localStorage.setItem(NOTIFY_ENABLED_KEY,'true')
    localStorage.removeItem(NOTIFY_NEVER_ASK_KEY)
    closeNotificationPrompt()
    refreshNotificationButton()

    const reg=await navigator.serviceWorker?.ready
    await reg?.showNotification('Email notifications enabled',{
      body:'Background email alerts are enabled on this device.',
      icon:'/assets/icon-192x192.png',
      badge:'/assets/icon-192x192.png',
      tag:'dfl-notifications-enabled',
      data:{url:'/mail.html'}
    })
    return true
  }catch(error){
    localStorage.setItem(NOTIFY_ENABLED_KEY,'false')
    closeNotificationPrompt()
    refreshNotificationButton()
    alert(error?.message||'Unable to enable background notifications.')
    return false
  }
}
notificationTopbarBtn?.addEventListener('click',async()=>{
  if(notificationsEnabled()){
    await unregisterPushSubscription()
    localStorage.setItem(NOTIFY_ENABLED_KEY,'false')
    refreshNotificationButton()
  }else{
    openNotificationPrompt()
  }
})
notificationPromptEnable?.addEventListener('click',enableMailNotifications)
notificationPromptLater?.addEventListener('click',closeNotificationPrompt)
notificationPromptNever?.addEventListener('click',()=>{
  localStorage.setItem(NOTIFY_NEVER_ASK_KEY,'true')
  closeNotificationPrompt()
})
notificationPrompt?.addEventListener('click',e=>{if(e.target===notificationPrompt)closeNotificationPrompt()})
refreshNotificationButton()

function playNotificationSound(){
  if(localStorage.getItem(NOTIFY_SOUND_KEY)==='false')return
  try{
    const AudioCtx=window.AudioContext||window.webkitAudioContext
    if(!AudioCtx)return
    const ctx=new AudioCtx()
    const oscillator=ctx.createOscillator()
    const gain=ctx.createGain()
    oscillator.frequency.value=760
    gain.gain.value=.035
    oscillator.connect(gain)
    gain.connect(ctx.destination)
    oscillator.start()
    oscillator.stop(ctx.currentTime+.12)
    oscillator.onended=()=>ctx.close().catch(()=>{})
  }catch{}
}
async function showMailNotification(mailbox,message,extraCount=0){
  if(!notificationsEnabled())return
  const sender=message?.from||message?.sender||'Unknown sender'
  const title=`New email to ${mailbox}`
  const body=[`From: ${sender}`,message?.subject||'(No subject)',extraCount>0?`+${extraCount} more new email${extraCount===1?'':'s'}`:null].filter(Boolean).join(' · ')
  const url=`/mail.html?mailbox=${encodeURIComponent(mailbox)}&folder=Inbox&uid=${encodeURIComponent(message?.uid||'')}`
  try{
    const reg=await navigator.serviceWorker?.ready
    if(reg){
      await reg.showNotification(title,{
        body,
        icon:'/assets/icon-192x192.png',
        badge:'/assets/icon-192x192.png',
        tag:`mail-${mailbox}-${message?.uid||Date.now()}`,
        renotify:true,
        data:{url}
      })
    }else{
      new Notification(title,{body})
    }
    playNotificationSound()
  }catch{}
}
async function refreshUnreadBadge(){
  if(!navigator.onLine||!accounts.length)return
  try{
    const counts=await callMailFunction({action:'all_counts'})
    await setAppUnreadBadge(Number(counts?.Inbox||0))
  }catch{}
}
async function checkForNewMail(){
  if(!navigator.onLine||!accounts.length||backgroundMailRunning||mailLoading||document.hidden)return
  backgroundMailRunning=true
  try{
  for(const account of accounts){
    try{
      const result=await callMailFunction({
        action:'list',
        folder:'Inbox',
        mailbox_email:account.email,
        query:'',
        page:0,
        page_size:10,
        sort:'newest'
      })
      const messages=Array.isArray(result)?result:(result?.messages||[])
      if(!messages.length)continue
      const key=`dfl_recent_mail_uids_v1:${session.user.id}:${account.email}`
      let previous=[]
      try{previous=JSON.parse(localStorage.getItem(key)||'[]')}catch{}
      const previousSet=new Set((previous||[]).map(String))
      const currentIds=messages.map(m=>String(m.uid))
      if(previousSet.size){
        const newlyArrived=messages.filter(m=>!previousSet.has(String(m.uid)))
        if(newlyArrived.length){
          await applyRulesToMessages(account.email,newlyArrived)
          await showMailNotification(account.email,newlyArrived[0],Math.max(0,newlyArrived.length-1))
          if(activeFolder==='Inbox'&&!(searchInput?.value||'').trim()){
            if(allInboxesMode||activeAccount?.email===account.email){
              if(mailPage<=1&&!mailLoading)await loadMessages({reset:true,force:true})
            }
          }
        }
      }
      localStorage.setItem(key,JSON.stringify(currentIds))
    }catch{}
  }
  await refreshUnreadBadge()
  }finally{backgroundMailRunning=false}
}
function startBackgroundMailChecks(){
  clearInterval(backgroundCheckTimer)
  // Do not immediately open more IMAP sessions while the first inbox is loading.
  // Background polling starts after the first 60-second interval.
  backgroundCheckTimer=setInterval(checkForNewMail,60000)
}
async function applyLaunchTarget(){
  const saved=getSavedOpenMessage()
  const mailbox=saved?.mailbox||''
  const folder=saved?.folder||'Inbox'
  const uid=saved?.uid||''

  const viewMailbox=saved?.viewMailbox||mailbox
  if(viewMailbox){
    const match=accounts.find(a=>a.email.toLowerCase()===String(viewMailbox).toLowerCase())
    if(match)activeAccount=match
  }

  activeFolder=saved?.viewFolder||folder||'Inbox'
  if(saved?.viewCombined==='1')allInboxesMode=true
  else if(saved?.viewCombined==='0')allInboxesMode=false
  else allInboxesMode=activeFolder==='Sent'||(!mailbox&&activeFolder==='Inbox')
  renderAccounts()
  document.querySelectorAll('.folder').forEach(btn=>btn.classList.toggle('active',(btn.dataset.folder||'Inbox')===activeFolder))

  let selectedLoad=null
  if(uid&&activeAccount){
    selectedLoad=loadMessage(uid,{sourceFolderOverride:folder,mailboxOverride:mailbox})
  }
  const mailboxLoad=activeAccount?loadMessages({reset:true}):null
  await Promise.allSettled([selectedLoad,mailboxLoad].filter(Boolean))

}

async function loadAdminVisibility(){
  try{
    const {data,error}=await supabase
      .from('dflandscape_mail_access')
      .select('role,active')
      .eq('user_id',session.user.id)

    if(error)throw error
    const isAdmin=(data||[]).some(row=>row?.active===true&&String(row?.role||'').toLowerCase()==='admin')
    if(manageEmailsLink)manageEmailsLink.hidden=!isAdmin
    return isAdmin
  }catch(error){
    console.error('Unable to check admin access:',error)
    if(manageEmailsLink)manageEmailsLink.hidden=true
    return false
  }
}

async function loadAccounts(){
  const isAdmin=await loadAdminVisibility()
  queueMicrotask(()=>{
    refreshNotificationButton()
    if(
      'Notification' in window &&
      !notificationsEnabled() &&
      !notificationPromptSuppressed() &&
      Notification.permission!=='denied'
    ){
      openNotificationPrompt()
    }
  })
  if(accountList)accountList.innerHTML='<div class="admin-loading">Loading mailboxes…</div>'

  try{
    let emails=[]

    if(isAdmin){
      const {data,error}=await supabase
        .from('dflandscape_mailboxes')
        .select('email')
        .eq('active',true)
        .order('email')

      if(error)throw error
      emails=(data||[]).map(row=>row.email)
    }else{
      emails=await callMailFunction({action:'mailboxes'})
    }

    accounts=(emails||[])
      .filter(e=>String(e).toLowerCase().endsWith('@dflandscape.com'))
      .map(email=>({email,name:String(email).split('@')[0]}))

    localStorage.setItem(`dfl_mail_accounts_v1:${session.user.id}`,JSON.stringify(accounts))
  }catch(error){
    console.error('Unable to load mailbox accounts:',error)

    const message=readableMailError(error).message
    if(accountList){
      accountList.innerHTML=`
        <div class="no-access">
          <strong>Mailbox error</strong>
          <div style="margin-top:6px;word-break:break-word">${esc(message)}</div>
        </div>
      `
    }

    try{
      accounts=JSON.parse(localStorage.getItem(`dfl_mail_accounts_v1:${session.user.id}`)||'[]')
    }catch{accounts=[]}

    if(!accounts.length)return
  }

  if(!accounts.length){
    if(accountList)accountList.innerHTML='<div class="no-access">No active mailboxes found.</div>'
    return
  }

  activeAccount=accounts[0]||null
  renderAccounts()
  renderComposeAccounts()
  await loadMailRulesForUser()
  await applyLaunchTarget()
  startBackgroundMailChecks()
}
function renderAccounts(){
  if(!accountList)return
  if(!accounts.length){accountList.innerHTML='<div class="no-access">No mailbox access.</div>';return}
  accountList.innerHTML=accounts.map(a=>`<button class="account-btn ${!allInboxesMode&&activeAccount?.email===a.email?'active':''}" data-email="${esc(a.email)}"><span class="account-copy"><strong>${esc(a.name)}</strong><span>${esc(a.email)}</span></span></button>`).join('')
  accountList.querySelectorAll('[data-email]').forEach(b=>b.onclick=async()=>{
    activeAccount=accounts.find(a=>a.email===b.dataset.email)
    allInboxesMode=false
    activeFolder='Inbox'
    activeMessageId=null
    activeMessage=null
    clearOpenMessage()
    clearFullSearchCache()
    document.querySelectorAll('.folder').forEach(x=>x.classList.toggle('active',false))
    renderAccounts()
    renderComposeAccounts()
    mailboxHeading.textContent='Inbox'
    mailboxAddress.textContent=activeAccount?.email||''

    // Always refresh when switching mailboxes so one mailbox can never
    // display stale rows cached from an earlier bad sync.
    const switchedKey=sessionMailboxCacheKey(activeAccount?.email,'Inbox')
    if(switchedKey)sessionMailboxCache.delete(switchedKey)
    renderReader()
    closeMobileMenu()
    await loadMessages({reset:true,force:true})
  })
}
function clearFullSearchCache(){ activeListRequest++; mailLoading=false }
function listViewKey(){
  return [combinedFolderActive()?'ALL':activeAccount?.email,activeFolder,mailSort?.value||'newest',(searchInput?.value||'').trim(),providerDraftsMode?'provider':''].join('|')
}
function actualFolder(folder){return folder==='Starred'?'Inbox':folder}
function identity(mailbox,folder,uid){return [String(mailbox||''),actualFolder(folder||'Inbox'),String(uid||'')].map(encodeURIComponent).join('|')}
function decodeIdentity(value){const parts=String(value||'').split('|');return parts.length===3?parts.map(decodeURIComponent):null}
async function fetchListPage({folder,mailbox,combined,query,sort,reset}){
  const sources=combined?accounts.map(a=>a.email):[mailbox]
  const cursor=reset?{}:{...mailboxPages}, rows=[]
  let successes=0,failures=0
  const pending=sources.filter(email=>cursor[email]?.more!==false)
  // Limit parallel IMAP sessions. Each mailbox remains individually authorized.
  for(let i=0;i<pending.length;i+=2){
    const batch=pending.slice(i,i+2)
    const results=await Promise.allSettled(batch.map(async email=>{
      const page=cursor[email]?.page||0
      const result=await callMailFunction({action:'list',folder,mailbox_email:email,query,page,page_size:mailPageSize,sort})
      const messages=Array.isArray(result)?result:(result?.messages||[])
      return {messages:messages.map(m=>({...m,mailbox_email:email,sourceFolder:actualFolder(m.sourceFolder||folder)})),hasMore:Array.isArray(result)?messages.length===mailPageSize:result?.hasMore===true,page}
    }))
    results.forEach((result,index)=>{
      if(result.status==='fulfilled'){successes++;rows.push(...result.value.messages);cursor[batch[index]]={page:result.value.page+1,more:result.value.hasMore}}
      else {failures++;cursor[batch[index]]={page:cursor[batch[index]]?.page||0,more:true}}
    })
  }
  if(failures&&!successes)throw new Error('Mailboxes could not be refreshed. Please retry.')
  return {rows,cursor,failures,hasMore:pending.some(email=>cursor[email]?.more!==false)}
}
async function loadMessages({reset=true,force=false}={}){
  if(!activeAccount)return
  if(activeFolder==='Drafts'&&!providerDraftsMode){activeListRequest++;mailLoading=false;mailHasMore=false;viewLoadedKey='';return renderSavedDraftList()}
  if(!reset&&(mailLoading||!mailHasMore))return
  const scope=listViewKey(), request=++activeListRequest
  const folder=activeFolder, mailbox=activeAccount.email, combined=combinedFolderActive(), query=(searchInput?.value||'').trim(), sort=mailSort?.value||'newest'
  const currentScope=viewLoadedKey===scope
  const position=isMobileMenuMode()?window.scrollY:messageList.scrollTop
  if(reset&&!currentScope){
    if(viewLoadedKey)listScrollByView.set(viewLoadedKey,position)
    selectedIds.clear();selectionMode=false;currentMessages=[];mailPage=0;mailHasMore=false;mailboxPages={}
    if(!query&&(restoreSessionMailboxCache()||restoreMailboxSnapshot())){renderMessages();updateLoadMore()}
    else renderMessageListSkeleton()
  }
  mailboxHeading.textContent=folderHeading();updateMailboxAddress()
  const wantedPage=reset?0:mailPage
  mailLoading=true
  if(loadMoreBtn){loadMoreBtn.disabled=true;loadMoreBtn.textContent=reset?'Refreshing…':'Loading more…'}
  try{
    const result=await fetchListPage({folder,mailbox,combined,query,sort,reset})
    if(request!==activeListRequest||scope!==listViewKey())return
    const previous=new Map((reset?[]:currentMessages).map(m=>[messageKey(m),m]))
    // Reset pages on explicit refresh; Load more merges by mailbox/folder/UID.
    for(const row of result.rows)previous.set(messageKey(row),row)
    currentMessages=[...previous.values()].sort(dateCompare)
    mailPage=wantedPage+1;mailboxPages=result.cursor;mailHasMore=result.hasMore;viewLoadedKey=scope
    await loadSnoozedState()
    if(request!==activeListRequest||scope!==listViewKey())return
    renderMessages();updateLoadMore();saveMailboxSnapshot();updateNetworkBanner()
    if(result.failures&&networkBanner){networkBanner.hidden=false;networkBanner.textContent='Some mailboxes are unavailable. Load more or refresh to retry.'}
    if(reset){const restore=currentScope?position:(listScrollByView.get(scope)||0);requestAnimationFrame(()=>{if(scope!==listViewKey())return;if(isMobileMenuMode())window.scrollTo(0,restore);else messageList.scrollTop=restore})}
    void loadUnreadCount()
  }catch(error){
    if(request!==activeListRequest||scope!==listViewKey())return
    if(!currentMessages.length&&!query&&!restoreMailboxSnapshot())messageList.innerHTML=`<div class="empty-reader" style="height:220px"><strong>Unable to load mail</strong><span>${esc(error.message||'Try refreshing.')}</span></div>`
    if(networkBanner){networkBanner.hidden=false;networkBanner.textContent=(currentMessages.length?'Showing saved mail. ':'')+(error.message||'Try refreshing.')}
  }finally{
    if(request===activeListRequest){mailLoading=false;if(loadMoreBtn){loadMoreBtn.disabled=false;loadMoreBtn.textContent='Load more emails'}updateLoadMore()}
  }
}
function updateLoadMore(){
  if(loadMoreWrap)loadMoreWrap.hidden=!mailHasMore||(activeFolder==='Drafts'&&!providerDraftsMode)
}

function filteredMessages(){
  const filter=mailFilter?.value||'all'
  return currentMessages.filter(m=>{
    // Server-side TEXT search can match the message body even when headers do not.
    if(activeFolder==='Starred'&&m.flagged!==true)return false
    if(snoozedMessageKeys.has(snoozedKey(m.mailbox_email||activeAccount?.email||'',m.sourceFolder||activeFolder,m.uid)))return false
    if(filter==='unread'&&m.seen!==false)return false
    if(filter==='starred'&&m.flagged!==true)return false
    if(filter==='attachments'&&m.hasAttachments!==true)return false
    return true
  })
}
function searchMatchInfo(message){
  const raw=(searchInput?.value||'').trim()
  if(!raw)return null
  const q=raw.toLowerCase()

  const subject=String(message.subject||'')
  if(subject.toLowerCase().includes(q))return {where:'subject',value:subject}

  const sender=String(message.sender||'')
  const from=String(message.from||'')
  if(sender.toLowerCase().includes(q))return {where:'sender',value:sender}
  if(from.toLowerCase().includes(q))return {where:'email',value:from}

  const to=String(message.to||'')
  if(to.toLowerCase().includes(q))return {where:'recipient',value:to}

  const cc=String(message.cc||'')
  if(cc.toLowerCase().includes(q))return {where:'recipient',value:cc}

  return null
}

function searchMatchLabel(message){
  const match=searchMatchInfo(message)
  if(!match)return ''
  const raw=(searchInput?.value||'').trim()
  return '<span class="search-match-note">“'+esc(raw)+'” found in '+esc(match.where)+': '+esc(match.value)+'</span>'
}
function groupedMessages(){
  const msgs=filteredMessages()
  if(!conversationView)return msgs.map(message=>({latest:message,messages:[message],count:1})).sort((a,b)=>dateCompare(a.latest,b.latest))
  const groups=new Map()
  for(const message of msgs){
    const refs=String(message.references||message.inReplyTo||'').match(/<[^<>]+>/g)||[]
    const key=(message.mailbox_email||activeAccount?.email||'')+'|'+(refs[0]||message.messageId||messageKey(message))
    if(!groups.has(key))groups.set(key,[])
    groups.get(key).push(message)
  }
  return [...groups.values()].map(thread=>{
    thread.sort((a,b)=>(Date.parse(b.date)||0)-(Date.parse(a.date)||0))
    return {latest:thread[0],messages:thread,count:thread.length}
  }).sort((a,b)=>dateCompare(a.latest,b.latest))
}

function senderDisplayName(message){
  const raw=String(message.sender||message.from||'Unknown sender').trim()
  const angle=raw.match(/^\s*"?([^"<]+?)"?\s*<[^>]+>\s*$/)
  if(angle?.[1])return angle[1].trim()
  if(raw.includes('@')){
    const email=(raw.match(/<?([^<>\s]+@[^<>\s]+)>?/)||[])[1]||raw
    return email.split('@')[0]||email
  }
  return raw
}
function senderDisplayEmail(message){
  const raw=String(message.from||message.sender||'').trim()
  const match=raw.match(/<?([^<>\s]+@[^<>\s]+)>?/)
  return match?.[1]||raw
}

function messageKey(message){
  return message?identity(message.mailbox_email||activeAccount?.email,message.sourceFolder||activeFolder,message.uid):''
}
function findMessage(keyOrUid){
  const value=String(keyOrUid||'')
  if(value.includes('|'))return currentMessages.find(message=>messageKey(message)===value)
  const rows=currentMessages.filter(message=>String(message.uid)===value)
  return rows.length===1?rows[0]:null
}
function resolvedMessage(keyOrUid){
  return findMessage(keyOrUid)||(activeMessage&&messageKey(activeMessage)===String(keyOrUid)?activeMessage:null)
}
function messageFolder(keyOrUid){return resolvedMessage(keyOrUid)?.sourceFolder||decodeIdentity(keyOrUid)?.[1]||actualFolder(activeFolder)}
function messageMailbox(keyOrUid){return resolvedMessage(keyOrUid)?.mailbox_email||decodeIdentity(keyOrUid)?.[0]||activeAccount?.email||''}
function messageUid(keyOrUid){return String(resolvedMessage(keyOrUid)?.uid||decodeIdentity(keyOrUid)?.[2]||keyOrUid||'')}

function listPreview(message){
  if(message.snippet)return message.snippet
  const cached=getCachedMessage(message.mailbox_email||activeAccount?.email,message.sourceFolder||activeFolder,message.uid)
  if(cached&&(!message.messageId||cached.messageId===message.messageId))return String(cached.body||'').replace(/\s+/g,' ').slice(0,180)||senderDisplayEmail(message)
  return senderDisplayEmail(message)
}
function renderMessages(){
  if(activeFolder==='Drafts'&&!providerDraftsMode){void renderSavedDraftList();return}
  saveSessionMailboxCache()
  const threads=groupedMessages()
  messageList.innerHTML=threads.length?threads.map(thread=>{
    const m=thread.latest
    const key=messageKey(m)
    const selected=selectedIds.has(key)
    const unread=thread.messages.some(x=>x.seen===false)
    const active=activeMessageId&&thread.messages.some(x=>messageKey(x)===String(activeMessageId))
    const sourceLabel=combinedFolderActive()&&m.mailbox_email?`<span class="source-mailbox-full">${esc(m.mailbox_email)} · </span><span class="source-mailbox-compact">${esc(m.mailbox_email.split('@')[0])} · </span>`:''
    const correspondent=activeFolder==='Sent'?(m.to||m.cc||m.from||'Unknown recipient'):senderDisplayName(m)
    return `<div class="message-swipe-shell" data-shell-id="${esc(key)}">
      <div class="swipe-action swipe-action-read">${m.seen===false?'Read':'Unread'}</div>
      <div class="swipe-action swipe-action-delete">Delete</div>
      <div class="message-row-wrap ${selectionMode?'selecting':''} ${unread?'unread':''} ${selected?'selected':''}" data-wrap-id="${esc(key)}">
        <button class="message-select ${selectionMode?'show':''}" data-select-id="${esc(key)}" type="button" aria-label="${selected?'Deselect':'Select'} message">
          <span class="selection-dot">${selected?'✓':''}</span>
        </button>
        <button class="message-star ${m.flagged?'active':''}" data-star-id="${esc(key)}" type="button" aria-label="${m.flagged?'Unstar':'Star'} message"><span aria-hidden="true">★</span><span class="mobile-star-label">${m.flagged?'Unstar':'Star'}</span></button>
        <button class="message-row ${unread?'unread':''} ${active?'active':''}" data-id="${esc(key)}">
          <span class="sender">${esc(correspondent)}</span>
          <span class="time">${esc(formatDate(m.date))}</span>
          <span class="subject">${esc(m.subject||'(No subject)')}${thread.count>1?` <span class="thread-count">(${thread.count})</span>`:''}</span>
          <span class="snippet">${sourceLabel}${thread.count>1?'Conversation · ':''}${esc(listPreview(m))}${m.hasAttachments?' · Attachment':''}</span>
          ${searchMatchLabel(m)}
        </button>
      </div>
    </div>`
  }).join(''):'<div class="empty-reader" style="height:220px"><strong>No messages</strong><span>This folder is empty.</span></div>'

  messageList.querySelectorAll('[data-id]').forEach(r=>r.onclick=e=>{
    if(selectionMode){e.preventDefault();toggleSelected(r.dataset.id);return}
    const message=findMessage(r.dataset.id)
    listScrollByView.set(listViewKey(),isMobileMenuMode()?window.scrollY:messageList.scrollTop)
    if(message){
      // Store the list state in the preceding history entry before opening mail.
      // Otherwise browser Back can land on an unscoped default inbox URL.
      const origin=new URL(location.href)
      origin.searchParams.delete('uid')
      origin.searchParams.delete('mailbox')
      origin.searchParams.delete('folder')
      origin.searchParams.set('viewFolder',activeFolder)
      origin.searchParams.set('viewMailbox',activeAccount?.email||'')
      origin.searchParams.set('viewCombined',allInboxesMode?'1':'0')
      history.replaceState({mailReaderEntry:false},'',origin.pathname+origin.search+origin.hash)
      const entry=new URL(location.href)
      entry.searchParams.set('mailbox',message.mailbox_email||activeAccount?.email||'')
      entry.searchParams.set('folder',message.sourceFolder||activeFolder)
      entry.searchParams.set('uid',String(message.uid))
      entry.searchParams.set('viewFolder',activeFolder)
      entry.searchParams.set('viewMailbox',activeAccount?.email||'')
      entry.searchParams.set('viewCombined',allInboxesMode?'1':'0')
      history.pushState({mailReaderEntry:true},'',entry.pathname+entry.search+entry.hash)
    }
    loadMessage(r.dataset.id)
  })
  messageList.querySelectorAll('[data-star-id]').forEach(btn=>btn.onclick=async e=>{e.stopPropagation();if(selectionMode){toggleSelected(btn.dataset.starId);return}await toggleMessageFlag(btn.dataset.starId)})
  messageList.querySelectorAll('[data-select-id]').forEach(btn=>btn.onclick=e=>{e.stopPropagation();toggleSelected(btn.dataset.selectId)})
  attachLongPressHandlers()
  attachMessageSwipeHandlers()
  updateBulkToolbar()
}

function visibleMessageIds(){
  return filteredMessages().map(messageKey)
}
async function loadUnreadCount(){
  const badge=document.getElementById('inboxUnreadCount')
  if(!badge||!activeAccount)return

  try{
    let count=0

    if(activeFolder==='Inbox'&&allInboxesMode){
      const counts=await callMailFunction({action:'all_counts'})
      count=Number(counts?.Inbox||0)
    }else{
      const counts=await callMailFunction({action:'counts',mailbox_email:activeAccount.email})
      count=Number(counts?.Inbox||0)
    }

    badge.textContent=String(count)
    badge.hidden=count<1
  }catch{}
}
function enterSelectionMode(uid){
  selectionMode=true
  if(uid)selectedIds.add(String(uid))
  renderMessages()
}
function exitSelectionMode(){
  selectionMode=false
  selectedIds.clear()
  renderMessages()
}
function toggleSelected(uid){
  const id=String(uid)
  selectionMode=true
  if(selectedIds.has(id))selectedIds.delete(id)
  else selectedIds.add(id)
  if(!selectedIds.size)selectionMode=false
  renderMessages()
}
function updateBulkToolbar(){
  if(!bulkToolbar)return
  bulkToolbar.hidden=!selectionMode
  if(bulkCount)bulkCount.textContent=`${selectedIds.size} selected`
  const ids=visibleMessageIds()
  const allSelected=ids.length&&ids.every(id=>selectedIds.has(id))
  if(bulkSelectAllBtn)bulkSelectAllBtn.textContent=allSelected?'Clear all':'Select all'
  if(headerSelectAllBtn){
    const label=headerSelectAllBtn.querySelector('.phone-label');if(label)label.textContent=allSelected?'Clear':'Select'
    headerSelectAllBtn.classList.toggle('active',!!allSelected)
    headerSelectAllBtn.title=allSelected?'Clear all':'Select all'
    headerSelectAllBtn.setAttribute('aria-label',allSelected?'Clear all':'Select all')
  }
}
function attachLongPressHandlers(){
  messageList.querySelectorAll('[data-wrap-id]').forEach(wrap=>{
    const uid=wrap.dataset.wrapId
    let moved=false
    wrap.addEventListener('touchstart',()=>{
      moved=false
      clearTimeout(longPressTimer)
      longPressTimer=setTimeout(()=>{if(!moved)enterSelectionMode(uid)},500)
    },{passive:true})
    wrap.addEventListener('touchmove',()=>{moved=true;clearTimeout(longPressTimer)},{passive:true})
    wrap.addEventListener('touchend',()=>clearTimeout(longPressTimer),{passive:true})
    wrap.addEventListener('touchcancel',()=>clearTimeout(longPressTimer),{passive:true})
  })
}
function attachMessageSwipeHandlers(){
  messageList.querySelectorAll('[data-shell-id]').forEach(shell=>{
    let sx=0,sy=0,lx=0,ly=0,tracking=false
    const row=shell.querySelector('.message-row-wrap')
    shell.addEventListener('touchstart',e=>{
      if(selectionMode||e.touches.length!==1)return
      const t=e.touches[0];sx=lx=t.clientX;sy=ly=t.clientY;tracking=true
    },{passive:true})
    shell.addEventListener('touchmove',e=>{
      if(!tracking||e.touches.length!==1)return
      const t=e.touches[0];lx=t.clientX;ly=t.clientY
      const dx=lx-sx,dy=ly-sy
      if(Math.abs(dx)>12&&Math.abs(dx)>Math.abs(dy)){
        row.style.transform=`translateX(${Math.max(-88,Math.min(88,dx))}px)`
      }
    },{passive:true})
    shell.addEventListener('touchend',async e=>{
      if(!tracking)return
      tracking=false
      const t=e.changedTouches?.[0],dx=(t?.clientX??lx)-sx,dy=(t?.clientY??ly)-sy
      row.style.transform=''
      if(Math.abs(dx)<65||Math.abs(dx)<=Math.abs(dy)*1.15)return
      const uid=shell.dataset.shellId
      if(dx>0){
        const m=findMessage(uid)
        const action=m?.seen===false?'mark_read':'mark_unread'
        try{await setMessageState(action,uid);if(m)m.seen=action==='mark_read';renderMessages()}catch(err){alert(err.message||'Unable to update message.')}
      }else{
        const source=messageFolder(uid)
        if(source==='Trash'){
          if(!confirm('Permanently delete this email?'))return
        }
        try{
          await callMailFunction({action:'delete',folder:source,uid:messageUid(uid),mailbox_email:messageMailbox(uid)})
          currentMessages=currentMessages.filter(x=>messageKey(x)!==String(uid))
          selectedIds.delete(String(uid))
          renderMessages()
        }catch(err){alert(err.message||'Unable to delete email.')}
      }
    },{passive:true})
  })
}
async function runBulkAction(action){
  const ids=[...selectedIds]
  if(!ids.length)return
  const permanent=action==='delete'&&ids.every(uid=>messageFolder(uid)==='Trash')
  if(action==='delete'&&!confirm(permanent?'Permanently delete selected emails?':'Move selected emails to Trash?'))return
  setBulkBusy(true)
  try{
    for(const uid of ids){
      await callMailFunction({
        action,
        folder:messageFolder(uid),
        uid:messageUid(uid),
        mailbox_email:messageMailbox(uid)
      })
      const row=findMessage(uid)
      if(action==='mark_read'&&row)row.seen=true
      if(action==='mark_unread'&&row)row.seen=false
      if(action==='star'&&row)row.flagged=true
      if(action==='unstar'&&row)row.flagged=false
      if(action==='delete'||action==='archive')currentMessages=currentMessages.filter(x=>messageKey(x)!==String(uid))
    }
    exitSelectionMode()
  }catch(error){
    alert(error.message||'Unable to update selected emails.')
    renderMessages()
  }finally{setBulkBusy(false)}
}
function setBulkBusy(busy){
  bulkToolbar?.querySelectorAll('button').forEach(btn=>btn.disabled=busy)
}


function formatBytes(bytes=0){
  const n=Number(bytes)||0
  if(n<1024)return n+' B'
  if(n<1024*1024)return (n/1024).toFixed(1)+' KB'
  return (n/(1024*1024)).toFixed(1)+' MB'
}
function safeAttachmentName(name='Attachment'){
  return String(name||'Attachment').replace(/[\r\n"]/g,' ').trim()||'Attachment'
}
function renderComposeAttachments(){
  if(!composeAttachmentList)return
  composeAttachmentList.innerHTML=composeAttachments.map((a,i)=>`
    <div class="compose-attachment-chip">
      <span class="attachment-chip-copy"><strong>${esc(a.filename||'Attachment')}</strong><small>${esc(formatBytes(a.size||0))}</small></span>
      <button type="button" data-remove-attachment="${i}" aria-label="Remove attachment">× <span class="phone-label">Remove</span></button>
    </div>`).join('')
  composeAttachmentList.querySelectorAll('[data-remove-attachment]').forEach(btn=>btn.addEventListener('click',()=>{
    composeAttachments.splice(Number(btn.dataset.removeAttachment),1)
    renderComposeAttachments()
    scheduleDraftSave()
  }))
}
function fileToAttachment(file){
  return new Promise((resolve,reject)=>{
    const reader=new FileReader()
    reader.onerror=()=>reject(new Error('Unable to read '+file.name))
    reader.onload=()=>{
      const dataUrl=String(reader.result||'')
      const comma=dataUrl.indexOf(',')
      resolve({
        filename:safeAttachmentName(file.name),
        mimeType:file.type||'application/octet-stream',
        size:file.size,
        dataUrl,
        base64:comma>=0?dataUrl.slice(comma+1):''
      })
    }
    reader.readAsDataURL(file)
  })
}
async function addComposeFiles(files){
  const incoming=[...(files||[])]
  if(!incoming.length)return
  const currentSize=composeAttachments.reduce((sum,a)=>sum+(Number(a.size)||0),0)
  const incomingSize=incoming.reduce((sum,f)=>sum+(Number(f.size)||0),0)
  if(currentSize+incomingSize>12*1024*1024){
    alert('Attachments can total up to 12 MB per email.')
    return
  }
  attachmentReads+=1
  try{
    const converted=await Promise.all(incoming.map(fileToAttachment))
    composeAttachments.push(...converted)
    renderComposeAttachments()
    scheduleDraftSave()
  }catch(error){alert(error.message||'Unable to add attachment.')}finally{attachmentReads-=1}
}
function attachmentPreviewHtml(a){
  const type=String(a.mimeType||'').toLowerCase()
  const url=/^data:(?:image\/(?:png|jpeg|gif|webp|bmp|avif)|application\/pdf);base64,[a-z0-9+/=\s]+$/i.test(a.dataUrl||'')?a.dataUrl:''
  if(type.startsWith('image/')&&url)return `<img class="attachment-preview-image" src="${url}" alt="${esc(a.filename||'Attachment')}">`
  if(type==='application/pdf'&&url)return `<iframe class="attachment-preview-pdf" src="${url}" title="${esc(a.filename||'PDF')}"></iframe>`
  return `<div class="attachment-no-preview"><strong>No inline preview available</strong><span>${esc(a.filename||'Attachment')}</span></div>`
}
async function ensureAttachmentData(index){
  const message=activeMessage
  if(!message)throw Error('No email selected.')
  const i=Number(index), loaded=await fetchAttachmentFor(message,i)
  if(activeMessage===message)message.attachments[i]=loaded
  return loaded
}
async function openAttachmentPreview(index){
  try{
    const existing=activeMessage?.attachments?.[Number(index)]
    if(attachmentPreviewTitle)attachmentPreviewTitle.textContent=existing?.filename||'Attachment'
    if(attachmentPreviewBody)attachmentPreviewBody.innerHTML='<div class="attachment-no-preview"><strong>Loading attachment…</strong></div>'
    attachmentPreviewModal?.classList.remove('hidden')
    const a=await ensureAttachmentData(index)
    if(attachmentPreviewBody)attachmentPreviewBody.innerHTML=attachmentPreviewHtml(a)
  }catch(error){
    if(attachmentPreviewBody)attachmentPreviewBody.innerHTML=`<div class="attachment-no-preview"><strong>Unable to load attachment</strong><span>${esc(error.message||'Try again.')}</span></div>`
  }
}
async function downloadAttachment(index){
  try{
    const a=await ensureAttachmentData(index)
    if(!a?.dataUrl)return
    const link=document.createElement('a')
    const base64=a.base64||String(a.dataUrl).split(',')[1]||''
    const bytes=Uint8Array.from(atob(base64),c=>c.charCodeAt(0))
    const objectUrl=URL.createObjectURL(new Blob([bytes],{type:'application/octet-stream'}))
    link.href=objectUrl
    link.download=safeAttachmentName(a.filename)
    document.body.appendChild(link)
    link.click()
    link.remove()
    setTimeout(()=>URL.revokeObjectURL(objectUrl),60000)
  }catch(error){alert(error.message||'Unable to download attachment.')}
}
function renderMessageAttachments(message){
  const items=message?.attachments||[]
  if(!items.length)return ''
  return `<section class="reader-attachments">
    <h3>Attachments <span>${items.length}</span></h3>
    <div class="reader-attachment-grid">
      ${items.map((a,i)=>`<div class="reader-attachment-card">
        <div class="reader-attachment-info">
          <strong>${esc(a.filename||'Attachment')}</strong>
          <span>${esc(a.mimeType||'File')} · ${esc(formatBytes(a.size||0))}</span>
        </div>
        <div class="reader-attachment-actions">
          ${(/^image\//i.test(a.mimeType||'')||a.mimeType==='application/pdf')? `<button type="button" data-preview-attachment="${i}">Preview</button>` : ''}
          <button type="button" data-download-attachment="${i}">Download</button>
        </div>
      </div>`).join('')}
    </div>
  </section>`
}


function messageCacheKey(mailbox,folder,uid){
  return `dfl_opened_message_v1:${session.user.id}:${mailbox}:${folder}:${uid}`
}
function getCachedMessage(mailbox,folder,uid){
  try{
    const raw=localStorage.getItem(messageCacheKey(mailbox,folder,uid))
    if(!raw)return null
    const cached=JSON.parse(raw)
    return cached&&String(cached.uid)===String(uid)?cached:null
  }catch{return null}
}
function saveMessageCache(message){
  if(!activeAccount||!message?.uid)return
  const folder=actualFolder(message.sourceFolder||activeFolder)
  try{
    const clean={...message,attachments:(message.attachments||[]).map(a=>({
      filename:a.filename||'Attachment',
      mimeType:a.mimeType||'application/octet-stream',
      contentId:a.contentId||'',
      size:Number(a.size)||0
    }))}
    localStorage.setItem(messageCacheKey(message.mailbox_email||activeAccount.email,folder,message.uid),JSON.stringify(clean))
  }catch{}
}
async function loadThreadConversation(message){
  if(!conversationView)return [message]
  const group=groupedMessages().find(thread=>thread.messages.some(row=>messageKey(row)===messageKey(message)))
  if(!group||group.messages.length<2)return [message]
  const related=group.messages.filter(row=>messageKey(row)!==messageKey(message)).slice(0,9)
  // Only headers are shown initially; do not fetch every full conversation body.
  return [...related.map(row=>({...row,summaryOnly:true})),message].sort((a,b)=>(Date.parse(a.date)||0)-(Date.parse(b.date)||0))
}
function renderThreadConversation(messages,active){
  if(!messages||messages.length<2)return '<div class="reader-body" data-email-content="0"></div>'
  return `<section class="thread-conversation">${messages.map((item,index)=>item.summaryOnly?
    `<details class="thread-message"><summary>${esc(item.sender||item.from||'Unknown sender')} · ${esc(formatFullDate(item.date))}</summary><div class="thread-message-body" data-email-content="${index}"></div></details>`:
    `<article class="thread-message active"><div class="thread-message-head"><strong>${esc(item.sender||item.from||'Unknown sender')}</strong><span>${esc(formatFullDate(item.date))}</span></div><div class="thread-message-body" data-email-content="${index}"></div></article>`).join('')}</section>`
}
async function fetchAttachmentFor(message,index){
  const a=message.attachments?.[index]
  if(!a)throw Error('Attachment not found.')
  if(a.dataUrl&&a.base64)return a
  const loaded=await callMailFunction({action:'get_attachment',folder:actualFolder(message.sourceFolder||activeFolder),uid:String(message.uid),mailbox_email:message.mailbox_email||activeAccount?.email,attachment_index:index})
  return {...a,...loaded}
}
function mountMessageBodies(container,messages){
  container.querySelectorAll('[data-email-content]').forEach(el=>{
    const item=messages[Number(el.dataset.emailContent)]||messages[0]
    if(!item)return
    const mount=message=>mountEmail(el,message,{loadInline:index=>fetchAttachmentFor(message,index)})
    if(!item.summaryOnly){mount(item);return}
    const details=el.closest('details')
    details?.addEventListener('toggle',async()=>{
      if(!details.open||el.dataset.loaded)return
      el.dataset.loaded='loading';el.textContent='Loading email…'
      try{const full=await callMailFunction({action:'get',folder:item.sourceFolder,mailbox_email:item.mailbox_email,uid:item.uid,message_id:item.messageId||''});if(!el.isConnected)return;mount({...item,...full});el.dataset.loaded='yes'}
      catch{el.textContent='Could not load. Close and reopen to retry.';delete el.dataset.loaded}
    })
  })
}

function fullscreenEmailMarkup(message){
  const mailbox=message?.mailbox_email||activeAccount?.email||''
  return `
    <article class="email-fullscreen-message">
      <div class="eyebrow dark">Message</div>
      <h2>${esc(message?.subject||'(No subject)')}</h2>
      <div class="email-fullscreen-meta">
        From: ${esc(message?.sender||message?.from||'')}<br>
        To: ${esc(message?.to||mailbox)}<br>
        Mailbox: ${esc(mailbox)}<br>
        ${esc(formatFullDate(message?.date))}
      </div>
      ${renderThreadConversation([message],message)}
    </article>
  `
}

function openEmailFullscreen(){
  if(!activeMessage||!emailFullscreenModal||!emailFullscreenBody)return
  emailFullscreenBody.innerHTML=fullscreenEmailMarkup(activeMessage)
  mountMessageBodies(emailFullscreenBody,[activeMessage])
  emailFullscreenModal.classList.remove('hidden')
  document.body.classList.add('email-fullscreen-open')
}

function closeEmailFullscreen(){
  emailFullscreenModal?.classList.add('hidden')
  document.body.classList.remove('email-fullscreen-open')
}

closeEmailFullscreenBtn?.addEventListener('click',closeEmailFullscreen)
emailFullscreenModal?.addEventListener('click',e=>{if(e.target===emailFullscreenModal)closeEmailFullscreen()})
document.addEventListener('keydown',e=>{if(e.key==='Escape'&&!emailFullscreenModal?.classList.contains('hidden'))closeEmailFullscreen()})

// Local SVG action icons avoid blocking the reader on an external script.
const actionIcons={
 'more-horizontal':'<circle cx="5" cy="12" r="1"/><circle cx="12" cy="12" r="1"/><circle cx="19" cy="12" r="1"/>',
 reply:'<path d="M9 10H15a5 5 0 0 1 5 5v3M9 4l-6 6 6 6"/>',
 'reply-all':'<path d="m7 5-5 5 5 5m5-10-5 5 5 5M8 10h7a5 5 0 0 1 5 5v3"/>',
 forward:'<path d="M15 4l6 6-6 6M21 10h-12a5 5 0 0 0-5 5v3"/>',
 'maximize-2':'<path d="M15 3h6v6m0-6-7 7M9 21H3v-6m0 6 7-7"/>',
 mail:'<rect x="3" y="5" width="18" height="14" rx="2"/><path d="m3 7 9 6 9-6"/>',
 'mail-open':'<path d="M3 10l9-6 9 6v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2zM3 10l9 6 9-6"/>',
 star:'<path d="m12 2 3 6 7 1-5 5 1 7-6-3-6 3 1-7-5-5 7-1z"/>',
 archive:'<rect x="3" y="3" width="18" height="5" rx="1"/><path d="M5 8v12h14V8m-9 4h4"/>',
 'shield-alert':'<path d="M12 2 3 6v6c0 5 4 8 9 10 5-2 9-5 9-10V6zM12 8v5m0 3h.01"/>',
 'folder-input':'<path d="M3 5h6l2 3h10v11H3zM2 13h9m-3-3 3 3-3 3"/>',
 'trash-2':'<path d="M3 6h18M8 6V3h8v3M6 6l1 15h10l1-15M10 10v7m4-7v7"/>'
}
function drawActionIcons(root){
  root.querySelectorAll('i[data-lucide]').forEach(el=>{
    const icon=actionIcons[el.dataset.lucide]
    if(icon)el.outerHTML='<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">'+icon+'</svg>'
  })
}

function wireReaderActions(message,sourceFolder){
  const actions=document.getElementById('readerActions'),more=document.getElementById('readerMoreBtn'),scrim=document.getElementById('readerMoreScrim')
  const setMore=open=>{actions?.classList.toggle('more-open',open);more?.setAttribute('aria-expanded',String(open));if(scrim)scrim.hidden=!open}
  more?.addEventListener('click',()=>setMore(!actions.classList.contains('more-open')))
  scrim?.addEventListener('click',()=>setMore(false))
  actions?.closest('.reader')?.addEventListener('click',e=>{if(!actions.contains(e.target))setMore(false)})
  actions?.addEventListener('keydown',e=>{if(e.key==='Escape'){setMore(false);more?.focus()}})

  document.getElementById('readerMoreClose')?.addEventListener('click',()=>setMore(false))
  actions?.querySelectorAll('.message-action-btn:not(.phone-more)').forEach(btn=>btn.addEventListener('click',()=>setMore(false)))
  document.getElementById('moveMessageBtn')?.addEventListener('click',()=>{
    const panel=document.createElement('dialog');panel.className='move-folder-dialog'
    panel.innerHTML='<h3>Move email to</h3>'+[['Inbox','Inbox'],['Archive','Archive'],['Junk','Spam'],['Trash','Trash']].filter(([v])=>v!==sourceFolder).map(([v,label])=>'<button type="button" data-target="'+v+'">'+label+'</button>').join('')+'<button type="button" data-cancel>Cancel</button>'
    document.body.append(panel)
    panel.querySelectorAll('[data-target]').forEach(btn=>btn.onclick=()=>{panel.close();void moveActiveMessage(btn.dataset.target)})
    panel.querySelector('[data-cancel]').onclick=()=>panel.close()
    panel.addEventListener('close',()=>panel.remove());panel.showModal()
  })

  document.getElementById('replyMessageBtn')?.addEventListener('click',()=>openReplyComposer(message))
  document.getElementById('replyAllMessageBtn')?.addEventListener('click',()=>openReplyAllComposer(message))
  document.getElementById('forwardMessageBtn')?.addEventListener('click',()=>openForwardComposer(message))
  document.getElementById('expandMessageBtn')?.addEventListener('click',openEmailFullscreen)
  document.getElementById('readMessageBtn')?.addEventListener('click',()=>toggleActiveReadState())
  document.getElementById('starMessageBtn')?.addEventListener('click',()=>toggleActiveStar())
  document.getElementById('archiveMessageBtn')?.addEventListener('click',archiveActiveMessage)
  document.getElementById('spamMessageBtn')?.addEventListener('click',()=>moveActiveMessage('Junk'))
  document.getElementById('deleteMessageBtn')?.addEventListener('click',deleteActiveMessage)
  readerPanel.querySelectorAll('[data-preview-attachment]').forEach(btn=>btn.addEventListener('click',()=>openAttachmentPreview(btn.dataset.previewAttachment)))
  readerPanel.querySelectorAll('[data-download-attachment]').forEach(btn=>btn.addEventListener('click',()=>downloadAttachment(btn.dataset.downloadAttachment)))
  document.getElementById('mobileReaderBack')?.addEventListener('click',closeMobileReader)
}
function readerMetadata(message){
  const from=senderDisplayName(message)
  const address=senderDisplayEmail(message)
  const mailbox=message.mailbox_email||activeAccount?.email||''
  const recipient=message.to||mailbox
  const shortMailbox=mailbox.split('@')[0]
  const initials=from.split(/\s+/).filter(Boolean).slice(0,2).map(v=>v[0]?.toUpperCase()).join('')||'M'
  return `<div class="reader-meta message-meta">
    <div class="message-meta-line">
      <span class="message-avatar" aria-hidden="true">${esc(initials)}</span>
      <div class="message-meta-person"><strong>${esc(from)}</strong><span class="message-sender-address" title="${esc(address)}">${esc(address)}</span></div>
      <time title="${esc(formatFullDate(message.date))}">${esc(formatDate(message.date))}</time>
    </div>
    <details class="message-details">
      <summary>${shortMailbox?'Mailbox: '+esc(shortMailbox)+' · ':''}Details <span aria-hidden="true">⌄</span></summary>
      <dl><dt>From</dt><dd>${esc(message.from||address||from)}</dd><dt>To</dt><dd>${esc(recipient)}</dd>${message.cc?'<dt>Cc</dt><dd>'+esc(message.cc)+'</dd>':''}<dt>Date</dt><dd>${esc(formatFullDate(message.date))}</dd>${mailbox?'<dt>Mailbox</dt><dd>'+esc(mailbox)+'</dd>':''}</dl>
    </details>
  </div>`
}
function renderLoadedMessage(message,threadMessages=[message],{preserveScroll=false}={}){
  if(!readerPanel||!message)return
  const sourceFolder=actualFolder(message.sourceFolder||activeFolder)
  const previousScroll=preserveScroll?readerPanel.scrollTop:0
  readerPanel.innerHTML=`<article class="reader reader-rich">
    <button class="mobile-reader-back" id="mobileReaderBack" type="button">← Back to ${esc(folderHeading())}</button>
    <div class="phone-more-scrim" id="readerMoreScrim" hidden></div>
    <div class="message-actions" id="readerActions">
      <div class="message-action-row message-action-row-primary">
        <button type="button" class="message-action-btn" id="replyMessageBtn" aria-label="Reply" title="Reply"><i data-lucide="reply"></i><span>Reply</span></button>
        <button type="button" class="message-action-btn" id="replyAllMessageBtn" aria-label="Reply all" title="Reply all"><i data-lucide="reply-all"></i><span>Reply all</span></button>
        <button type="button" class="message-action-btn" id="forwardMessageBtn" aria-label="Forward" title="Forward"><i data-lucide="forward"></i><span>Forward</span></button>
        <button type="button" class="message-action-btn phone-more" id="readerMoreBtn" aria-expanded="false" aria-controls="readerMoreActions"><i data-lucide="more-horizontal"></i><span>More</span></button>
      </div>
      <div class="message-action-row message-action-row-secondary" id="readerMoreActions">
        <button type="button" class="message-action-btn" id="starMessageBtn" aria-label="${message.flagged?'Remove from favorites':'Add to favorites'}"><i data-lucide="star"></i><span>${message.flagged?'Remove from favorites':'Add to favorites'}</span></button>
        <button type="button" class="message-action-btn" id="readMessageBtn" aria-label="${message.seen===false?'Mark read':'Mark unread'}" title="${message.seen===false?'Mark read':'Mark unread'}"><i data-lucide="${message.seen===false?'mail-open':'mail'}"></i><span>${message.seen===false?'Mark read':'Mark unread'}</span></button>
        ${sourceFolder!=='Trash'?'<button type="button" class="message-action-btn" id="archiveMessageBtn" aria-label="Archive" title="Archive"><i data-lucide="archive"></i><span>Archive</span></button>':''}
        <button type="button" class="message-action-btn" id="moveMessageBtn"><i data-lucide="folder-input"></i><span>Move to folder</span></button>
        <button type="button" class="message-action-btn" id="expandMessageBtn" aria-label="Expand email" title="Expand email"><i data-lucide="maximize-2"></i><span>Expand email</span></button>
        ${sourceFolder!=='Junk'?'<button type="button" class="message-action-btn" id="spamMessageBtn" aria-label="Spam" title="Spam"><i data-lucide="shield-alert"></i><span>Report spam</span></button>':''}
        <button type="button" class="message-action-btn danger" id="deleteMessageBtn" aria-label="${sourceFolder==='Trash'?'Delete forever':'Delete'}" title="${sourceFolder==='Trash'?'Delete forever':'Delete'}"><i data-lucide="trash-2"></i><span>${sourceFolder==='Trash'?'Delete forever':'Delete'}</span></button>
      </div>
      <button type="button" class="phone-only phone-more-close" id="readerMoreClose">Cancel</button>
    </div>
    <h2 class="message-subject">${esc(message.subject||'(No subject)')}</h2>
    ${readerMetadata(message)}
    ${renderThreadConversation(threadMessages,message)}
    ${renderMessageAttachments(message)}
  </article>`
  mountMessageBodies(readerPanel,threadMessages)
  drawActionIcons(readerPanel)
  wireReaderActions(message,sourceFolder)
  if((window.matchMedia('(max-width:900px)').matches||isMobileMenuMode()))readerPanel.classList.add('mobile-open')
  readerPanel.scrollTop=preserveScroll?previousScroll:0
}
async function loadMessage(keyOrUid,{sourceFolderOverride='',mailboxOverride=''}={}){
  const keyParts=decodeIdentity(keyOrUid)
  const row=keyParts?findMessage(keyOrUid):null
  const uid=String(row?.uid||keyParts?.[2]||keyOrUid||'')
  const mailbox=mailboxOverride||row?.mailbox_email||keyParts?.[0]||activeAccount?.email||''
  const sourceFolder=actualFolder(sourceFolderOverride||row?.sourceFolder||keyParts?.[1]||activeFolder)
  const key=identity(mailbox,sourceFolder,uid), req=++readerRequest
  activeMessageId=key;activeMessage=null
  const current=()=>req===readerRequest&&activeMessageId===key
  let cached=getCachedMessage(mailbox,sourceFolder,uid)
  const normalizeId=value=>String(value||'').trim().replace(/^<|>$/g,'').trim()
  if(cached&&row?.messageId&&normalizeId(cached.messageId)!==normalizeId(row.messageId))cached=null
  if(cached){activeMessage={...cached,sourceFolder,mailbox_email:mailbox};saveOpenMessage();renderLoadedMessage(activeMessage,[activeMessage])}
  else renderReaderSkeleton()
  try{
    const data=await callMailFunction({action:'get',folder:sourceFolder,uid,mailbox_email:mailbox,message_id:row?.messageId||cached?.messageId||''})
    if(!current())return
    if(row?.messageId&&data?.messageId&&normalizeId(row.messageId)!==normalizeId(data.messageId))throw Error('Message changed on the server. Refresh the mailbox and try again.')
    const m={...row,...data,uid,sourceFolder,mailbox_email:mailbox,messageId:data.messageId||row?.messageId||'',seen:row?.seen??data.seen,flagged:row?.flagged??data.flagged}
    activeMessage=m;saveOpenMessage();saveMessageCache(m)
    const listRow=findMessage(key);if(listRow){listRow.snippet=plainEmail(m).replace(/\s+/g,' ').slice(0,180);renderMessages()}
    const threadMessages=await loadThreadConversation(m)
    if(!current())return
    const unchangedCached=cached&&threadMessages.length===1&&
      cached.html===m.html&&cached.body===m.body&&cached.subject===m.subject&&
      cached.from===m.from&&cached.to===m.to&&cached.cc===m.cc&&
      cached.flagged===m.flagged&&cached.seen===m.seen&&
      JSON.stringify(cached.attachments||[])===JSON.stringify(m.attachments||[])
    if(!unchangedCached)renderLoadedMessage(m,threadMessages,{preserveScroll:!!cached})
    if(m.seen===false){
      callMailFunction({action:'mark_read',folder:sourceFolder,uid,mailbox_email:mailbox}).then(()=>{
        const listRow=findMessage(key);if(listRow)listRow.seen=true
        if(current()){m.seen=true;const button=document.getElementById('readMessageBtn');if(button){button.querySelector('span').textContent='Mark unread';button.setAttribute('aria-label','Mark unread');button.title='Mark unread'}}
        if(listRow)renderMessages()
      }).catch(()=>{})
    }
  }catch(error){
    if(!current())return
    if(cached&&networkBanner){networkBanner.hidden=false;networkBanner.textContent='Showing saved email. '+readableMailError(error).message}
    if(!cached){
      readerPanel.innerHTML=`<article class="reader"><button type="button" class="mobile-reader-back" id="mobileReaderBack">← Back to ${esc(folderHeading())}</button><div class="empty-reader"><strong>Unable to open email</strong><span>${esc(error.message||'Try again.')}</span><button type="button" id="retryReader">Retry</button></div></article>`
      document.getElementById('mobileReaderBack')?.addEventListener('click',closeMobileReader)
      document.getElementById('retryReader')?.addEventListener('click',()=>loadMessage(key))
      if((window.matchMedia('(max-width:900px)').matches||isMobileMenuMode()))readerPanel.classList.add('mobile-open')
    }
  }
}

function closeMobileReader(){
  readerRequest++;
  if(history.state?.mailReaderEntry&&new URLSearchParams(location.search).has('uid')){
    history.back()
    return
  }
  readerPanel?.classList.remove('mobile-open')
  activeMessageId=null
  activeMessage=null
  clearOpenMessage()
}
function renderReader(){
  readerRequest++;
  if(!readerPanel)return
  readerPanel.classList.remove('mobile-open')
  readerPanel.innerHTML='<div class="empty-reader"><strong>Select an email</strong><span>Choose a message to read it here.</span></div>'
}
function renderComposeAccounts(){const previous=composeFrom?.value;if(composeFrom){composeFrom.innerHTML=accounts.map(a=>`<option value="${esc(a.email)}" ${activeAccount?.email===a.email?'selected':''}>${esc(a.email)}</option>`).join('');if(previous&&!composeModal?.classList.contains('hidden')&&accounts.some(a=>a.email===previous))composeFrom.value=previous}}


const dflSignatureLogo="https://raw.githubusercontent.com/Merci-Chi/DFLandscape/main/images/text.png"
function signatureProfileFor(mailbox){
 const list=session.user.user_metadata?.email_signature_profiles||{}
 const stored=list[mailbox]
 if(!stored){
   if(/^don(?:[._-]|@)/i.test(String(mailbox||'')))return {name:'Don White',title:'',business:'Desert Forest Landscape',phone:'',website:'',logo:dflSignatureLogo,style:'branded',includeLogo:true}
   return null
 }
 return stored&&typeof stored==='object'?stored:null
}
function signatureTextFor(p){
 return [p.name,p.title,p.business,p.phone,p.website].filter(Boolean).join('\n')
}
function signatureHtmlEscape(x){return String(x||'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]))}
function signatureHref(x){try{const u=new URL(String(x||''));return ['https:','http:'].includes(u.protocol)?u.href:''}catch{return ''}}
function composeHtmlEmail(body,mailbox){
 const p=signatureProfileFor(mailbox)
 if(!p)return ''
 const textSignature=signatureTextFor(p)
 const oldSignature=getSignature(mailbox)
 const original=String(body||'')
 let main=original
 for(const sig of [textSignature,oldSignature].filter(Boolean)){
   const trailer='-- \n'+sig
   if(main.endsWith(trailer))main=main.slice(0,-trailer.length).trimEnd()
 }
 const lines=main.split('\n').map(line=>signatureHtmlEscape(line)).join('<br>')
 const img=signatureHref(p.logo||dflSignatureLogo)
 const url=signatureHref(p.website)
 const name=signatureHtmlEscape(p.name)
 const details=[p.title,p.business,p.phone].filter(Boolean).map(v=>'<div style="padding:2px 0">'+signatureHtmlEscape(v)+'</div>').join('')
 const website=url?'<div><a style="color:#276341;text-decoration:none" href="'+signatureHtmlEscape(url)+'">'+signatureHtmlEscape(p.website)+'</a></div>':''
 const logo=p.includeLogo!==false&&p.style!=='simple'&&img?'<td style="padding-right:16px;vertical-align:top"><img src="'+signatureHtmlEscape(img)+'" width="125" alt="Desert Forest Landscape" style="max-width:125px;height:auto;border:0"></td>':''
 return '<!doctype html><html><body><div style="white-space:normal;font:14px Arial,sans-serif;color:#1b2920">'+lines+'</div>'+
 '<table role="presentation" cellspacing="0" cellpadding="0" style="margin-top:18px;border-top:2px solid #398255;padding-top:14px;font:13px Arial,sans-serif;color:#26352a"><tr>'+logo+
 '<td style="vertical-align:top"><strong style="color:#15452d;font-size:17px">'+name+'</strong>'+details+website+'</td></tr></table></body></html>'
}

function signaturesMap(){
  const value=session.user.user_metadata?.email_signatures
  return value&&typeof value==='object'&&!Array.isArray(value)?value:{}
}
function getSignature(mailbox=composeFrom?.value||activeAccount?.email||''){
  return String(signaturesMap()[mailbox]||'').trim()
}
function appendSignature(body='',mailbox=composeFrom?.value||activeAccount?.email||''){
  const profile=signatureProfileFor(mailbox)
  const signature=profile?signatureTextFor(profile):getSignature(mailbox)
  if(!signature)return body
  const clean=String(body||'')
  if(clean.includes(signature))return clean
  return clean?`${clean}\n\n-- \n${signature}`:`-- \n${signature}`
}
function currentDraft(){
  return {
    from:composeFrom?.value||activeAccount?.email||'',
    to:composeTo?.value||'',
    cc:composeCc?.value||'',
    bcc:composeBcc?.value||'',
    subject:composeSubject?.value||'',
    body:composeBody?.value||'',
    signature_id:activeSignatureId,
    composer_kind:composerKind,
    send_attempt_id:composeDraftRecord?.payload?.send_attempt_id||null,
    attempt_mailbox:composeDraftRecord?.payload?.attempt_mailbox||null,
    send_error_code:composeDraftRecord?.payload?.send_error_code||null,
    send_error_ref:composeDraftRecord?.payload?.send_error_ref||null
  }
}
function draftHasContent(draft=currentDraft()){
  return [draft.to,draft.cc,draft.bcc,draft.subject,draft.body].some(v=>String(v||'').trim())||composeAttachments.length>0
}
function saveDraftNow(){
  if(restoringDraft||!composeModal||composeModal.classList.contains('hidden'))return null
  const draft=currentDraft()
  if(!draft.from||(!composeDraftRecord&&!draftHasContent(draft)))return null
  const status=composeRequiresReview?'delivery_unknown':'draft'
  const created=draftBackup.create(draft,composeAttachments,composeDraftRecord,status)
  composeDraftRecord=created.row
  composeDirty=true
  composeLocalSaved=false
  if(composeDraftNote)composeDraftNote.textContent='Saving draft…'
  created.local.then(ok=>{
    if(composeDraftRecord?.version_id!==created.row.version_id)return
    composeLocalSaved=ok
    composeDirty=!ok
    if(composeDraftNote)composeDraftNote.textContent=ok
      ?(draftBackup.isSynced(created.row)?(providerDraftAck.get(mirrorKey(created.row))===created.row.version_id?'Saved on device, Supabase and Hostinger':'Saved on device and Supabase · Hostinger syncing…'):'Saved on device · syncing to server…')
      :(draftBackup.isSynced(created.row)?'Server saved · device backup unavailable':'Device backup unavailable · saving to server…')
  })
  return created
}
function scheduleDraftSave(){
  if(restoringDraft)return
  // The text is written locally on every input, not after a debounce.
  const created=saveDraftNow()
  if(!created)return
  clearTimeout(draftSaveTimer)
  draftSaveTimer=setTimeout(()=>{void draftBackup.sync(created.row)},350)
}
function finishDraftBackup(){
  const created=saveDraftNow()
  if(created){clearTimeout(draftSaveTimer);void draftBackup.sync(created.row)}
  void draftBackup.flush()
}
function resetComposer(){
  restoringDraft=true
  document.getElementById('composeForm')?.reset()
  renderComposeAccounts()
  if(composeFrom&&activeAccount)composeFrom.value=activeAccount.email
  composeAttachments=[]
  composeDraftRecord=null
  composeLocalSaved=false
  composeRequiresReview=false
  composerKind='new'
  composeOpenedFromDraft=false
  composeDirty=false
  document.getElementById('ccRow')?.classList.add('hidden')
  document.getElementById('bccRow')?.classList.add('hidden')
  renderComposeAttachments()
  if(composeDraftNote)composeDraftNote.textContent=''
  const status=document.getElementById('composeStatus');if(status)status.textContent=''
  restoringDraft=false
}
async function openSavedDraft(row,{allowActive=false}={}){
  if(sendPreparing||attachmentReads||row.status==='discarded')return
  if(!allowActive&&(pendingUndoPayload?.row?.draft_id===row.draft_id||activeSendingDraftId===row.draft_id)){alert('This message is still queued or sending. Wait for the result, or use Undo if available.');return}
  if(!composeModal?.classList.contains('hidden')&&!await closeComposeSafely())return
  if(!accounts.some(a=>a.email.toLowerCase()===row.mailbox_email.toLowerCase())){alert('This mailbox is not currently available. The backup remains saved.');return}
  if(row.payload.send_attempt_id&&row.status!=='sent'&&navigator.onLine){
    try{
      const receipt=await sendStatus(row)
      if(receipt?.status==='accepted'){
        const saved=draftBackup.mark(row,'sent',{send_attempt_id:receipt.attemptId||row.payload.send_attempt_id,send_message_id:receipt.messageId||null,send_error_code:null,send_error_ref:null})
        row=saved.row;await saved.local;void draftBackup.sync(row)
      }else if(definitelyNotSent(receipt)){
        const saved=draftBackup.mark(row,'draft',{...clearSendAttempt,send_error_code:receipt.errorCode||null,send_error_ref:receipt.errorRef||receipt.attemptId||row.payload.send_attempt_id})
        row=saved.row;await saved.local;void draftBackup.sync(row)
      }
    }catch{}
  }
  if(row.status==='sent'&&!confirm('This is an already-sent backup. Open an editable new copy without sending it?'))return
  let attachments=[],copyOnly=row.status==='sent'
  try{attachments=await draftBackup.restoreAttachments(row)}
  catch(error){
    if(!confirm(error.message+' The original backup will not be changed. Open a new text-only copy?'))return
    copyOnly=true
  }
  resetComposer()
  restoringDraft=true
  const draft=row.payload
  composeDraftRecord=copyOnly?null:row
  composeRequiresReview=['queued','sending','delivery_unknown'].includes(row.status)
  if(composeFrom)composeFrom.value=row.mailbox_email
  for(const [el,value] of [[composeTo,draft.to],[composeCc,draft.cc],[composeBcc,draft.bcc],[composeSubject,draft.subject],[composeBody,draft.body]])if(el)el.value=value||''
  composerKind=draft.composer_kind||'new'
  selectComposeSignature(draft.signature_id||'')
  composeAttachments=attachments
  renderComposeAttachments()
  if(draft.cc)document.getElementById('ccRow')?.classList.remove('hidden')
  if(draft.bcc)document.getElementById('bccRow')?.classList.remove('hidden')
  composeModal?.classList.remove('hidden')
  closeMobileMenu()
  composeOpenedFromDraft=true
  restoringDraft=false
  scheduleDraftSave()
  if(composeDraftNote&&composeRequiresReview)composeDraftNote.textContent='Previous delivery unconfirmed · server status checked before retry.'
  if(!copyOnly&&(row.payload.send_error_code||row.payload.send_error_ref)){
    const status=document.getElementById('composeStatus')
    if(status)status.textContent=lastSendProblem(row.payload.send_error_code,row.payload.send_error_ref,composeRequiresReview)+' Your draft is preserved.'
  }
  setTimeout(()=>composeBody?.focus(),50)
}
async function openNewComposer(){
  if(sendPreparing)return
  if(!composeModal?.classList.contains('hidden'))return
  // Do not block composing on a network request when offline.
  resetComposer()
  composeModal?.classList.remove('hidden')
  closeMobileMenu()
  defaultComposeSignature('new')
  void fetchUserSignatures()
  setTimeout(()=>composeTo?.focus(),50)
}
async function setComposeValues({to='',cc='',bcc='',subject='',body='',attachments=[],from=''}={}){
  if(sendPreparing)return
  if(!composeModal?.classList.contains('hidden')&&!await closeComposeSafely())return
  resetComposer()
  restoringDraft=true
  if(from&&composeFrom&&accounts.some(a=>a.email===from))composeFrom.value=from
  if(composeTo)composeTo.value=to
  if(composeCc)composeCc.value=cc
  if(composeBcc)composeBcc.value=bcc
  if(composeSubject)composeSubject.value=subject
  if(composeBody)composeBody.value=body
  composerKind='reply'
  defaultComposeSignature('reply')
  composeAttachments=(attachments||[]).map(a=>({...a}))
  renderComposeAttachments()
  if(cc)document.getElementById('ccRow')?.classList.remove('hidden')
  if(bcc)document.getElementById('bccRow')?.classList.remove('hidden')
  composeModal?.classList.remove('hidden')
  restoringDraft=false
  closeMobileMenu()
  scheduleDraftSave()
  setTimeout(()=>composeBody?.focus(),50)
}
async function renderSavedDraftList(){
  const request=++draftListRequest
  if(activeFolder!=='Drafts'||providerDraftsMode)return
  mailboxHeading.textContent=showDeletedDrafts?'Deleted drafts':'Drafts & recovery'
  mailboxAddress.textContent='Device and Supabase backups · Hostinger mail sync'
  selectionMode=false;selectedIds.clear();currentMessages=[];updateBulkToolbar();updateLoadMore()
  const {rows,connected}=await draftBackup.list()
  for(const row of rows)if(draftBackup.isSynced(row))queueProviderDraft(row)
  if(request!==draftListRequest||activeFolder!=='Drafts'||providerDraftsMode)return
  const q=(searchInput?.value||'').trim().toLowerCase()
  const allowed=new Set(accounts.map(a=>a.email.toLowerCase()))
  draftRows=rows.filter(row=>allowed.has(row.mailbox_email.toLowerCase())&&(showDeletedDrafts?row.status==='discarded':row.status!=='discarded')&&[row.payload.subject,row.payload.to,row.payload.body,row.mailbox_email].some(v=>!q||String(v||'').toLowerCase().includes(q)))
  if(mailSort?.value==='oldest')draftRows.reverse()
  const titles={draft:'Draft',queued:'Queued / interrupted',sending:'Awaiting delivery receipt',delivery_unknown:'Delivery unconfirmed',sent:'Sent backup',discarded:'Deleted · restorable'}
  messageList.innerHTML='<div style="padding:12px 16px"><div class="draft-list-actions"><button type="button" id="openProviderDrafts" class="icon-btn">Mail server drafts</button><button type="button" id="toggleDeletedDrafts" class="icon-btn">'+(showDeletedDrafts?'Back to drafts':'Deleted drafts')+'</button></div><p style="margin:8px 0 0;font-size:13px">'+(showDeletedDrafts?'Select a deleted draft to restore its recovery copy.':connected?'Private server recovery available. Hostinger sync retries automatically.':'Offline or server unavailable. Showing saved device copies.')+'</p></div>'+
    (draftRows.length?draftRows.map(row=>'<button class="message-row recovery-draft-row" data-draft-id="'+esc(row.draft_id)+'"><span class="recovery-draft-top"><span class="sender">'+esc(row.payload.to||'(No recipient)')+' · '+esc(titles[row.status]||row.status)+'</span><span class="time">'+esc(formatDate(row.saved_at))+'</span></span><span class="subject">'+esc(row.payload.subject||'(No subject)')+'</span><span class="snippet">'+esc(row.mailbox_email)+' · '+esc(String(row.payload.body||'').slice(0,120))+'</span></button>').join(''):'<div class="empty-reader" style="height:220px"><strong>'+(showDeletedDrafts?'No deleted drafts':'No saved drafts')+'</strong><span>'+(showDeletedDrafts?'Deleted drafts appear here for recovery.':'New drafts will be backed up here automatically.')+'</span></div>')
  messageList.querySelectorAll('[data-draft-id]').forEach(btn=>btn.onclick=()=>{const row=draftRows.find(r=>r.draft_id===btn.dataset.draftId);if(row)void (row.status==='discarded'?restoreDeletedDraft(row):openSavedDraft(row))})
  document.getElementById('toggleDeletedDrafts')?.addEventListener('click',()=>{showDeletedDrafts=!showDeletedDrafts;void renderSavedDraftList()})
  document.getElementById('openProviderDrafts')?.addEventListener('click',()=>{
    providerDraftsMode=true
    clearFullSearchCache()
    void loadMessages({reset:true,force:true})
  })
}
function replySubject(subject=''){
  return /^re:/i.test(subject)?subject:`Re: ${subject||'(No subject)'}`
}
function forwardSubject(subject=''){
  return /^fwd:/i.test(subject)?subject:`Fwd: ${subject||'(No subject)'}`
}
function quotedText(message){
  const original=plainEmail(message).trim()
  const date=formatFullDate(message.date)
  const header=`\n\nOn ${date||'an earlier date'}, ${message.from||message.sender||'the sender'} wrote:\n`
  if(!original)return header
  return header+original.split('\n').map(line=>`> ${line}`).join('\n')
}
function cleanAddressList(value=''){
  return String(value).split(',').map(v=>v.trim()).filter(Boolean)
}
function openReplyComposer(message){
  const mailbox=message.mailbox_email||activeAccount?.email||''
  setComposeValues({
    from:mailbox,
    to:message.replyTo||message.from||'',
    subject:replySubject(message.subject),
    body:quotedText(message)
  })
}
function openReplyAllComposer(message){
  const mailbox=message.mailbox_email||activeAccount?.email||''
  const own=mailbox.toLowerCase()
  const sender=message.replyTo||message.from||''
  const ccCandidates=[...cleanAddressList(message.to),...cleanAddressList(message.cc)]
    .filter(v=>v&&v.toLowerCase()!==own&&v.toLowerCase()!==sender.toLowerCase())
  setComposeValues({
    from:mailbox,
    to:sender,
    cc:[...new Set(ccCandidates)].join(', '),
    subject:replySubject(message.subject),
    body:quotedText(message)
  })
}
async function openForwardComposer(message){
  const mailbox=message.mailbox_email||activeAccount?.email||''
  const original=plainEmail(message).trim()
  const forwarded=[
    '',
    '',
    '---------- Forwarded message ---------',
    `From: ${message.from||message.sender||''}`,
    `Date: ${formatFullDate(message.date)}`,
    `Subject: ${message.subject||'(No subject)'}`,
    `To: ${message.to||message.mailbox_email||activeAccount?.email||''}`,
    '',
    original
  ].join('\n')
  let attachments=[]
  try{
    attachments=await Promise.all((message.attachments||[]).map((_,i)=>fetchAttachmentFor(message,i)))
  }catch(error){
    if((message.attachments||[]).length&&!confirm('One or more attachments could not be loaded. Forward without attachments?'))return
  }
  setComposeValues({
    from:mailbox,
    to:'',
    subject:forwardSubject(message.subject),
    body:forwarded,
    attachments
  })
}

async function setMessageState(action,keyOrUid=activeMessageId){
  if(!keyOrUid)return
  await callMailFunction({
    action,
    folder:messageFolder(keyOrUid),
    uid:messageUid(keyOrUid),
    mailbox_email:messageMailbox(keyOrUid)
  })
}
async function toggleMessageFlag(uid){
  const row=findMessage(uid)
  const next=!(row?.flagged===true)
  try{
    await setMessageState(next?'star':'unstar',uid)
    if(row)row.flagged=next
    if(activeMessage&&String(activeMessageId)===String(uid))activeMessage.flagged=next
    renderMessages()
  }catch(error){alert(error.message||'Unable to update star.')}
}
async function toggleActiveStar(){
  if(!activeMessage)return
  const next=!activeMessage.flagged
  try{
    await setMessageState(next?'star':'unstar')
    activeMessage.flagged=next
    const row=findMessage(activeMessageId);if(row)row.flagged=next
    const btn=document.getElementById('starMessageBtn');if(btn){const label=next?'Remove from favorites':'Add to favorites';const span=btn.querySelector('span');if(span)span.textContent=label;btn.setAttribute('aria-label',label);btn.setAttribute('title',label)}
    renderMessages()
  }catch(error){alert(error.message||'Unable to update star.')}
}
async function toggleActiveReadState(){
  if(!activeMessage)return
  const markRead=activeMessage.seen===false
  try{
    await setMessageState(markRead?'mark_read':'mark_unread')
    activeMessage.seen=markRead
    const row=findMessage(activeMessageId);if(row)row.seen=markRead
    const btn=document.getElementById('readMessageBtn');if(btn){const label=markRead?'Mark unread':'Mark read';const span=btn.querySelector('span');if(span)span.textContent=label;btn.setAttribute('aria-label',label);btn.setAttribute('title',label)}
    renderMessages()
  }catch(error){alert(error.message||'Unable to update read status.')}
}
async function archiveActiveMessage(){
  if(!activeMessageId||!activeAccount)return
  const btn=document.getElementById('archiveMessageBtn')
  if(btn){btn.disabled=true;btn.textContent='Archiving…'}
  try{
    await setMessageState('archive')
    closeMobileReader();renderReader();await loadMessages({reset:true,force:true})
  }catch(error){
    alert(error.message||'Unable to archive email.')
    if(btn){btn.disabled=false;btn.textContent='Archive'}
  }
}

async function moveActiveMessage(target){
  if(!activeMessageId||!activeAccount||!target)return
  try{
    await callMailFunction({action:'move',folder:messageFolder(activeMessageId),target,uid:messageUid(activeMessageId),mailbox_email:messageMailbox(activeMessageId)})
    closeMobileReader();renderReader();await loadMessages({reset:true,force:true})
  }catch(error){alert(error.message||'Unable to move email.')}
}
async function runBulkMove(target){
  const ids=[...selectedIds]
  if(!ids.length||!target)return
  setBulkBusy(true)
  try{
    for(const uid of ids){
      await callMailFunction({action:'move',folder:messageFolder(uid),target,uid:messageUid(uid),mailbox_email:messageMailbox(uid)})
      currentMessages=currentMessages.filter(x=>messageKey(x)!==String(uid))
    }
    exitSelectionMode()
    await loadUnreadCount()
  }catch(error){
    alert(error.message||'Unable to move selected emails.')
    renderMessages()
  }finally{setBulkBusy(false)}
}

async function deleteActiveMessage(){
  if(!activeMessageId||!activeAccount)return
  const sourceFolder=messageFolder(activeMessageId)
  const permanent=sourceFolder==='Trash'
  if(!confirm(permanent?'Permanently delete this email? This cannot be undone.':'Move this email to Trash?'))return
  const button=document.getElementById('deleteMessageBtn')
  if(button){button.disabled=true;button.textContent=permanent?'Deleting…':'Moving…'}
  try{
    await callMailFunction({action:'delete',folder:sourceFolder,uid:messageUid(activeMessageId),mailbox_email:messageMailbox(activeMessageId)})
    closeMobileReader()
    renderReader()
    await loadMessages({reset:true,force:true})
  }catch(error){
    alert(error.message||'Unable to delete email.')
    if(button){button.disabled=false;button.textContent=permanent?'Delete forever':'Delete'}
  }
}

function esc(v=''){return String(v).replace(/[&<>'"]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;',"'":'&#039;','"':'&quot;'}[c]))}
function formatDate(v){if(!v)return'';const d=new Date(v);return Number.isNaN(d.getTime())?v:d.toDateString()===new Date().toDateString()?d.toLocaleTimeString([],{hour:'numeric',minute:'2-digit'}):d.toLocaleDateString([],{month:'short',day:'numeric',...(d.getFullYear()!==new Date().getFullYear()?{year:'numeric'}:{})})}
function formatFullDate(v){if(!v)return'';const d=new Date(v);return Number.isNaN(d.getTime())?v:d.toLocaleString()}
searchInput?.addEventListener('input',()=>{
  clearTimeout(searchTimer);activeListRequest++;mailLoading=false
  selectedIds.clear();selectionMode=false
  searchTimer=setTimeout(()=>loadMessages({reset:true}),250)
})

mailFilter?.addEventListener('change',renderMessages)
mailSort?.addEventListener('change',()=>{clearFullSearchCache();loadMessages({reset:true})})

const sortMenuBtn=document.getElementById('sortMenuBtn')
const filterMenuBtn=document.getElementById('filterMenuBtn')
const sortMenu=document.getElementById('sortMenu')
const filterMenu=document.getElementById('filterMenu')
const conversationToggle=document.getElementById('conversationToggle')
function updateConversationToggle(){if(conversationToggle)conversationToggle.textContent='Conversation view: '+(conversationView?'On':'Off')}
updateConversationToggle()
conversationToggle?.addEventListener('click',()=>{conversationView=!conversationView;localStorage.setItem('dfl_conversations_v1:'+session.user.id,String(conversationView));updateConversationToggle();filterMenu.hidden=true;renderMessages()})

function closeToolbarMenus(except=null){
  if(sortMenu&&sortMenu!==except)sortMenu.hidden=true
  if(filterMenu&&filterMenu!==except)filterMenu.hidden=true
}
sortMenuBtn?.addEventListener('click',e=>{
  e.stopPropagation()
  const willOpen=sortMenu?.hidden
  closeToolbarMenus()
  if(sortMenu)sortMenu.hidden=!willOpen
})
filterMenuBtn?.addEventListener('click',e=>{
  e.stopPropagation()
  const willOpen=filterMenu?.hidden
  closeToolbarMenus()
  if(filterMenu)filterMenu.hidden=!willOpen
})
sortMenu?.querySelectorAll('[data-sort-value]').forEach(btn=>btn.addEventListener('click',()=>{
  if(mailSort){
    mailSort.value=btn.dataset.sortValue
    mailSort.dispatchEvent(new Event('change'))
  }
  sortMenu.hidden=true
}))
filterMenu?.querySelectorAll('[data-filter-value]').forEach(btn=>btn.addEventListener('click',()=>{
  if(mailFilter){
    mailFilter.value=btn.dataset.filterValue
    mailFilter.dispatchEvent(new Event('change'))
  }
  filterMenu.hidden=true
}))
document.addEventListener('click',e=>{
  if(!e.target.closest?.('.mail-toolbar-menu'))closeToolbarMenus()
})

loadMoreBtn?.addEventListener('click',()=>loadMessages({reset:false}))
document.getElementById('bulkCloseBtn')?.addEventListener('click',exitSelectionMode)
function toggleSelectAllVisible(){
  const ids=visibleMessageIds()
  const allSelected=ids.length&&ids.every(id=>selectedIds.has(id))
  if(allSelected)ids.forEach(id=>selectedIds.delete(id))
  else ids.forEach(id=>selectedIds.add(id))
  selectionMode=selectedIds.size>0
  renderMessages()
}
document.getElementById('bulkSelectAllBtn')?.addEventListener('click',toggleSelectAllVisible)
headerSelectAllBtn?.addEventListener('click',toggleSelectAllVisible)
document.getElementById('bulkReadBtn')?.addEventListener('click',()=>runBulkAction('mark_read'))
document.getElementById('bulkUnreadBtn')?.addEventListener('click',()=>runBulkAction('mark_unread'))
document.getElementById('bulkStarBtn')?.addEventListener('click',()=>runBulkAction('star'))
document.getElementById('bulkUnstarBtn')?.addEventListener('click',()=>runBulkAction('unstar'))
document.getElementById('bulkArchiveBtn')?.addEventListener('click',()=>runBulkAction('archive'))
document.getElementById('bulkSpamBtn')?.addEventListener('click',()=>runBulkMove('Junk'))
document.getElementById('bulkMoveSelect')?.addEventListener('change',e=>{if(e.target.value){runBulkMove(e.target.value);e.target.value=''}})
document.getElementById('bulkDeleteBtn')?.addEventListener('click',()=>runBulkAction('delete'))
async function refreshMailboxKeepingSelection(){
  await loadMessages({reset:true,force:true})
}

document.querySelectorAll('.folder').forEach(btn=>btn.addEventListener('click',async()=>{
  activeFolder=btn.dataset.folder||'Inbox'
  providerDraftsMode=false
  showDeletedDrafts=false
  allInboxesMode=activeFolder==='Inbox'||activeFolder==='Sent'
  clearFullSearchCache()
  activeMessageId=null
  activeMessage=null
  clearOpenMessage()
  selectedIds.clear();selectionMode=false
  document.querySelectorAll('.folder').forEach(x=>x.classList.toggle('active',x===btn))
  renderAccounts()
  if(mailFilter)mailFilter.value='all'
  mailboxHeading.textContent=folderHeading()
  updateMailboxAddress()

  renderReader()
  closeMobileMenu()
  await loadMessages({reset:true})
}))
window.addEventListener('popstate',async()=>{
  const saved=getSavedOpenMessage()
  const folder=saved?.viewFolder||saved?.folder||'Inbox'
  const mailbox=saved?.viewMailbox||saved?.mailbox||''
  const match=accounts.find(a=>a.email.toLowerCase()===String(mailbox).toLowerCase())
  if(match)activeAccount=match
  activeFolder=folder
  allInboxesMode=saved?.viewCombined==='1'?true:saved?.viewCombined==='0'?false:activeFolder==='Sent'||(!saved?.mailbox&&activeFolder==='Inbox')
  document.querySelectorAll('.folder').forEach(btn=>btn.classList.toggle('active',(btn.dataset.folder||'Inbox')===activeFolder))
  renderAccounts()
  renderComposeAccounts()
  mailboxHeading.textContent=folderHeading()
  updateMailboxAddress()
  clearFullSearchCache()
  if(!saved?.uid){
    activeMessageId=null
    activeMessage=null
    renderReader()
    if(viewLoadedKey!==listViewKey())await loadMessages({reset:true})
    requestAnimationFrame(()=>{const pos=listScrollByView.get(listViewKey())||0;if(isMobileMenuMode())window.scrollTo(0,pos);else messageList.scrollTop=pos})
    return
  }
  await loadMessages({reset:true})
  await loadMessage(saved.uid,{sourceFolderOverride:saved.folder,mailboxOverride:saved.mailbox})
})
document.getElementById('refreshBtn')?.addEventListener('click',refreshMailboxKeepingSelection)
document.getElementById('composeBtn')?.addEventListener('click',openNewComposer)
document.getElementById('mobileComposeBtn')?.addEventListener('click',openNewComposer)

// Explicit composer actions use the same immutable recovery store as autosave.
// Lock input while a state change is being saved; never clear unsaved content.
async function finishComposerDraft(discard=false){
  const status=document.getElementById('composeStatus')
  if(sendPreparing||attachmentReads||composeModal?.classList.contains('hidden'))return
  if(discard&&!confirm('Delete this draft? You can restore it from Deleted drafts.'))return
  const notify=(message)=>{if(status)status.textContent=message}
  const controls=[...(document.getElementById('composeForm')?.querySelectorAll('input,textarea,select,button')||[])].filter(el=>!el.disabled)
  sendPreparing=true
  controls.forEach(el=>el.disabled=true)
  try{
    clearTimeout(draftSaveTimer)
    notify(discard?'Deleting draft…':'Saving draft…')
    const created=saveDraftNow()
    if(!created){hideComposeAfterBackup();updateSendToast(discard?'Empty message discarded':'No content to save',false,4000);return}
    // Preserve text AND attachments before transitioning to a deleted state.
    const localOK=await created.local
    const sync=draftBackup.sync(created.row)
    if(!localOK&&!await sync){notify('Backup not confirmed. Keep this message open and reconnect.');return}
    if(discard){
      // A pagehide/blur during this operation must not recreate the draft.
      restoringDraft=true
      const oldStatus=created.row.status
      const deleted=draftBackup.mark(created.row,'discarded',{discarded_from_status:oldStatus})
      const deletedLocal=await deleted.local
      const server=draftBackup.sync(deleted.row)
      const deletedOK=deletedLocal||await server
      if(!deletedOK){
        const restored=draftBackup.mark(deleted.row,oldStatus,{discarded_from_status:null})
        composeDraftRecord=restored.row
        await restored.local
        void draftBackup.sync(restored.row)
        notify('Delete not confirmed. Your message remains open.');return
      }
      hideComposeAfterBackup()
      updateSendToast(draftBackup.isSynced(deleted.row)?'Draft deleted · recovery copy kept':'Draft deleted on device · server sync pending',false,6500)
    }else{
      hideComposeAfterBackup()
      updateSendToast(draftBackup.isSynced(created.row)?'Saved to Drafts.':'Saved to Drafts on device · server sync pending',false,6500)
    }
    if(activeFolder==='Drafts'&&!providerDraftsMode)void renderSavedDraftList()
  }catch(error){notify('Could not finish: '+(error?.message||'Please try again.'))}
  finally{restoringDraft=false;sendPreparing=false;controls.forEach(el=>el.disabled=false)}
}
async function restoreDeletedDraft(row){
  if(row.status!=='discarded'||sendPreparing||attachmentReads||!confirm('Restore this draft? Nothing will be sent.'))return
  if(!composeModal?.classList.contains('hidden')&&!await closeComposeSafely())return
  // Keep any unresolved send receipt; restoration must never enable an
  // unchecked duplicate send. A sent backup is still only a sent backup.
  const old=row.payload.discarded_from_status
  const restored=draftBackup.mark(row,old==='sent'?'sent':(['queued','sending','delivery_unknown'].includes(old)?'delivery_unknown':'draft'),{discarded_from_status:null})
  const local=await restored.local
  const sync=draftBackup.sync(restored.row)
  if(!local&&!await sync){updateSendToast('Restore not confirmed · reconnect and try again',false,6500);return}
  showDeletedDrafts=false
  if(activeFolder==='Drafts'&&!providerDraftsMode)void renderSavedDraftList()
  await openSavedDraft(restored.row)
  updateSendToast('Draft restored.',false,5000)
}
document.getElementById('composeSaveDraftBtn')?.addEventListener('click',()=>void finishComposerDraft(false))
document.getElementById('composeDeleteDraftBtn')?.addEventListener('click',()=>void finishComposerDraft(true))

async function closeComposeSafely(){
  if(sendPreparing||attachmentReads){alert('Please wait for the message or attachments to finish saving.');return false}
  const created=saveDraftNow()
  if(created){
    clearTimeout(draftSaveTimer)
    const ok=await created.local
    void draftBackup.sync(created.row)
    if(!ok){alert('The device draft backup could not be confirmed. Keep the composer open while it syncs to the server.');return false}
  }
  composeModal?.classList.add('hidden')
  if(activeFolder==='Drafts'&&!providerDraftsMode)void renderSavedDraftList()
  return true
}
document.getElementById('closeCompose')?.addEventListener('click',closeComposeSafely)

document.getElementById('showCcBtn')?.addEventListener('click',()=>{document.getElementById('ccRow')?.classList.toggle('hidden');if(!document.getElementById('ccRow')?.classList.contains('hidden'))composeCc?.focus()})
document.getElementById('showBccBtn')?.addEventListener('click',()=>{document.getElementById('bccRow')?.classList.toggle('hidden');if(!document.getElementById('bccRow')?.classList.contains('hidden'))composeBcc?.focus()})
document.getElementById('addAttachmentBtn')?.addEventListener('click',()=>composeAttachmentInput?.click())
composeAttachmentInput?.addEventListener('change',async()=>{await addComposeFiles(composeAttachmentInput.files);composeAttachmentInput.value=''})
document.getElementById('closeAttachmentPreview')?.addEventListener('click',()=>attachmentPreviewModal?.classList.add('hidden'))
attachmentPreviewModal?.addEventListener('click',e=>{if(e.target===attachmentPreviewModal)attachmentPreviewModal.classList.add('hidden')})

;[composeTo,composeCc,composeBcc,composeSubject,composeBody].forEach(el=>el?.addEventListener('input',scheduleDraftSave))
composeFrom?.addEventListener('change',scheduleDraftSave)
 
document.getElementById('composeForm')?.addEventListener('submit',async e=>{
  e.preventDefault()
  const status=document.getElementById('composeStatus')
  status.textContent='Queuing…'
  try{
    const from=composeFrom?.value||activeAccount?.email||''
    if(!confirm(`Send this email from ${from}?`)){
      status.textContent='Send cancelled.'
      return
    }
    await queueUndoSend()
    status.textContent=''
  }catch(err){
    status.textContent=err.message||'Unable to send.'
  }
})

document.getElementById('undoSendBtn')?.addEventListener('click',undoPendingSend)

document.querySelector('.signout')?.addEventListener('click',async e=>{
  e.preventDefault()
  if(sendInProgress||sendPreparing||attachmentReads){alert('Please wait for sending or attachment backup to finish.');return}
  if(pendingUndoPayload){alert('Please undo the queued send or wait until sending finishes before signing out.');return}
  const created=saveDraftNow()
  if(created){if(!await created.local){alert('Draft is not safely stored on this device. Keep the composer open.');return}await draftBackup.sync(created.row)}
  void draftBackup.flush()
  await supabase.auth.signOut();location.replace('index.html')
})


function normalizeAddressToken(value=''){
  const match=String(value).match(/<([^<>\s]+@[^<>\s]+)>/)
  return (match?.[1]||String(value)).trim().toLowerCase()
}
function knownRecipients(){
  const set=new Set()
  accounts.forEach(a=>set.add(a.email))
  currentMessages.forEach(m=>[m.from,m.sender,m.to,m.cc].forEach(v=>cleanAddressList(v||'').forEach(x=>{const n=normalizeAddressToken(x);if(n.includes('@'))set.add(n)})))
  try{JSON.parse(localStorage.getItem('dfl_email_recent_recipients')||'[]').forEach(v=>set.add(v))}catch{}
  set.delete((activeAccount?.email||'').toLowerCase())
  return [...set].filter(Boolean)
}
function rememberRecipients(value=''){
  const incoming=cleanAddressList(value).map(normalizeAddressToken).filter(v=>v.includes('@'))
  let saved=[]
  try{saved=JSON.parse(localStorage.getItem('dfl_email_recent_recipients')||'[]')}catch{}
  localStorage.setItem('dfl_email_recent_recipients',JSON.stringify([...new Set([...incoming,...saved])].slice(0,50)))
}
function wireRecipientAutocomplete(input,suggestions){
  if(!input||!suggestions)return
  const update=()=>{
    const pieces=input.value.split(',')
    const query=pieces.pop().trim().toLowerCase()
    if(!query){suggestions.hidden=true;suggestions.innerHTML='';return}
    const matches=knownRecipients().filter(v=>v.toLowerCase().includes(query)).slice(0,8)
    if(!matches.length){suggestions.hidden=true;suggestions.innerHTML='';return}
    suggestions.innerHTML=matches.map(v=>`<button type="button" data-email="${esc(v)}">${esc(v)}</button>`).join('')
    suggestions.hidden=false
    suggestions.querySelectorAll('[data-email]').forEach(btn=>btn.addEventListener('click',()=>{
      const prefix=pieces.map(v=>v.trim()).filter(Boolean)
      input.value=[...prefix,btn.dataset.email].join(', ')+(prefix.length||btn.dataset.email?', ':'')
      suggestions.hidden=true
      input.focus()
      scheduleDraftSave()
    }))
  }
  input.addEventListener('input',update)
  input.addEventListener('focus',update)
  input.addEventListener('blur',()=>setTimeout(()=>{suggestions.hidden=true},160))
}
wireRecipientAutocomplete(composeTo,document.getElementById('toSuggestions'))
wireRecipientAutocomplete(composeCc,document.getElementById('ccSuggestions'))
wireRecipientAutocomplete(composeBcc,document.getElementById('bccSuggestions'))

window.addEventListener('beforeunload',e=>{
  if(composeModal&&!composeModal.classList.contains('hidden')&&draftHasContent()){
    finishDraftBackup()
    if(!composeLocalSaved){e.preventDefault();e.returnValue=''}
  }
})
window.addEventListener('pagehide',finishDraftBackup)
window.addEventListener('blur',finishDraftBackup)
document.addEventListener('visibilitychange',()=>{
  if(document.hidden)finishDraftBackup()
  else void draftBackup.flush()
})

function isMobileMenuMode(){return window.matchMedia('(max-width:650px), (max-width:950px) and (pointer:coarse) and (max-height:600px)').matches}
function openMobileMenu(){
  if(!isMobileMenuMode()||!mailSidebar)return
  mailSidebar.classList.add('mobile-open')
  mobileMenuOverlay?.removeAttribute('hidden')
  requestAnimationFrame(()=>mobileMenuOverlay?.classList.add('show'))
  mobileMenuBtn?.setAttribute('aria-expanded','true')
  document.body.classList.add('mobile-menu-open')
}
function closeMobileMenu(){
  mailSidebar?.classList.remove('mobile-open')
  mobileMenuOverlay?.classList.remove('show')
  mobileMenuBtn?.setAttribute('aria-expanded','false')
  document.body.classList.remove('mobile-menu-open')
  if(mobileMenuOverlay){
    window.setTimeout(()=>{if(!mailSidebar?.classList.contains('mobile-open'))mobileMenuOverlay.setAttribute('hidden','')},180)
  }
}
mobileMenuBtn?.addEventListener('click',()=>mailSidebar?.classList.contains('mobile-open')?closeMobileMenu():openMobileMenu())
mobileMenuClose?.addEventListener('click',closeMobileMenu)
mobileMenuOverlay?.addEventListener('click',closeMobileMenu)
document.querySelectorAll('.utility-link').forEach(link=>link.addEventListener('click',closeMobileMenu))
window.addEventListener('resize',()=>{
  if(!isMobileMenuMode())closeMobileMenu()
  readerPanel?.classList.toggle('mobile-open',!!activeMessageId&&(window.matchMedia('(max-width:900px)').matches||isMobileMenuMode()))
})

let touchStartX=0,touchStartY=0,touchLastX=0,touchLastY=0,trackingHorizontalSwipe=false
const SWIPE_START_ZONE=Math.min(window.innerWidth*0.7,320)

document.addEventListener('touchstart',e=>{
  if(!isMobileMenuMode()||e.touches.length!==1)return

  const touch=e.touches[0]
  touchStartX=touch.clientX
  touchStartY=touch.clientY
  touchLastX=touchStartX
  touchLastY=touchStartY

  const readerOpen=readerPanel?.classList.contains('mobile-open')
  const sidebarOpen=mailSidebar?.classList.contains('mobile-open')
  const startedInLeftZone=touchStartX<=SWIPE_START_ZONE

  const insideMessageRow=!!e.target.closest?.('.message-swipe-shell')
  trackingHorizontalSwipe=!insideMessageRow&&!e.target.closest?.('#composeModal,.email-fullscreen-backdrop,.move-folder-dialog')&&(sidebarOpen||(readerOpen?touchStartX<24:startedInLeftZone))
},{passive:true})

document.addEventListener('touchmove',e=>{
  if(!trackingHorizontalSwipe||e.touches.length!==1)return
  const touch=e.touches[0]
  touchLastX=touch.clientX
  touchLastY=touch.clientY
},{passive:true})

document.addEventListener('touchend',e=>{
  if(!trackingHorizontalSwipe)return

  const endTouch=e.changedTouches?.[0]
  const endX=endTouch?.clientX??touchLastX
  const endY=endTouch?.clientY??touchLastY
  const dx=endX-touchStartX
  const dy=endY-touchStartY

  const horizontalEnough=Math.abs(dx)>=60&&Math.abs(dx)>Math.abs(dy)*1.15

  if(horizontalEnough){
    const readerOpen=readerPanel?.classList.contains('mobile-open')
    const sidebarOpen=mailSidebar?.classList.contains('mobile-open')

    if(dx>0){
      if(readerOpen){
        closeMobileReader()
      }else if(!sidebarOpen){
        openMobileMenu()
      }
    }else if(dx<0&&sidebarOpen){
      closeMobileMenu()
    }
  }

  trackingHorizontalSwipe=false
},{passive:true})

let pullStartY=0,pullLastY=0,pullTracking=false,pullTriggered=false

document.addEventListener('touchstart',e=>{
  if(!isMobileMenuMode()||e.touches.length!==1)return
  if(window.scrollY>2)return
  if(e.target.closest?.('.reader-panel,.sidebar,.compose-modal,.message-swipe-shell'))return
  pullStartY=e.touches[0].clientY
  pullLastY=pullStartY
  pullTracking=true
  pullTriggered=false
},{passive:true})

document.addEventListener('touchmove',e=>{
  if(!pullTracking||e.touches.length!==1)return
  pullLastY=e.touches[0].clientY
  const dy=pullLastY-pullStartY
  if(pullRefreshIndicator){
    if(dy>18){
      pullRefreshIndicator.hidden=false
      pullRefreshIndicator.textContent=dy>72?'Release to refresh':'Pull to refresh'
    }else{
      pullRefreshIndicator.hidden=true
    }
  }
  if(dy>72)pullTriggered=true
},{passive:true})

document.addEventListener('touchend',async()=>{
  if(!pullTracking)return
  pullTracking=false
  if(pullRefreshIndicator)pullRefreshIndicator.hidden=true
  if(pullTriggered){
    pullTriggered=false
    await refreshMailboxKeepingSelection()
  }
},{passive:true})

window.addEventListener('online',async()=>{updateNetworkBanner();void draftBackup.flush();void discoverProviderDrafts();void syncProviderSent();await loadMessages({reset:true});startBackgroundMailChecks()})
window.addEventListener('offline',updateNetworkBanner)
document.addEventListener('visibilitychange',()=>{if(!document.hidden&&navigator.onLine)checkForNewMail()})
updateNetworkBanner()
await draftBackup.init()
void draftBackup.flush()
draftSyncTimer=setInterval(()=>{if(navigator.onLine){void draftBackup.flush();void flushProviderDrafts()}},5000)
renderReader();await loadAccounts()
void discoverProviderDrafts()
void syncProviderSent()
setInterval(()=>{if(navigator.onLine)void syncProviderSent()},45000)



const updateViewport=()=>{const vv=window.visualViewport;document.documentElement.style.setProperty('--phone-height',Math.round(vv?.height||window.innerHeight)+'px');document.documentElement.style.setProperty('--phone-top',Math.round(vv?.offsetTop||0)+'px')}
window.visualViewport?.addEventListener('resize',updateViewport)
window.visualViewport?.addEventListener('scroll',updateViewport)
window.addEventListener('resize',updateViewport);updateViewport()
