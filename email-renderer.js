/* Email content stays inside a script-free sandbox, never the app document.
 * Keep the sender's table layout and safe CSS; fit a wide document as a whole. */
const TAGS = new Set('a abbr address article aside b blockquote br caption center cite code col colgroup dd del div dl dt em font footer h1 h2 h3 h4 h5 h6 header hr i img ins li main ol p pre s section small span strong sub sup table tbody td th thead tfoot tr u ul wbr'.split(' '))
const DROP = new Set('script style link meta base iframe object embed svg math form input button textarea select video audio canvas template noscript head'.split(' '))
const STYLES = new Set(('color background background-color font font-family font-size font-weight font-style font-variant text-align text-decoration text-transform text-indent line-height letter-spacing word-spacing white-space vertical-align border border-top border-bottom border-left border-right border-color border-width border-style border-radius border-top-left-radius border-top-right-radius border-bottom-left-radius border-bottom-right-radius border-collapse border-spacing padding padding-top padding-bottom padding-left padding-right margin margin-top margin-bottom margin-left margin-right width min-width max-width height min-height max-height display box-sizing box-shadow table-layout float clear list-style list-style-type list-style-position list-style-image word-break overflow-wrap overflow overflow-x overflow-y position top right bottom left flex flex-direction flex-wrap flex-grow flex-shrink flex-basis align-items align-self justify-content gap row-gap column-gap direction opacity visibility').split(' '))
const IMAGE = /^data:image\/(?:png|jpeg|gif|webp|bmp|avif);base64,[a-z0-9+/=\s]+$/i
const CID = value => String(value||'').replace(/^cid:/i,'').replace(/[<>]/g,'').trim().toLowerCase()
const MAX_CANVAS = 2400
const UNSAFE_CSS = /url\s*\(|image-set\s*\(|image\s*\(|cross-fade\s*\(|paint\s*\(|expression\s*\(|@import|javascript\s*:|\\|[<>]/i
const BASE_CSS = `
  html,body{margin:0;padding:0;display:block!important;visibility:visible!important;opacity:1!important}
  body{background:#fff;color:#242a26;font:16px/1.5 -apple-system,BlinkMacSystemFont,Arial,sans-serif;text-size-adjust:100%;-webkit-text-size-adjust:100%;word-break:normal;overflow-wrap:normal}
  img{max-width:100%;height:auto}
  pre{white-space:pre-wrap}
  a{overflow-wrap:break-word}
  .dfl-plain-message{white-space:pre-wrap;overflow-wrap:break-word;word-break:normal;padding:2px 0;line-height:1.6}
  .dfl-blocked-image{color:#647268;font-size:12px}
`
function inertTemplate(html) {
  const node=document.createElement('template')
  node.innerHTML=String(html||'')
  return node
}
export function plainEmail(message){
  if(String(message?.body||'').trim()) return String(message.body)
  const t=inertTemplate(message?.html)
  t.content.querySelectorAll('script,style,head,template,iframe,object').forEach(n=>n.remove())
  t.content.querySelectorAll('br').forEach(n=>n.replaceWith(document.createTextNode('\n')))
  t.content.querySelectorAll('p,div,tr,li,blockquote,h1,h2,h3,h4,h5,h6').forEach(n=>n.append(document.createTextNode('\n')))
  return t.content.textContent.trim()
}
function safeLink(src) {
  try { const u=new URL(src); return ['https:','http:','mailto:','tel:'].includes(u.protocol)?u.href:'' } catch { return '' }
}
function remoteImage(src) {
  try { const u=new URL(src.startsWith('//')?'https:'+src:src); return ['https:','http:'].includes(u.protocol)?u.href:'' } catch { return '' }
}
function allowedValue(name,value) {
  if(!STYLES.has(name)||!value||UNSAFE_CSS.test(value))return false
  // Fixed/sticky overlays and unsafe layout gimmicks are not email formatting.
  if(name==='position'&&!/^(?:static|relative|absolute|inherit|initial)$/i.test(value.trim()))return false
  return true
}
function cleanDeclarations(style,target) {
  const parts=[]
  for(const name of style){
    const value=style.getPropertyValue(name)
    if(!allowedValue(name,value))continue
    const priority=style.getPropertyPriority(name)
    if(target)target.setProperty(name,value,priority)
    else parts.push(name+':'+value+(priority?' !important':''))
  }
  return parts.join(';')
}
function safeStyle(raw,target){
  const input=document.createElement('span')
  input.setAttribute('style',raw||'')
  cleanDeclarations(input.style,target.style)
}
// CSSOM parses complete declarations (including semicolons in quoted values),
// rather than trying to parse arbitrary CSS with a regular expression.
function safeStylesheets(t) {
  const result=[]
  let remaining=1800
  function renderRules(rules,depth=0){
    if(depth>4||!remaining)return ''
    let out=''
    for(const rule of rules){
      if(--remaining<0){remaining=0;break}
      if(rule.type===1){
        const selector=rule.selectorText
        if(!selector||selector.length>2000||/[<>]/.test(selector))continue
        const declarations=cleanDeclarations(rule.style)
        if(declarations)out+=selector+'{'+declarations+'}\n'
      }else if(rule.type===4&&rule.conditionText&&!/[<>;{}]/.test(rule.conditionText)){
        const nested=renderRules(rule.cssRules,depth+1)
        if(nested)out+='@media '+rule.conditionText+'{'+nested+'}\n'
      }else if(rule.type===12&&rule.conditionText&&!/[<>;{}]/.test(rule.conditionText)){
        const nested=renderRules(rule.cssRules,depth+1)
        if(nested)out+='@supports '+rule.conditionText+'{'+nested+'}\n'
      }
      // No @import, @font-face, animations, or external resources.
    }
    return out
  }
  for(const node of t.content.querySelectorAll('style')){
    if(!remaining)break
    try{
      const sheet=new CSSStyleSheet()
      sheet.replaceSync(node.textContent.slice(0,250000))
      const styles=renderRules(sheet.cssRules)
      const media=node.getAttribute('media')
      if(styles&&media&&!/[<>;{}]/.test(media))result.push('@media '+media+'{'+styles+'}')
      else if(styles&&!media)result.push(styles)
    }catch{/* Inline formatting is still available on older browsers. */}
  }
  return result.join('\n').replace(/</g,'\\3c ')
}
const ATTRS=['width','height','colspan','rowspan','cellpadding','cellspacing','align','valign','bgcolor','color','size','face','border','dir','nowrap']
function copyPresentation(source,target) {
  for(const attr of ATTRS){
    const val=source.getAttribute(attr)
    if(val!==null&&val.length<120&&/^[a-z0-9#%.,\s-]*$/i.test(val))target.setAttribute(attr,val)
  }
  for(const attr of ['class','id','title','lang']){
    const val=source.getAttribute(attr)
    if(val&&val.length<2000)target.setAttribute(attr,val)
  }
  safeStyle(source.getAttribute('style'),target)
}
function sanitize(message, remote, inline){
  const html=String(message.html||'')
  const t=inertTemplate(html)
  const result=document.createElement('div')
  const styles=safeStylesheets(t)
  let blocked=false
  function walk(node,parent){
    if(node.nodeType===3){parent.append(document.createTextNode(node.textContent));return}
    if(node.nodeType!==1)return
    const tag=node.localName.toLowerCase()
    if(DROP.has(tag))return
    if(!TAGS.has(tag)){for(const child of node.childNodes)walk(child,parent);return}
    const el=document.createElement(tag)
    copyPresentation(node,el)
    if(tag==='img'){
      const raw=node.getAttribute('src')||''
      const source=/^cid:/i.test(raw)?inline.get(CID(raw)):raw
      const external=remoteImage(raw)
      el.alt=node.getAttribute('alt')||''
      el.setAttribute('referrerpolicy','no-referrer')
      if(source&&IMAGE.test(source))el.setAttribute('src',source)
      else if(external&&remote)el.setAttribute('src',external)
      else {
        if(external)blocked=true
        // Leave the original image box and dimensions intact without fetching it.
        el.classList.add('dfl-blocked-image')
        if(!el.alt)el.alt='Image'
        const height=node.getAttribute('height')
        if(height&&/^\d{1,4}$/.test(height)&&!el.style.height)el.style.height=height+'px'
      }
    }
    if(tag==='a'){
      const href=safeLink(node.getAttribute('href'))
      if(href){el.href=href;el.target='_blank';el.rel='noopener noreferrer'}
    }
    for(const child of node.childNodes)walk(child,el)
    parent.append(el)
  }
  for(const child of t.content.childNodes)walk(child,result)
  // Template parsing intentionally does not retain html/body wrappers.
  // Restore safe presentation attributes of the sender's body when present.
  const body=document.createElement('body')
  const opening=html.match(/<body\b(?:[^>"']|"[^"]*"|'[^']*')*>/i)?.[0]
  if(opening){
    const parsed=inertTemplate(opening.replace(/^<body/i,'<div')+'</div>').content.firstElementChild
    if(parsed)copyPresentation(parsed,body)
    for(const key of ['display','visibility','opacity','position'])body.style.removeProperty(key)
  }
  return {html:result.innerHTML,styles,bodyAttributes:body.outerHTML.slice(5,-8),blocked}
}
function plainMarkup(message){
  const pre=document.createElement('div')
  pre.className='dfl-plain-message'
  pre.textContent=plainEmail(message)||'(No message body)'
  return pre.outerHTML
}
function makeDocument(content,remote){
  const csp="default-src 'none'; style-src 'unsafe-inline'; img-src data:"+(remote?' https: http:':'')+"; base-uri 'none'; form-action 'none'; frame-src 'none'; object-src 'none'; connect-src 'none'; font-src 'none'"
  return '<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta http-equiv="Content-Security-Policy" content="'+csp+'"><style>'+BASE_CSS+'\n'+(content.styles||'')+'\nhtml,body{display:block!important;visibility:visible!important;opacity:1!important;}</style></head><body'+(content.bodyAttributes||'')+'>'+content.html+'</body></html>'
}
export function mountEmail(container,message,{loadInline}={}){
  const inline=new Map()
  const adjustedTables=new Map()
  let remote=false,textMode=!String(message.html||'').trim(),original=false,frameReady=false,layoutTicket=0,lastWidth=0
  const viewport=document.createElement('div')
  viewport.className='email-frame-viewport'
  const frame=document.createElement('iframe')
  frame.className='safe-email-frame'
  frame.title='Email message'
  frame.setAttribute('sandbox','allow-same-origin allow-popups allow-popups-to-escape-sandbox')
  frame.setAttribute('referrerpolicy','no-referrer')
  frame.setAttribute('scrolling','no')
  viewport.append(frame)
  const controls=document.createElement('div')
  controls.className='email-view-controls'
  const photos=document.createElement('button')
  photos.type='button';photos.textContent='Show images';photos.hidden=true
  const privacy=document.createElement('span')
  privacy.className='email-image-notice';privacy.textContent='External images blocked';privacy.hidden=true
  const plain=document.createElement('button')
  plain.type='button';plain.textContent='Plain text';plain.hidden=!message.html
  const fit=document.createElement('button')
  fit.type='button';fit.textContent='Original size';fit.hidden=true
  controls.append(privacy,photos,fit,plain)
  container.replaceChildren(controls,viewport)
  function metrics(doc){
    return {
      width:Math.ceil(Math.max(doc.documentElement.scrollWidth,doc.body.scrollWidth,doc.documentElement.clientWidth)),
      height:Math.ceil(Math.max(doc.body.scrollHeight,doc.body.getBoundingClientRect().bottom,doc.documentElement.scrollHeight))
    }
  }
  function squeezed(doc){
    // A partially collapsed, text-bearing table cell is not a responsive layout.
    // Ignore normal spacer cells, labels and nested tables containing real rows.
    const cells=[...doc.querySelectorAll('td,th')].slice(0,600)
    return cells.some(el=>{
      if(el.querySelector('table'))return false
      const text=el.textContent.trim()
      if(text.length<22||el.getBoundingClientRect().height<80)return false
      const style=doc.defaultView.getComputedStyle(el)
      const inner=el.clientWidth-parseFloat(style.paddingLeft||0)-parseFloat(style.paddingRight||0)
      return inner>0&&inner<Math.max(24,parseFloat(style.fontSize||'16')*2.5)
    })
  }
  function undoTableFit(){
    for(const [el,style] of adjustedTables){
      if(style===null)el.removeAttribute('style')
      else el.setAttribute('style',style)
    }
    adjustedTables.clear()
  }
  function fitSimpleTables(doc,available){
    // A single-column table is frequently just a presentation wrapper. Only
    // relax wide one-column wrappers (never actual multi-column data tables).
    for(const table of [...doc.querySelectorAll('table')].slice(0,300)){
      const rows=[...table.rows]
      if(!rows.length||!rows.every(row=>row.cells.length===1&&row.cells[0].colSpan===1))continue
      if(table.getBoundingClientRect().width<=available+2)continue
      adjustedTables.set(table,table.getAttribute('style'))
      table.style.setProperty('width','100%','important')
      table.style.setProperty('max-width',available+'px','important')
      table.style.setProperty('min-width','0','important')
    }
  }
  function layout(){
    if(!frameReady||!frame.isConnected)return
    const available=Math.floor(viewport.clientWidth)
    if(available<32)return
    lastWidth=available
    try{
      const doc=frame.contentDocument
      if(!doc?.body)return
      // Measure native responsiveness first. Do not apply max-width to tables or
      // break words inside cells merely to make the scroll width match the phone.
      undoTableFit()
      frame.style.transform='none'
      frame.style.height='1px'
      frame.style.width=available+'px'
      let measured=metrics(doc)
      if(!textMode&&!original&&measured.width>available+2){
        fitSimpleTables(doc,available)
        measured=metrics(doc)
        if(measured.width>available+2||squeezed(doc)){
          undoTableFit()
          measured=metrics(doc)
        }
      }
      const adapted=adjustedTables.size>0
      let canvas=available
      if(!textMode&&(original||measured.width>available+2||squeezed(doc))){
        canvas=Math.min(MAX_CANVAS,Math.max(measured.width,available,original||squeezed(doc)?600:0))
        frame.style.width=canvas+'px'
        measured=metrics(doc)
        // Some templates use fixed widths and nested margins. Measure again
        // with the sender's intended viewport so their layout can settle.
        for(let tries=0;tries<3&&measured.width>canvas+2&&canvas<MAX_CANVAS;tries++){
          canvas=Math.min(MAX_CANVAS,measured.width)
          frame.style.width=canvas+'px';measured=metrics(doc)
        }
      }
      const fits=!original&&canvas>available
      const scale=fits?available/canvas:1
      // Very wide pathological content remains scrollable instead of clipped.
      const oversized=measured.width>canvas+2
      frame.setAttribute('scrolling',oversized?'yes':'no')
      viewport.classList.toggle('original-size',original||oversized)
      frame.style.height=Math.max(44,measured.height+3)+'px'
      frame.style.transform=scale<1?'scale('+scale+')':'none'
      viewport.style.height=Math.ceil(Math.max(44,measured.height+3)*scale)+(original||oversized?16:0)+'px'
      fit.hidden=textMode||(!original&&canvas===available&&!adapted&&!(available<600&&doc.querySelector('table')))
      fit.textContent=original?'Fit to screen':'Original size'
      viewport.dataset.mode=original?'original':fits?'fit':'responsive'
      viewport.dataset.canvasWidth=String(canvas)
    }catch{frame.style.height='320px';viewport.style.height='320px';frame.setAttribute('scrolling','yes')}
  }
  function queueLayout(){
    if(layoutTicket)cancelAnimationFrame(layoutTicket)
    layoutTicket=requestAnimationFrame(()=>{layoutTicket=0;layout()})
  }
  const observer=new ResizeObserver(()=>{
    if(!container.isConnected){observer.disconnect();return}
    if(Math.floor(viewport.clientWidth)!==lastWidth)queueLayout()
  })
  observer.observe(viewport)
  frame.addEventListener('load',()=>{
    if(!frame.isConnected){observer.disconnect();return}
    frameReady=true
    try{frame.contentDocument.querySelectorAll('img').forEach(img=>{img.addEventListener('load',queueLayout);img.addEventListener('error',queueLayout)})}catch{}
    queueLayout()
  })
  function render(){
    if(!container.isConnected)return
    frameReady=false
    adjustedTables.clear()
    let content
    if(textMode)content={html:plainMarkup(message),blocked:false}
    else {
      content=sanitize(message,remote,inline)
      if(!content.html.trim())content.html=plainMarkup(message)
    }
    photos.hidden=privacy.hidden=!content.blocked||remote
    plain.textContent=textMode?'Formatted email':'Plain text'
    fit.hidden=textMode
    frame.srcdoc=makeDocument(content,remote)
  }
  photos.onclick=()=>{remote=true;render()}
  plain.onclick=()=>{textMode=!textMode;original=false;render()}
  fit.onclick=()=>{original=!original;viewport.scrollLeft=0;queueLayout()}
  render()
  if(loadInline&&message.html){
    const wanted=new Set([...inertTemplate(message.html).content.querySelectorAll('img[src]')].map(n=>n.getAttribute('src')).filter(v=>/^cid:/i.test(v)).map(CID))
    ;(async()=>{
      const jobs=(message.attachments||[]).map(async(a,index)=>{
        if(!container.isConnected||!wanted.has(CID(a.contentId)))return
        try{
          const loaded=await loadInline(index,a)
          if(IMAGE.test(loaded?.dataUrl||''))inline.set(CID(a.contentId),loaded.dataUrl)
        }catch{}
      })
      await Promise.all(jobs)
      if(inline.size&&container.isConnected&&!textMode)render()
    })()
  }
}
