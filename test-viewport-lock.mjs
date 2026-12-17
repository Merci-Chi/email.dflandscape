import assert from 'node:assert/strict'
import fs from 'node:fs'
import vm from 'node:vm'

const read = path => fs.readFileSync(new URL(path, import.meta.url), 'utf8')
const pages = ['index.html', 'mail.html', 'settings.html', 'manage-emails.html', 'reset-password.html']
for (const page of pages) {
  const html = read(page)
  const viewport = html.match(/<meta name="viewport" content="([^"]+)"/g)
  assert.equal(viewport?.length, 1, page)
  for (const rule of ['width=device-width','initial-scale=1','minimum-scale=1','maximum-scale=1','user-scalable=no']) {
    assert.ok(viewport[0].includes(rule), page + ' ' + rule)
  }
  assert.match(html, /href="viewport-lock\.css\?v=/)
  assert.match(html, /src="viewport-lock\.js\?v=/)
}
const handlers = new Map()
const document = {addEventListener(type, fn, options) {handlers.set(type, {fn, options})}}
vm.runInNewContext(read('viewport-lock.js'), {document})

function prevented(type, data={}) {
  let cancelled = false
  handlers.get(type).fn({cancelable:true, preventDefault(){cancelled = true}, ...data})
  return cancelled
}
for (const type of ['gesturestart','gesturechange','gestureend']) {
  assert.equal(handlers.get(type).options.passive, false)
  assert.ok(prevented(type))
}
assert.ok(prevented('touchmove',{touches:[{},{}]}))
assert.equal(prevented('touchmove',{touches:[{}]}), false)
assert.ok(!handlers.has('touchend'), 'normal taps and double-tap text selection must not be globally cancelled')
assert.ok(prevented('wheel',{ctrlKey:true}))
assert.ok(prevented('wheel',{metaKey:true}))
assert.equal(prevented('wheel'),false)
assert.ok(prevented('keydown',{ctrlKey:true,key:'+'}))
assert.ok(prevented('keydown',{metaKey:true,key:'-'}))
assert.ok(prevented('keydown',{ctrlKey:true,key:'0'}))
assert.equal(prevented('keydown',{key:'+'}),false)
assert.equal(prevented('keydown',{ctrlKey:true,key:'a'}),false)
assert.equal(prevented('keydown',{metaKey:true,key:'c'}),false)
assert.equal(prevented('touchmove',{touches:[{},{}],cancelable:false}),false)
const css = read('viewport-lock.css')
assert.match(css, /select,textarea,\[contenteditable="true"\]\s*\{\s*font-size:16px!important/)
assert.match(css, /\.account-form,\.signature-manager\{grid-template-columns:minmax\(0,1fr\)\}/)
assert.ok(!read('mobile.css').includes('pinch-zoom'))
assert.ok(!read('mail-reader.css').includes('pinch-zoom'))
assert.match(read('service-worker.js'), /'\/viewport-lock\.css'/)
assert.match(read('service-worker.js'), /'\/viewport-lock\.js'/)
console.log('PASS: consistent viewport lock, editable control CSS, gesture/shortcut guards and uncancelled ordinary input.')
