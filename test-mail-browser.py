from playwright.sync_api import sync_playwright
from datetime import datetime, timedelta
import json
from pathlib import Path
from urllib.parse import urlparse
import mimetypes
import os
import tempfile
MOCK_JS="""
const user={id:'uid-test',email:'don@dflandscape.com',user_metadata:{}}
const db=new Map()
export function createClient(){
 return {auth:{getSession:async()=>({data:{session:{user,access_token:'mock'}}}),signOut:async()=>({}),getUser:async()=>({data:{user}})},from(table){
   let vals;const q={select:()=>q,eq:()=>q,order:()=>q,gt:()=>q,lte:()=>q,limit:()=>q,in:()=>q,range:()=>q,maybeSingle:()=>q,single:()=>q,delete:()=>q,upsert:(v)=>{vals=v;if(table.includes('draft_versions')){for(const row of Array.isArray(v)?v:[v])db.set(row.draft_id,row)}return q},insert:()=>q,update:()=>q,abortSignal:()=>q,then:(resolve)=>{let data=table==='dflandscape_mail_access'?[{active:true,role:'admin'}]:table==='dflandscape_mailboxes'?[{email:'don@dflandscape.com'},{email:'office@dflandscape.com'}]:table==='dflandscape_email_drafts'?[...db.values()]:[];return Promise.resolve({data,error:null}).then(resolve)}}
   return q
 }}
}
"""
calls=[]
def route_ext(route):
 u=route.request.url
 if 'esm.sh/@supabase' in u:
  return route.fulfill(status=200,content_type='application/javascript',body=MOCK_JS,headers={'Access-Control-Allow-Origin':'*'})
 if 'unpkg.com/lucide' in u:
  return route.fulfill(status=200,content_type='application/javascript',body="window.lucide={createIcons(){document.querySelectorAll('i[data-lucide]').forEach(i=>{let s=document.createElementNS('http://www.w3.org/2000/svg','svg');s.setAttribute('viewBox','0 0 24 24');s.innerHTML='<path d=\"M4 12h16\"/>';i.replaceWith(s)})}}")
 if '/functions/v1/dflandscape-mail' in u:
  if route.request.method=='OPTIONS': return route.fulfill(status=200,headers={'Access-Control-Allow-Origin':'*','Access-Control-Allow-Headers':'*','Access-Control-Allow-Methods':'POST, OPTIONS'})
  b=route.request.post_data_json; a=b.get('action'); calls.append(b)
  if a=='list':
   page=b.get('page',0); box=b.get('mailbox_email'); folder=b.get('folder')
   rows=[{'uid':str(i),'from':f'Sender {i} <sender{i}@example.com>','sender':f'Sender {i}','to':box,'subject':'Test' if i in (0,1) else f'Email {i}', 'date':(datetime(2026,12,16,14)-timedelta(hours=i)).isoformat(),'sourceFolder':folder,'seen':True,'snippet':f'Body preview {i}', 'messageId':f'<{i}@example.com>'} for i in range(page*20,min(25,page*20+20))]
   if b.get('sort')=='oldest': rows.reverse()
   if b.get('query'): rows=rows[:2]
   data={'messages':rows,'hasMore':page==0 and not b.get('query')}
  elif a=='get': data={'uid':b['uid'],'from':'sender@example.com','sender':'Example sender','to':b['mailbox_email'],'cc':'other@example.com','subject':'Test','date':'2026-12-16T14:00:00','body':'Hello\n\nPlain text!','html':'<style>body {display:none}</style><div style="position:fixed;color:green" onclick="alert(1)">Hello <b>HTML</b></div><table width="900"><tr><td>Wide table</td></tr></table><img src="https://tracking.invalid/x" alt="Remote image"><script>parent.document.body.innerHTML="BAD"</script>','attachments':[],'seen':True}
  elif a=='counts' or a=='all_counts': data={'Inbox':0}
  elif a=='sync_draft': data={'status':'synced','versionId':'mock'}
  elif a=='send': data={'ok':True,'status':'accepted','attemptId':b.get('attempt_id'),'sentSaved':True}
  else: data={}
  return route.fulfill(status=200,content_type='application/json',body=json.dumps({'data':data}),headers={'Access-Control-Allow-Origin':'*'})
 return route.abort()
with sync_playwright() as p:
 browser=p.chromium.launch(executable_path=os.environ.get('CHROMIUM_PATH'),headless=True,args=['--no-sandbox'])
 for size in ('phone','small','landscape','desktop'):
  mobile=size!='desktop'
  config=dict(p.devices['iPhone 13']) if mobile else {'viewport':{'width':1440,'height':900}}
  if size=='small': config.update(viewport={'width':320,'height':568},screen={'width':320,'height':568})
  if size=='landscape': config.update(viewport={'width':844,'height':390},screen={'width':844,'height':390})
  context=browser.new_context(**config,service_workers='block')
  context.add_init_script("localStorage.setItem('dfl_email_notifications_never_ask','true')")
  page=context.new_page(); errors=[]
  page.on('pageerror',lambda e:errors.append(str(e)))
  page.on('dialog',lambda d:d.accept())
  page.route('https://**/*',route_ext)
  def local(r):
   path=Path(__file__).resolve().parent / urlparse(r.request.url).path.lstrip('/')
   if path.is_file(): r.fulfill(status=200,content_type=mimetypes.guess_type(path)[0] or 'text/plain',body=path.read_bytes())
   else:r.fulfill(status=404,body='not found')
  page.route('http://127.0.0.1:8765/**',local)
  page.goto('http://127.0.0.1:8765/mail.html')
  page.wait_for_selector('.message-row[data-id]',timeout=15000)
  assert page.locator('.message-row[data-id]').count()==40
  assert page.evaluate('document.documentElement.scrollWidth <= innerWidth'),size+' horizontal overflow'
  print(size,'40 initial rows, no horizontal overflow',flush=True)
  page.locator('#loadMoreBtn').click();page.wait_for_function("document.querySelectorAll('.message-row[data-id]').length===50")
  assert any(c.get('page')==1 for c in calls),'no page 1 called'
  row=page.locator('.message-row[data-id]').first;row.click()
  page.wait_for_selector('.safe-email-frame')
  frame=page.frame_locator('.safe-email-frame')
  frame.locator('body').get_by_text('Hello HTML').wait_for()
  assert not frame.locator('script').count()
  assert not frame.locator('[onclick]').count()
  assert not frame.locator('img[src]').count()
  assert page.get_by_role('button',name='Show images').is_visible()
  if mobile:
   page.screenshot(path=str(Path(tempfile.gettempdir()) / ('dfl-reader-'+size+'.png')))
   page.locator('#readerMoreBtn').click()
   assert page.locator('#deleteMessageBtn').is_visible()
   assert page.locator('#readMessageBtn').inner_text()=='Mark unread'
   page.screenshot(path=str(Path(tempfile.gettempdir()) / ('dfl-more-'+size+'.png')))
   page.locator('#readerMoreClose').click()
  else:
   assert page.locator('#readerMoreBtn').is_visible()
   assert page.locator('#deleteMessageBtn').is_hidden()
   page.locator('#readerMoreBtn').click()
   assert page.locator('#deleteMessageBtn').is_visible()
   page.locator('#readerMoreBtn').click()
   page.screenshot(path='/tmp/dfl-reader-desktop.png')
  # An HTML-only estimate may contain thousands of whitespace lines; never paste
  # original received content into Reply or Reply all.
  page.locator('#replyAllMessageBtn').click()
  page.wait_for_selector('#composeModal:not(.hidden)')
  assert page.locator('#composeBody').input_value()==''
  assert page.locator('#composeTo').input_value()=='sender@example.com'
  assert page.locator('#composeCc').input_value()=='other@example.com'
  assert page.locator('#composeSubject').input_value()=='Re: Test'
  page.locator('#composeDeleteDraftBtn').click()
  page.wait_for_selector('#composeModal',state='hidden')
  page.locator('#forwardMessageBtn').click()
  page.wait_for_selector('#composeModal:not(.hidden)')
  assert 'Forwarded message' in page.locator('#composeBody').input_value()
  assert 'Plain text!' in page.locator('#composeBody').input_value()
  page.locator('#composeDeleteDraftBtn').click()
  page.wait_for_selector('#composeModal',state='hidden')
  page.locator('#replyMessageBtn').click()
  page.wait_for_selector('#composeModal:not(.hidden)')
  assert page.locator('#composeBody').is_visible()
  assert page.locator('#composeBody').input_value()==''
  assert page.locator('#composeSubject').input_value()=='Re: Test'
  assert page.locator('#composeTo').input_value()=='sender@example.com'
  page.locator('#composeBody').fill('Undo test')
  page.locator('#composeForm button[type=submit]').click()
  page.wait_for_selector('#undoSendBtn:visible',timeout=10000)
  page.locator('#undoSendBtn').click()
  page.wait_for_selector('#composeModal:not(.hidden)',timeout=12000)
  assert page.locator('#composeBody').input_value()=='Undo test'
  assert not any(c.get('action')=='send' for c in calls),'actual send attempted'
  if mobile:page.screenshot(path=str(Path(tempfile.gettempdir()) / ('dfl-compose-'+size+'.png')))
  page.locator('#composeSaveDraftBtn').click()
  page.wait_for_selector('#composeModal',state='hidden')
  assert not errors,errors
  print('PASS', size,'pagination, sanitization, blank Reply and Reply all, Forward, Undo Send, Save draft',flush=True)
  context.close()
 browser.close()
