/* Received content is never inserted into the application document. */
const TAGS = new Set('a abbr b blockquote br caption center code col colgroup dd del div dl dt em font h1 h2 h3 h4 h5 h6 hr i img ins li ol p pre s small span strong sub sup table tbody td th thead tfoot tr u ul wbr'.split(' '))
const DROP = new Set('script style link meta base iframe object embed svg math form input button textarea select video audio canvas template noscript head'.split(' '))
const STYLES = new Set('color background-color font-family font-size font-weight font-style text-align text-decoration line-height letter-spacing white-space vertical-align border border-top border-bottom border-left border-right border-color border-width border-style border-radius border-collapse border-spacing padding padding-top padding-bottom padding-left padding-right margin margin-top margin-bottom margin-left margin-right width max-width height max-height list-style-type'.split(' '))
const IMAGE = /^data:image\/(?:png|jpeg|gif|webp|bmp|avif);base64,[a-z0-9+/=\s]+$/i
const cid = value => String(value||'').replace(/^cid:/i,'').replace(/[<>]/g,'').trim().toLowerCase()
export function plainEmail(message){
  if(String(message?.body||'').trim()) return String(message.body)
  const t=document.createElement('template')
  t.innerHTML=String(message?.html||'')
  t.content.querySelectorAll('script,style,head,template').forEach(n=>n.remove())
  t.content.querySelectorAll('br,p,div,tr,li,blockquote').forEach(n=>n.append(document.createTextNode('\n')))
  return t.content.textContent.trim()
}
function safeLink(src) {
  try { const u=new URL(src); return ['https:','http:','mailto:','tel:'].includes(u.protocol)?u.href:'' } catch { return '' }
}
function safeStyle(raw, target){
  const input=document.createElement('span'); input.setAttribute('style',raw||'')
  for(const name of input.style){
    const value=input.style.getPropertyValue(name)
    if(STYLES.has(name)&&!/url\s*\(|expression\s*\(|@import|var\s*\(|\\/i.test(value)) target.style.setProperty(name,value)
  }
}
function sanitize(message, remote, inline){
  const t=document.createElement('template');t.innerHTML=String(message.html||'')
  const result=document.createElement('div');let blocked=false
  function walk(node,parent){
    if(node.nodeType===3){parent.append(document.createTextNode(node.textContent));return}
    if(node.nodeType!==1)return
    const tag=node.localName.toLowerCase()
    if(DROP.has(tag))return
    if(!TAGS.has(tag)){for(const child of node.childNodes)walk(child,parent);return}
    const el=document.createElement(tag)
    if(tag==='img'){
      const raw=node.getAttribute('src')||''
      const source=/^cid:/i.test(raw)?inline.get(cid(raw)):raw
      if(source&&IMAGE.test(source))el.src=source
      else if(source&&remote&&/^https?:\/\//i.test(source))el.src=source
      else {if(/^https?:\/\//i.test(raw))blocked=true; const placeholder=document.createElement('span');placeholder.className='image-placeholder';placeholder.textContent=node.getAttribute('alt')||'Image';parent.append(placeholder);return}
      el.alt=node.getAttribute('alt')||''
    }
    if(tag==='a'){const href=safeLink(node.getAttribute('href'));if(href){el.href=href;el.target='_blank';el.rel='noopener noreferrer'}}
    for(const attr of ['width','height','colspan','rowspan','cellpadding','cellspacing','align','valign','bgcolor','color','size','face']){
      const val=node.getAttribute(attr);if(val&&val.length<120&&/^[a-z0-9#%.,\s-]+$/i.test(val))el.setAttribute(attr,val)
    }
    safeStyle(node.getAttribute('style'),el)
    for(const child of node.childNodes)walk(child,el)
    parent.append(el)
  }
  for(const child of t.content.childNodes)walk(child,result)
  return {html:result.innerHTML,blocked}
}
export function mountEmail(container,message,{loadInline}={}){
  const inline=new Map();let remote=false, disposed=false
  const frame=document.createElement('iframe')
  frame.className='safe-email-frame';frame.title='Email message'
  // Same-origin access is only for sizing; scripts and forms remain sandboxed.
  frame.setAttribute('sandbox','allow-same-origin allow-popups allow-popups-to-escape-sandbox')
  frame.setAttribute('referrerpolicy','no-referrer')
  const controls=document.createElement('div');controls.className='email-view-controls'
  const photos=document.createElement('button');photos.type='button';photos.textContent='Show images';photos.hidden=true
  const plain=document.createElement('button');plain.type='button';plain.textContent='View plain text';plain.hidden=!message.html
  controls.append(photos,plain);container.replaceChildren(controls,frame)
  let textMode=!String(message.html||'').trim()
  let observer
  const resize=()=>{try{if(!frame.isConnected){observer?.disconnect();return}const doc=frame.contentDocument;if(doc?.body)frame.style.height=Math.max(44,Math.ceil(doc.body.scrollHeight)+4)+'px'}catch{}}
  frame.addEventListener('load',()=>{observer?.disconnect();resize();try{observer=new ResizeObserver(resize);observer.observe(frame.contentDocument.body);frame.contentDocument.querySelectorAll('img').forEach(img=>{img.addEventListener('load',resize);img.addEventListener('error',resize)})}catch{}})
  function render(){
    if(!container.isConnected)return
    let content
    if(textMode){const pre=document.createElement('div');pre.className='plain-email';pre.textContent=plainEmail(message)||'(No message body)';content={html:pre.outerHTML,blocked:false}}
    else {content=sanitize(message,remote,inline);if(!content.html.trim()) {const pre=document.createElement('div');pre.className='plain-email';pre.textContent=plainEmail(message)||'(No message body)';content.html=pre.outerHTML}}
    photos.hidden=!content.blocked||remote;plain.textContent=textMode?'View formatted email':'View plain text'
    frame.srcdoc='<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta http-equiv="Content-Security-Policy" content="default-src \'none\'; style-src \'unsafe-inline\'; img-src data:'+(remote?' https: http:':'')+'; base-uri \'none\'; form-action \'none\'"><style>html{margin:0}body{margin:0;padding:2px 0;color:#263329;background:white;font:16px/1.55 -apple-system,BlinkMacSystemFont,Arial,sans-serif;overflow-wrap:anywhere}*{box-sizing:border-box;max-width:100%}img{height:auto!important;object-fit:contain}table{max-width:100%!important;min-width:0!important;border-collapse:collapse}td,th{min-width:0!important;overflow-wrap:anywhere}pre,.plain-email{white-space:pre-wrap;overflow-wrap:anywhere}p{margin:0 0 .8em}a{color:#24623c}blockquote{margin-left:12px;padding-left:10px;border-left:2px solid #cad7cb}.image-placeholder{display:inline-block;border:1px solid #dce3dd;padding:4px 8px;color:#677767;font-size:12px}</style></head><body>'+content.html+'</body></html>'
  }
  photos.onclick=()=>{remote=true;render()}
  plain.onclick=()=>{textMode=!textMode;render()}
  render()
  if(loadInline&&message.html){
    const t=document.createElement('template');t.innerHTML=message.html
    const wanted=new Set([...t.content.querySelectorAll('img[src]')].map(n=>n.getAttribute('src')).filter(v=>/^cid:/i.test(v)).map(cid))
    ;(async()=>{for(const [index,a] of (message.attachments||[]).entries()){
      if(!container.isConnected||!wanted.has(cid(a.contentId)))continue
      try{const loaded=await loadInline(index,a);if(IMAGE.test(loaded?.dataUrl||''))inline.set(cid(a.contentId),loaded.dataUrl)}catch{}
    }if(inline.size&&container.isConnected)render()})()
  }
}
