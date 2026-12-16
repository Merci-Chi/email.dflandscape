"""Real-browser regression for complex received HTML, no live users or mail."""
from pathlib import Path
from urllib.parse import urlparse
import os
from playwright.sync_api import sync_playwright

ROOT=Path(__file__).resolve().parent
ESTIMATE='''<!doctype html><html><head>
<style>
@import url("https://tracking.invalid/sheet.css");
body{margin:0!important;background:#f4f4f4}
.wrapper{width:100%}
.estimate{width:600px!important;min-width:600px!important;background:#fff;border:1px solid #ddd}
.header-cell{width:50%;min-width:220px;font-size:16px;font-weight:700}
.total{font-size:36px;color:#24283b;font-weight:700;white-space:nowrap}
.review-link{display:inline-block;background:#1677d3;color:white;padding:12px 24px;white-space:nowrap;text-decoration:none}
.hidden-preheader{display:none}
.dangerous{background-image:url("https://tracking.invalid/pixel")}
</style></head><body style="margin:0">
<div class="hidden-preheader">New estimate preview</div>
<table class="wrapper" cellspacing="0" cellpadding="0" width="100%" bgcolor="#f4f4f4"><tr><td align="center">
<table class="estimate" cellpadding="18" cellspacing="0"><tr><td class="header-cell">Example Landscape Company</td><td class="header-cell" align="right">Estimate EST001</td></tr>
<tr><td colspan="2" align="center">
<table width="100%" cellpadding="16" cellspacing="0"><tr><td align="center">
<img src="https://tracking.invalid/logo.png" alt="Company logo" width="90" height="90"><p>Example Landscape Company</p>
<table width="100%" bgcolor="#f4f4f4"><tr><td align="center"><div class="total">USD $12,345.67</div><a class="review-link" href="https://example.com/estimate">REVIEW AND SIGN</a><div>Powered by Invoice Simple</div></td></tr></table>
<p id="paragraph" style="text-align:left">We are a service providing company. We do our best to maintain the highest quality of work.</p>
<p><a href="javascript:alert(1)" onclick="alert(1)">Unsafe link</a></p>
<script>parent.document.body.innerHTML='BAD'</script>
<form action="https://tracking.invalid/form"><input name="secret"></form><iframe src="https://tracking.invalid/frame"></iframe>
<div class="dangerous">Thank you for your business!</div>
</td></tr></table>
</td></tr></table>
</td></tr></table></body></html>'''
RESPONSIVE='''<style>.outer{width:100%;max-width:600px}.label{font-size:18px}
@media(max-width:480px){.label{font-size:16px;color:rgb(20,80,40)}}
@media(min-width:481px){.label{color:rgb(100,50,10)}}
</style><table class="outer" cellpadding="12"><tr><td class="label">A responsive email that should not need scaling.</td></tr></table>'''
PLAIN='Line one\n\nLine two with a long URL: https://example.com/'+'a'*140

with sync_playwright() as p:
 browser=p.chromium.launch(executable_path=os.environ.get('CHROMIUM_PATH'),headless=True,args=['--no-sandbox'])
 for device,w,h in [('small',320,568),('iphone',390,844),('landscape',844,390),('desktop',1440,900)]:
  ctx=browser.new_context(viewport={'width':w,'height':h},is_mobile=device!='desktop',has_touch=device!='desktop',device_scale_factor=1)
  page=ctx.new_page();requests=[];errors=[]
  page.on('pageerror',lambda e:errors.append(str(e)))
  def route(r):
   url=urlparse(r.request.url)
   if url.hostname=='127.0.0.1':
    if url.path=='/':return r.fulfill(content_type='text/html',body='<!doctype html><meta name="viewport" content="width=device-width, initial-scale=1"><link rel="stylesheet" href="/mail-reader.css"><style>body{margin:0;padding:14px}#target{width:100%;max-width:850px;margin:auto}</style><div id="target"></div><script type="module">import {mountEmail} from "/email-renderer.js";window.mount=(m)=>mountEmail(document.querySelector("#target"),m)</script>')
    return r.fulfill(content_type='text/javascript' if url.path.endswith('.js') else 'text/css',body=(ROOT/url.path.lstrip('/')).read_bytes())
   requests.append(r.request.url);return r.abort()
  page.route('**/*',route)
  page.goto('http://127.0.0.1:8765/')
  page.wait_for_function('!!window.mount')
  page.evaluate('(html)=>window.mount({html,body:"Plain estimate backup"})',ESTIMATE)
  frame=page.frame_locator('iframe')
  frame.locator('.total').wait_for()
  page.wait_for_function('document.querySelector(".email-frame-viewport").dataset.canvasWidth')
  # Sender styles and nested widths survive; amount and CTA cannot wrap vertically.
  assert frame.locator('.estimate').evaluate('(e)=>e.getBoundingClientRect().width')>=599
  assert frame.locator('.total').evaluate('(e)=>getComputedStyle(e).fontSize')=='36px'
  assert frame.locator('.review-link').evaluate('(e)=>getComputedStyle(e).backgroundColor')=='rgb(22, 119, 211)'
  for sel in ['.total','.review-link','.header-cell']:
   n=frame.locator(sel).first.evaluate('''e=>{const r=document.createRange();r.selectNodeContents(e);return r.getClientRects().length}''')
   assert n<=2,(device,sel,n)
  assert frame.locator('#paragraph').evaluate('(e)=>e.getBoundingClientRect().width')>300
  assert frame.locator('.hidden-preheader').is_hidden()
  assert frame.locator('script,iframe,form,[onclick],img[src]').count()==0
  assert frame.get_by_text('Unsafe link').get_attribute('href') is None
  assert not requests,requests
  assert frame.locator('.dangerous').evaluate('(e)=>getComputedStyle(e).backgroundImage')=='none'
  assert page.evaluate('document.documentElement.scrollWidth<=innerWidth')
  if w<600:
   assert page.locator('.email-frame-viewport').get_attribute('data-mode')=='fit'
   assert page.locator('iframe').evaluate('(e)=>e.getBoundingClientRect().width')<=w
   page.get_by_role('button',name='Original size').click()
   page.wait_for_function('document.querySelector(".email-frame-viewport").dataset.mode==="original"')
   assert page.locator('.email-frame-viewport').evaluate('(e)=>e.scrollWidth>e.clientWidth')
   page.get_by_role('button',name='Fit to screen').click()
   page.wait_for_function('document.querySelector(".email-frame-viewport").dataset.mode==="fit"')
  page.screenshot(path='/tmp/dfl-fixed-estimate-'+device+'.png')
  page.get_by_role('button',name='Show images').click()
  frame.locator('img[src]').wait_for(state='attached')
  assert frame.locator('img').get_attribute('src')=='https://tracking.invalid/logo.png'
  page.get_by_role('button',name='Plain text').click()
  frame.get_by_text('Plain estimate backup').wait_for()
  page.get_by_role('button',name='Formatted email').click()
  frame.locator('.total').wait_for()
  page.evaluate('(html)=>window.mount({html})',RESPONSIVE)
  frame.locator('.label').wait_for()
  page.wait_for_function('document.querySelector(".email-frame-viewport").dataset.mode==="responsive"')
  assert frame.locator('.label').evaluate('(e)=>getComputedStyle(e).color')==('rgb(20, 80, 40)' if w<481 else 'rgb(100, 50, 10)')
  page.evaluate("""()=>window.mount({html:'<div id=\"normal\">Normal sized text</div><table width=\"900\"><tr><td>One column</td></tr></table>'})""")
  frame.locator('#normal').wait_for()
  page.wait_for_function('document.querySelector(".email-frame-viewport").dataset.mode==="responsive"')
  assert frame.locator('#normal').evaluate('(e)=>getComputedStyle(e).fontSize')=='16px'
  assert page.locator('iframe').evaluate('(e)=>e.style.transform')=='none'
  page.evaluate('(body)=>window.mount({body})',PLAIN)
  frame.locator('.dfl-plain-message').wait_for()
  assert frame.locator('.dfl-plain-message').inner_text()==PLAIN
  assert frame.locator('.dfl-plain-message').evaluate('(e)=>e.scrollWidth<=e.clientWidth+1')
  assert not errors,errors
  print('PASS',device,'nested estimate, media rules, original-size/fitting, privacy and plain text',flush=True)
  ctx.close()
 browser.close()
