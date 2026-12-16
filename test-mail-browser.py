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
  if mobile:
   # Assert actual button geometry AND text bounds so a fixed-width label
   # overflowing its button (the reported issue) cannot pass unnoticed.
   # Service workers are blocked by the test harness. Exercise the two
   # notification labels without attempting push registration.
   page.evaluate("document.querySelector('#notificationTopbarLabel').textContent='Notifications on';document.querySelector('#notificationTopbarBtn').classList.add('enabled')")
   layout=page.evaluate("""() => {
     const bounds = el => {let r=el.getBoundingClientRect();return {x:r.x,y:r.y,w:r.width,h:r.height,right:r.right,bottom:r.bottom}}
     const inside = (parent,el) => {
       let box=parent.getBoundingClientRect(),range=document.createRange();range.selectNodeContents(el)
       return [...range.getClientRects()].every(r=>r.left>=box.left-0.5&&r.right<=box.right+0.5&&r.top>=box.top-0.5&&r.bottom<=box.bottom+0.5)
     }
     let buttons=['headerSelectAllBtn','sortMenuBtn','filterMenuBtn','refreshBtn'].map(id=>document.getElementById(id))
     let header=[document.getElementById('mobileMenuBtn'),document.getElementById('notificationTopbarBtn'),document.querySelector('.signout')]
     return {buttons:buttons.map(bounds),labelFit:buttons.every(b=>inside(b,b.querySelector('.phone-label'))),header:header.map(bounds),headerFit:header.every(b=>inside(b,b.querySelector('.phone-label,#notificationTopbarLabel')||b)),search:bounds(document.getElementById('searchInput')),notification:document.querySelector('#notificationTopbarLabel').textContent}
   }""")
   buttons=layout['buttons']; header=layout['header']
   assert max(b['w'] for b in buttons)-min(b['w'] for b in buttons)<1,layout
   assert all(abs(b['h']-52)<1 and abs(b['y']-buttons[0]['y'])<1 for b in buttons),layout
   assert abs(buttons[-1]['right']-layout['search']['right'])<1,layout
   assert layout['labelFit'] and layout['headerFit'],layout
   assert all(abs(b['h']-48)<1 and abs(b['y']-header[0]['y'])<1 for b in header),layout
   assert all(b['x']>=0 and b['right']<=page.viewport_size['width']+1 for b in header),layout
   assert layout['notification']=='Notifications on',layout
   page.screenshot(path='/tmp/dfl-inbox-'+size+'.png')
   # Also verify the longer disabled notification text stays inside the button.
   page.evaluate("document.querySelector('#notificationTopbarLabel').textContent='Enable notifications';document.querySelector('#notificationTopbarBtn').classList.remove('enabled')")
   assert page.locator('#notificationTopbarLabel').inner_text()=='Enable notifications'
   assert page.evaluate("""() => {let b=document.querySelector('#notificationTopbarBtn').getBoundingClientRect(),r=document.createRange();r.selectNodeContents(document.querySelector('#notificationTopbarLabel'));return [...r.getClientRects()].every(t=>t.left>=b.left&&t.right<=b.right&&t.top>=b.top&&t.bottom<=b.bottom)}""")
   for btn,menu in (('sortMenuBtn','sortMenu'),('filterMenuBtn','filterMenu')):
    page.locator('#'+btn).click()
    assert page.locator('#'+menu).is_visible()
    pos=page.locator('#'+menu).bounding_box()
    assert pos['x']>=0 and pos['x']+pos['width']<=page.viewport_size['width']+1,(size,menu,pos)
    page.locator('#'+btn).click()
   page.locator('#headerSelectAllBtn').click()
   assert page.locator('#bulkToolbar').is_visible()
   assert page.locator('#headerSelectAllBtn .phone-label').inner_text()=='Clear'
   page.locator('#headerSelectAllBtn').click()
   assert page.locator('#bulkToolbar').is_hidden()
   before=len([c for c in calls if c.get('action')=='list'])
   page.locator('#refreshBtn').click()
   page.wait_for_function("document.querySelectorAll('.message-row[data-id]').length===40")
   assert len([c for c in calls if c.get('action')=='list'])>before
   print('PASS',size,'equal toolbar buttons, header labels, working Select/Sort/Filter/Refresh',flush=True)
  else:
   assert page.locator('#refreshBtn').bounding_box()['width']==38
   assert page.locator('#refreshBtn .phone-label').is_hidden()
   assert page.locator('#notificationTopbarLabel').is_visible()
   print('PASS desktop toolbar unchanged',flush=True)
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
